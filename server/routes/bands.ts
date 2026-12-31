import express from 'express';
import path from 'path';
import fs from 'fs';
import { Type } from '@google/genai';
import {
  getSupabaseService,
  getUserOwnedEntityIds,
  assertBandOrEntityOwner,
  hasAnyOwnershipMatch,
} from '../lib/supabaseAdmin';
import {
  getGemini,
  isGeminiQuotaOrBillingError,
  markGeminiQuotaExhausted,
  uploadsDir,
  dataDir,
  atomicWriteJsonFile,
  decodeValidatedBase64Image,
} from '../lib/clients';
import {
  requireAuth,
} from '../middleware/auth';
import { sendBandClaimEmail } from '../services/emailService';
import {
  isAllowedBandcampUrl,
  aiLimiter,
  scrapeLimiter,
  apiMutationLimiter,
} from '../middleware/security';
import { searchYouTubeVideos } from '../lib/youtubeSearch';
import { INITIAL_COMMUNITY_BANDS } from '../seeds/seedBandsData';
import {
  approveBandClaimRequest,
  isServerBandClaimAdmin,
  loadBandClaimsStore,
  rejectBandClaimRequest,
  submitBandClaimRequest,
} from '../services/bandClaimService';

export const bandsRouter = express.Router();

// ============================================================
// BANDCAMP URL RESOLVER
// ============================================================
bandsRouter.post('/api/bandcamp/resolve', requireAuth, scrapeLimiter, async (req, res) => {
  try {
    const { url } = req.body;
    if (!url || typeof url !== 'string') {
      return res.status(400).json({ error: 'Missing or invalid URL' });
    }

    const cleanUrl = url.trim();

    const iframeSrcMatch = cleanUrl.match(/src=["'](https:\/\/bandcamp\.com\/EmbeddedPlayer\/[^"']+)["']/i);
    const directEmbedMatch = cleanUrl.match(/https:\/\/bandcamp\.com\/EmbeddedPlayer\/[^\s"']+/i);

    if (iframeSrcMatch || directEmbedMatch) {
      const rawEmbed = (iframeSrcMatch ? iframeSrcMatch[1] : directEmbedMatch![0]).replace(/&amp;/g, '&');
      if (!isAllowedBandcampUrl(rawEmbed)) {
        return res.status(400).json({ error: 'Invalid Bandcamp embed URL' });
      }
      const trackIdMatch = rawEmbed.match(/track=(\d+)/i);
      const albumIdMatch = rawEmbed.match(/album=(\d+)/i);
      return res.json({
        success: true,
        embedUrl: rawEmbed,
        trackId: trackIdMatch ? trackIdMatch[1] : null,
        albumId: albumIdMatch ? albumIdMatch[1] : null,
        itemType: trackIdMatch ? 'track' : 'album',
        pageUrl: cleanUrl,
      });
    }

    if (!isAllowedBandcampUrl(cleanUrl)) {
      return res.status(400).json({ error: 'Only valid HTTPS bandcamp.com URLs are permitted' });
    }

    const response = await fetch(cleanUrl, {
      headers: {
        'User-Agent':
          'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
        Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
      },
    });

    if (!response.ok) {
      return res
        .status(response.status)
        .json({ error: `Bandcamp responded with status ${response.status}` });
    }

    const html = await response.text();

    const ogVideoMatch =
      html.match(/<meta[^>]+property=["']og:video["'][^>]+content=["']([^"']+)["']/i) ||
      html.match(/<meta[^>]+content=["']([^"']+)["'][^>]+property=["']og:video["']/i) ||
      html.match(/<meta[^>]+property=["']twitter:player["'][^>]+content=["']([^"']+)["']/i);

    let embedUrl = ogVideoMatch ? ogVideoMatch[1].replace(/&amp;/g, '&') : null;

    if (!embedUrl) {
      const directEmbedInHtml = html.match(/https:\/\/bandcamp\.com\/EmbeddedPlayer\/[^\s"'<>]+/i);
      if (directEmbedInHtml) {
        embedUrl = directEmbedInHtml[0].replace(/&amp;/g, '&');
      }
    }

    const trackIdMatch =
      html.match(/track_id(?:&quot;|")?\s*:\s*(\d+)/i) ||
      (embedUrl ? embedUrl.match(/track=(\d+)/i) : null) ||
      html.match(/item_id=(\d+)/i);
    const albumIdMatch =
      html.match(/album_id(?:&quot;|")?\s*:\s*(\d+)/i) ||
      (embedUrl ? embedUrl.match(/album=(\d+)/i) : null);

    const trackId = trackIdMatch ? trackIdMatch[1] : null;
    const albumId = albumIdMatch ? albumIdMatch[1] : null;

    if (!embedUrl && (trackId || albumId)) {
      if (trackId) {
        embedUrl = `https://bandcamp.com/EmbeddedPlayer/track=${trackId}/size=large/bgcol=000000/linkcol=06b6d4/tracklist=false/artwork=small/transparent=true/`;
      } else if (albumId) {
        embedUrl = `https://bandcamp.com/EmbeddedPlayer/album=${albumId}/size=large/bgcol=000000/linkcol=06b6d4/tracklist=false/artwork=small/transparent=true/`;
      }
    }

    if (embedUrl) {
      let darkEmbedUrl = embedUrl;
      if (/bgcol=[a-fA-F0-9]+/i.test(darkEmbedUrl)) {
        darkEmbedUrl = darkEmbedUrl.replace(/bgcol=[a-fA-F0-9]+/i, 'bgcol=000000');
      } else {
        darkEmbedUrl = darkEmbedUrl.replace(/\/EmbeddedPlayer\//i, '/EmbeddedPlayer/bgcol=000000/');
      }

      if (/linkcol=[a-fA-F0-9]+/i.test(darkEmbedUrl)) {
        darkEmbedUrl = darkEmbedUrl.replace(/linkcol=[a-fA-F0-9]+/i, 'linkcol=06b6d4');
      } else {
        darkEmbedUrl = darkEmbedUrl.replace(/\/bgcol=000000\//i, '/bgcol=000000/linkcol=06b6d4/');
      }

      if (!darkEmbedUrl.includes('transparent=true')) {
        darkEmbedUrl = darkEmbedUrl.replace(/\/+$/, '') + '/transparent=true/';
      }
      embedUrl = darkEmbedUrl;
    }

    const titleMatch =
      html.match(/<meta[^>]+property=["']og:title["'][^>]+content=["']([^"']+)["']/i) ||
      html.match(/<meta[^>]+content=["']([^"']+)["'][^>]+property=["']og:title["']/i);
    const imageMatch =
      html.match(/<meta[^>]+property=["']og:image["'][^>]+content=["']([^"']+)["']/i) ||
      html.match(/<meta[^>]+content=["']([^"']+)["'][^>]+property=["']og:image["']/i);
    const artistMatch =
      html.match(/<meta[^>]+property=["']og:site_name["'][^>]+content=["']([^"']+)["']/i) ||
      html.match(/<meta[^>]+content=["']([^"']+)["'][^>]+property=["']og:site_name["']/i);

    let title = titleMatch ? titleMatch[1] : '';
    let artist = artistMatch ? artistMatch[1] : '';
    if (title.includes(', by ')) {
      const parts = title.split(', by ');
      title = parts[0];
      if (!artist) artist = parts[1];
    }

    return res.json({
      success: Boolean(embedUrl),
      embedUrl,
      trackId,
      albumId,
      title,
      artist,
      artwork: imageMatch ? imageMatch[1] : null,
      itemType: trackId ? 'track' : albumId ? 'album' : 'unknown',
      pageUrl: cleanUrl,
    });
  } catch (err: any) {
    console.error('[BANDCAMP RESOLVE ERROR]', err);
    return res.status(500).json({ error: err.message || 'Failed to resolve Bandcamp URL' });
  }
});

// ============================================================
// SCENE RADIO PLAYLIST & OEMBED APIS
// ============================================================
interface PlaylistTrack {
  videoId: string;
  title: string;
  author: string;
  thumbnailUrl: string;
}

const playlistMemoryCache = new Map<string, PlaylistTrack[]>();
const GLOBAL_PLAYLIST_STORAGE_FILE = path.join(
  process.cwd(),
  'data',
  'scene_radio_global_playlists.json'
);

function readGlobalPlaylistFile(): Record<string, PlaylistTrack[]> {
  try {
    if (fs.existsSync(GLOBAL_PLAYLIST_STORAGE_FILE)) {
      const content = fs.readFileSync(GLOBAL_PLAYLIST_STORAGE_FILE, 'utf-8');
      return JSON.parse(content) || {};
    }
  } catch (e) {
    console.warn('[SERVER RADIO] Could not read global playlist file:', e);
  }
  return {};
}

function writeGlobalPlaylistFile(dataMap: Record<string, PlaylistTrack[]>) {
  try {
    const parentDir = path.dirname(GLOBAL_PLAYLIST_STORAGE_FILE);
    if (!fs.existsSync(parentDir)) {
      fs.mkdirSync(parentDir, { recursive: true });
    }
    fs.writeFileSync(GLOBAL_PLAYLIST_STORAGE_FILE, JSON.stringify(dataMap, null, 2), 'utf-8');
  } catch (e) {
    console.warn('[SERVER RADIO] Could not write global playlist file:', e);
  }
}

async function getPlaylistCache(playlistId: string): Promise<PlaylistTrack[]> {
  if (playlistMemoryCache.has(playlistId)) {
    return playlistMemoryCache.get(playlistId) || [];
  }

  const fileData = readGlobalPlaylistFile();
  if (fileData[playlistId] && Array.isArray(fileData[playlistId]) && fileData[playlistId].length > 0) {
    playlistMemoryCache.set(playlistId, fileData[playlistId]);
    return fileData[playlistId];
  }

  const supabase = getSupabaseService();
  if (supabase) {
    try {
      const dbKey = `playlist_cache_${playlistId}`;
      const { data } = await supabase
        .from('nexus_notifications')
        .select('data')
        .eq('id', dbKey)
        .maybeSingle();

      if (data && Array.isArray(data.data) && data.data.length > 0) {
        playlistMemoryCache.set(playlistId, data.data);
        fileData[playlistId] = data.data;
        writeGlobalPlaylistFile(fileData);
        return data.data;
      }
    } catch (err: any) {
      console.warn(`[SERVER RADIO WARNING] Failed to read playlist cache from DB:`, err.message);
    }
  }

  return [];
}

async function savePlaylistCache(playlistId: string, tracks: PlaylistTrack[]): Promise<void> {
  playlistMemoryCache.set(playlistId, tracks);

  const fileData = readGlobalPlaylistFile();
  fileData[playlistId] = tracks;
  writeGlobalPlaylistFile(fileData);

  const supabase = getSupabaseService();
  if (supabase) {
    try {
      const dbKey = `playlist_cache_${playlistId}`;
      await supabase.from('nexus_notifications').upsert({
        id: dbKey,
        data: tracks,
        created_at: new Date().toISOString(),
      });
    } catch (err: any) {
      console.warn(`[SERVER RADIO WARNING] Failed to persist playlist cache to DB:`, err.message);
    }
  }
}

function extractYouTubePlaylistItemsAndTokens(
  node: any,
  out: PlaylistTrack[],
  tokens: string[]
): void {
  if (!node || typeof node !== 'object') return;
  if (Array.isArray(node)) {
    for (const child of node) {
      extractYouTubePlaylistItemsAndTokens(child, out, tokens);
    }
    return;
  }

  if (node.playlistVideoRenderer?.videoId) {
    const video = node.playlistVideoRenderer;
    const vId = String(video.videoId);
    const title =
      video.title?.runs?.[0]?.text ||
      video.title?.simpleText ||
      'Unknown Track';
    const author = video.shortBylineText?.runs?.[0]?.text || 'Scene Artist';

    if (!out.some((t) => t.videoId === vId)) {
      out.push({
        videoId: vId,
        title,
        author,
        thumbnailUrl: `https://i.ytimg.com/vi/${vId}/hqdefault.jpg`,
      });
    }
    return;
  }

  if (
    node.lockupViewModel?.contentId &&
    node.lockupViewModel?.contentType === 'LOCKUP_CONTENT_TYPE_VIDEO'
  ) {
    const lockup = node.lockupViewModel;
    const vId = String(lockup.contentId);
    const meta = lockup.metadata?.lockupMetadataViewModel;
    const title = meta?.title?.content || 'Unknown Track';
    const author =
      meta?.metadata?.contentMetadataViewModel?.metadataRows?.[0]?.metadataParts?.[0]?.text
        ?.content || 'Scene Artist';

    if (!out.some((t) => t.videoId === vId)) {
      out.push({
        videoId: vId,
        title,
        author,
        thumbnailUrl: `https://i.ytimg.com/vi/${vId}/hqdefault.jpg`,
      });
    }
    return;
  }

  if (node.continuationItemRenderer) {
    const token =
      node.continuationItemRenderer?.continuationEndpoint?.continuationCommand?.token;
    if (token) tokens.push(String(token));
    return;
  }

  if (node.continuationItemViewModel) {
    const token =
      node.continuationItemViewModel?.continuationCommand?.innertubeCommand?.continuationCommand
        ?.token;
    if (token) tokens.push(String(token));
    return;
  }

  for (const key of Object.keys(node)) {
    extractYouTubePlaylistItemsAndTokens(node[key], out, tokens);
  }
}

bandsRouter.get('/api/playlist/:playlistId', async (req, res) => {
  try {
    const { playlistId } = req.params;
    const isSyncMode = req.query.sync === 'true';

    let existingTracks = await getPlaylistCache(playlistId);

    if (!isSyncMode && existingTracks.length > 0) {
      return res.json({ playlistId, tracks: existingTracks, cached: true });
    }

    const webTracks: PlaylistTrack[] = [];
    const rssTracks: PlaylistTrack[] = [];

    const rssUrl = `https://www.youtube.com/feeds/videos.xml?playlist_id=${encodeURIComponent(playlistId)}`;
    const rssPromise = fetch(rssUrl, {
      headers: {
        'User-Agent':
          'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
      },
    })
      .then(async (response) => {
        if (response.ok) {
          const xmlText = await response.text();
          const entryRegex = /<entry>([\s\S]*?)<\/entry>/g;
          let match;
          while ((match = entryRegex.exec(xmlText)) !== null) {
            const entryContent = match[1];
            const videoIdMatch = entryContent.match(/<yt:videoId>(.*?)<\/yt:videoId>/);
            const titleMatch = entryContent.match(/<title>(.*?)<\/title>/);
            const authorMatch = entryContent.match(
              /<author>[\s\S]*?<name>(.*?)<\/name>[\s\S]*?<\/author>/
            );

            if (videoIdMatch && videoIdMatch[1]) {
              const videoId = videoIdMatch[1];
              let title = titleMatch ? titleMatch[1] : 'Unknown Track';
              title = title
                .replace(/&amp;/g, '&')
                .replace(/&lt;/g, '<')
                .replace(/&gt;/g, '>')
                .replace(/&quot;/g, '"')
                .replace(/&#39;/g, "'");

              let author = authorMatch ? authorMatch[1] : 'Scene Artist';
              author = author
                .replace(/&amp;/g, '&')
                .replace(/&quot;/g, '"')
                .replace(/&#39;/g, "'");

              if (!rssTracks.some((t) => t.videoId === videoId)) {
                rssTracks.push({
                  videoId,
                  title,
                  author,
                  thumbnailUrl: `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`,
                });
              }
            }
          }
        }
      })
      .catch((err) => console.warn('[SERVER RADIO] RSS fetch failed:', err));

    const webUrl = `https://www.youtube.com/playlist?list=${encodeURIComponent(playlistId)}`;
    const webPromise = fetch(webUrl, {
      headers: {
        'User-Agent':
          'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
        'Accept-Language': 'en-US,en;q=0.9',
      },
    })
      .then(async (response) => {
        if (response.ok) {
          const html = await response.text();
          const match = html.match(/var ytInitialData = (\{.*?\});<\/script>/);
          if (match && match[1]) {
            const data = JSON.parse(match[1]);
            const tabContent =
              data?.contents?.twoColumnBrowseResultsRenderer?.tabs?.[0]?.tabRenderer?.content;

            const initialTokens: string[] = [];
            extractYouTubePlaylistItemsAndTokens(tabContent, webTracks, initialTokens);

            let currentToken: string | null = initialTokens[0] || null;
            const apiKeyMatch = html.match(/"INNERTUBE_API_KEY":"([^"]+)"/);

            if (currentToken && apiKeyMatch && apiKeyMatch[1]) {
              const apiKey = apiKeyMatch[1];
              let pageCount = 0;
              const seenTokens = new Set<string>();

              while (currentToken && pageCount < 8 && !seenTokens.has(currentToken)) {
                seenTokens.add(currentToken);
                pageCount++;
                try {
                  const browseRes = await fetch(
                    `https://www.youtube.com/youtubei/v1/browse?key=${apiKey}`,
                    {
                      method: 'POST',
                      headers: {
                        'Content-Type': 'application/json',
                        'User-Agent':
                          'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
                      },
                      body: JSON.stringify({
                        context: {
                          client: {
                            clientName: 'WEB',
                            clientVersion: '2.20250101.00.00',
                          },
                        },
                        continuation: currentToken,
                      }),
                    }
                  );

                  if (!browseRes.ok) break;
                  const browseData = await browseRes.json();

                  const nextTokens: string[] = [];
                  extractYouTubePlaylistItemsAndTokens(
                    browseData?.onResponseReceivedActions ||
                      browseData?.onResponseReceivedEndpoints,
                    webTracks,
                    nextTokens
                  );
                  currentToken = nextTokens[0] || null;
                } catch (contErr) {
                  console.warn(`[SERVER RADIO] Continuation page ${pageCount} failed:`, contErr);
                  break;
                }
              }
            }
          }
        }
      })
      .catch((err) => console.warn('[SERVER RADIO] Web scrape failed:', err));

    await Promise.all([rssPromise, webPromise]);

    const isGenericTitle = (title?: string) =>
      !title ||
      title.startsWith('Track ') ||
      title === 'Unknown Track' ||
      title === 'Loading Track...';

    // When web scraping succeeds during explicit sync=true, replace the cached playlist
    // so deleted/removed YouTube videos are pruned instead of lingering indefinitely.
    if (isSyncMode && webTracks.length > 0) {
      const existingById = new Map(existingTracks.map((t) => [t.videoId, t]));
      const reconciledTracks = webTracks.map((track) => {
        const prev = existingById.get(track.videoId);
        if (prev && isGenericTitle(track.title) && !isGenericTitle(prev.title)) {
          return prev;
        }
        return track;
      });
      existingTracks = reconciledTracks;
      await savePlaylistCache(playlistId, existingTracks);
      return res.json({ playlistId, tracks: existingTracks, synced: true });
    }

    const newTracks = webTracks.length > 0 ? webTracks : rssTracks;
    let updated = false;
    for (const track of newTracks) {
      const existingIdx = existingTracks.findIndex((t) => t.videoId === track.videoId);
      if (existingIdx === -1) {
        existingTracks.push(track);
        updated = true;
      } else {
        const curr = existingTracks[existingIdx];
        if (isGenericTitle(curr.title) && track.title && !track.title.startsWith('Track ')) {
          existingTracks[existingIdx] = track;
          updated = true;
        }
      }
    }

    if (updated) {
      await savePlaylistCache(playlistId, existingTracks);
    }

    res.json({ playlistId, tracks: existingTracks });
  } catch (error) {
    console.error('Error fetching YouTube playlist:', error);
    res.status(500).json({ error: 'Internal server error while fetching playlist' });
  }
});

bandsRouter.post('/api/playlist/:playlistId/tracks', requireAuth, apiMutationLimiter, async (req, res) => {
  try {
    const { playlistId } = req.params;
    const { videoId, title, author, thumbnailUrl } = req.body;

    if (!videoId || !title) {
      return res.status(400).json({ error: 'Missing videoId or title' });
    }

    const existingTracks = await getPlaylistCache(playlistId);
    const existingIndex = existingTracks.findIndex((t) => t.videoId === videoId);

    if (existingIndex === -1) {
      existingTracks.push({
        videoId,
        title,
        author: author || 'Scene Artist',
        thumbnailUrl: thumbnailUrl || `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`,
      });
      await savePlaylistCache(playlistId, existingTracks);
    } else {
      const current = existingTracks[existingIndex];
      if (
        !current.title ||
        current.title.startsWith('Track ') ||
        current.title === 'Loading Track...' ||
        current.title === 'Unknown Track'
      ) {
        existingTracks[existingIndex] = {
          videoId,
          title,
          author: author || current.author || 'Scene Artist',
          thumbnailUrl:
            thumbnailUrl ||
            current.thumbnailUrl ||
            `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`,
        };
        await savePlaylistCache(playlistId, existingTracks);
      }
    }

    res.json({ success: true, totalCached: existingTracks.length });
  } catch (error) {
    res.status(500).json({ error: 'Failed to cache track' });
  }
});

bandsRouter.post('/api/playlist/:playlistId/enrich', requireAuth, scrapeLimiter, async (req, res) => {
  try {
    const { playlistId } = req.params;
    const { videoIds } = req.body;

    if (!Array.isArray(videoIds) || videoIds.length === 0) {
      return res.status(400).json({ error: 'Missing or invalid videoIds array' });
    }

    let existingTracks = await getPlaylistCache(playlistId);
    const existingMap = new Map<string, PlaylistTrack>();
    existingTracks.forEach((t) => existingMap.set(t.videoId, t));

    const idsToFetch = videoIds.filter((id) => {
      const cached = existingMap.get(id);
      if (!cached) return true;
      if (
        !cached.title ||
        cached.title.startsWith('Track ') ||
        cached.title === 'Loading Track...' ||
        cached.title === 'Unknown Track'
      ) {
        return true;
      }
      return false;
    });

    const BATCH_SIZE = 10;
    let newlyEnrichedCount = 0;

    for (let i = 0; i < idsToFetch.length; i += BATCH_SIZE) {
      const batch = idsToFetch.slice(i, i + BATCH_SIZE);
      await Promise.all(
        batch.map(async (vId) => {
          try {
            const oembedUrl = `https://www.youtube.com/oembed?url=https://www.youtube.com/watch?v=${encodeURIComponent(vId)}&format=json`;
            const response = await fetch(oembedUrl, {
              headers: { 'User-Agent': 'Mozilla/5.0' },
            });
            if (response.ok) {
              const data = await response.json();
              if (data && data.title) {
                existingMap.set(vId, {
                  videoId: vId,
                  title: data.title,
                  author: data.author_name || 'Scene Artist',
                  thumbnailUrl:
                    data.thumbnail_url || `https://i.ytimg.com/vi/${vId}/hqdefault.jpg`,
                });
                newlyEnrichedCount++;
              }
            }
          } catch (_) {}
        })
      );
    }

    const updatedList = Array.from(existingMap.values());
    if (newlyEnrichedCount > 0) {
      await savePlaylistCache(playlistId, updatedList);
    }

    res.json({
      playlistId,
      newlyEnrichedCount,
      totalCached: updatedList.length,
      tracks: updatedList,
    });
  } catch (error) {
    console.error('[SERVER RADIO] Error in batch enrich:', error);
    res.status(500).json({ error: 'Failed to batch enrich tracks' });
  }
});

bandsRouter.get('/api/oembed', async (req, res) => {
  try {
    const rawVideoId = typeof req.query.videoId === 'string' ? req.query.videoId.trim() : '';
    if (!rawVideoId || !/^[a-zA-Z0-9_-]{6,20}$/.test(rawVideoId)) {
      return res.status(400).json({ error: 'Invalid or missing videoId query parameter' });
    }
    const videoId = rawVideoId;
    const oembedUrl = `https://www.youtube.com/oembed?url=https://www.youtube.com/watch?v=${encodeURIComponent(videoId)}&format=json`;
    const response = await fetch(oembedUrl, {
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36',
      },
    });
    if (!response.ok) {
      return res
        .status(response.status)
        .json({ error: 'Failed to fetch oEmbed from YouTube' });
    }
    const data = await response.json();
    res.json({
      videoId,
      title: data.title || 'Unknown Track',
      author: data.author_name || 'Scene Artist',
      thumbnailUrl: data.thumbnail_url || `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`,
    });
  } catch (error) {
    console.error('Error fetching YouTube oEmbed:', error);
    res.status(500).json({ error: 'Internal server error while fetching oEmbed' });
  }
});

bandsRouter.get('/api/youtube/search', scrapeLimiter, async (req, res) => {
  try {
    const rawQuery = typeof req.query.q === 'string' ? req.query.q.trim() : '';
    const rawLimit = typeof req.query.limit === 'string' ? Number(req.query.limit) : 12;

    if (rawQuery.length < 2) {
      return res.status(400).json({ error: 'Search query must be at least 2 characters.' });
    }

    const { results, source } = await searchYouTubeVideos(rawQuery, rawLimit);
    return res.json({
      query: rawQuery,
      source,
      results,
    });
  } catch (error: any) {
    console.error('[YOUTUBE SEARCH ERROR]:', error?.message || error);
    return res.status(502).json({
      error: 'Unable to search YouTube right now. Try again or paste a direct YouTube link.',
      results: [],
    });
  }
});

// ============================================================
// AI BAND ENRICHMENT & DISCOGRAPHY SCRAPING
// ============================================================
async function enrichBandViaOpenDatabases(bandName: string, genre?: string, city?: string) {
  const cleanName = String(bandName || '').trim();
  const normName = cleanName.toLowerCase();

  // 1. Check local community seed archive first
  const seedBand = INITIAL_COMMUNITY_BANDS.find(
    (b: any) =>
      (b.name || b.band_name || '').toLowerCase().trim() === normName ||
      (b.custom_slug || '').toLowerCase().trim() === normName.replace(/[^a-z0-9]+/g, '-')
  );

  let bio = seedBand?.bio && seedBand.bio !== 'Not written yet.' ? seedBand.bio : '';
  let formedYear = seedBand?.founded_year ? String(seedBand.founded_year) : '';
  let hometown = [seedBand?.city || city, seedBand?.state_province || seedBand?.state, seedBand?.country]
    .filter(Boolean)
    .join(', ');
  const genresSet = new Set<string>(
    Array.isArray(seedBand?.subgenres) && seedBand.subgenres.length > 0
      ? seedBand.subgenres
      : seedBand?.genre
      ? [seedBand.genre]
      : genre
      ? [genre]
      : []
  );
  let members: Array<{ name: string; role: string }> = Array.isArray(seedBand?.lineup)
    ? seedBand.lineup
        .filter((m: any) => m && m.name)
        .map((m: any) => ({ name: String(m.name), role: String(m.role || 'Musician') }))
    : [];
  const discographyMap = new Map<string, { title: string; year: string; type: string; label: string }>();

  if (Array.isArray(seedBand?.discography)) {
    for (const rel of seedBand.discography) {
      if (!rel?.title) continue;
      discographyMap.set(rel.title.toLowerCase().trim(), {
        title: rel.title,
        year: String(rel.year || ''),
        type: String(rel.type || 'Album'),
        label: String(rel.label || seedBand?.record_label || 'Independent'),
      });
    }
  }

  const socials: Record<string, string> = {
    instagram: '',
    spotify: seedBand?.spotify_url || (seedBand as any)?.spotify || '',
    bandcamp: seedBand?.bandcamp_url || (seedBand as any)?.bandcamp || '',
    youtube: seedBand?.youtube_url || seedBand?.featured_youtube_url || '',
    website: seedBand?.metal_archives_url || '',
  };

  // 2. Query MusicBrainz for artist metadata, member relations, and release-groups
  try {
    const mbHeaders = {
      'User-Agent': 'NexusCoreMusicOS/2.0 ( https://thenexuscoreapp.com )',
      Accept: 'application/json',
    };
    const searchRes = await fetch(
      `https://musicbrainz.org/ws/2/artist/?query=artist:${encodeURIComponent(`"${cleanName}"`)}&fmt=json&limit=10`,
      { headers: mbHeaders }
    );
    if (searchRes.ok) {
      const searchData = await searchRes.json();
      const artists: any[] = searchData?.artists || [];
      const best =
        artists.find((a) => (a.name || '').toLowerCase().trim() === normName) || artists[0];

      if (best) {
        if (!formedYear && best['life-span']?.begin) {
          formedYear = String(best['life-span'].begin).substring(0, 4);
        }
        if (!hometown) {
          hometown = [best['begin-area']?.name, best.area?.name || best.country]
            .filter(Boolean)
            .join(', ');
        }
        if (Array.isArray(best.tags)) {
          best.tags
            .slice(0, 5)
            .forEach((t: any) => t?.name && genresSet.add(String(t.name)));
        }

        if (best.id && discographyMap.size < 5) {
          await new Promise((r) => setTimeout(r, 1050));
          const rgRes = await fetch(
            `https://musicbrainz.org/ws/2/release-group?artist=${best.id}&fmt=json&limit=40`,
            { headers: mbHeaders }
          );
          if (rgRes.ok) {
            const rgData = await rgRes.json();
            const rgs: any[] = rgData?.['release-groups'] || [];
            for (const rg of rgs) {
              if (!rg?.title) continue;
              const key = rg.title.toLowerCase().trim();
              if (!discographyMap.has(key)) {
                discographyMap.set(key, {
                  title: rg.title,
                  year: rg['first-release-date']
                    ? String(rg['first-release-date']).substring(0, 4)
                    : '',
                  type: rg['primary-type'] || 'Album',
                  label: seedBand?.record_label || 'Independent',
                });
              }
            }
          }
        }
      }
    }
  } catch (_) {}

  // 3. Query Wikipedia REST Summary API for a clean biography if bio is still empty
  if (!bio) {
    for (const wikiSlug of [`${cleanName} (band)`, cleanName]) {
      try {
        const wikiRes = await fetch(
          `https://en.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(wikiSlug)}`,
          { headers: { Accept: 'application/json' } }
        );
        if (wikiRes.ok) {
          const wikiData = await wikiRes.json();
          const extract = String(wikiData?.extract || '').trim();
          if (
            extract &&
            /band|metal|music|musical|formed|rock|grind|punk|album|vocal|guitar/i.test(extract)
          ) {
            bio = extract;
            break;
          }
        }
      } catch (_) {}
    }
  }

  // 4. Query Apple Music / iTunes for additional releases & genre tags
  try {
    const itRes = await fetch(
      `https://itunes.apple.com/search?term=${encodeURIComponent(cleanName)}&entity=album&limit=20`
    );
    if (itRes.ok) {
      const itData = await itRes.json();
      const albums: any[] = (itData?.results || []).filter(
        (a: any) => (a.artistName || '').toLowerCase().trim() === normName
      );
      for (const alb of albums) {
        if (alb.primaryGenreName) genresSet.add(alb.primaryGenreName);
        const title = String(alb.collectionName || '').trim();
        if (!title) continue;
        const key = title.toLowerCase();
        if (!discographyMap.has(key)) {
          discographyMap.set(key, {
            title,
            year: alb.releaseDate ? String(alb.releaseDate).substring(0, 4) : '',
            type: /-\s*ep/i.test(title) ? 'EP' : /-\s*single/i.test(title) ? 'Single' : 'Album',
            label: alb.copyright
              ? String(alb.copyright).replace(/^℗\s*\d{4}\s*/, '').trim()
              : 'Independent',
          });
        }
      }
    }
  } catch (_) {}

  const finalGenres = Array.from(genresSet).filter(Boolean);
  if (finalGenres.length === 0) finalGenres.push(genre || 'Extreme Metal');

  if (!bio) {
    bio = `${cleanName} is a ${finalGenres.slice(0, 2).join(' / ')} band${
      hometown ? ` from ${hometown}` : ''
    }${formedYear ? `, formed in ${formedYear}` : ''}.`;
  }

  return {
    bio,
    formedYear,
    hometown,
    genres: finalGenres,
    members,
    discography: Array.from(discographyMap.values()),
    socials,
  };
}

bandsRouter.post('/api/enrich-band', requireAuth, aiLimiter, async (req, res) => {
  const { bandName, genre, city } = req.body || {};
  if (!bandName) {
    return res.status(400).json({ error: 'Band name is required' });
  }

  try {
    const ai = await getGemini();
    if (!ai) {
      const fallbackData = await enrichBandViaOpenDatabases(bandName, genre, city);
      return res.json({ success: true, data: fallbackData, provider: 'open-music-db' });
    }

    const prompt = `Search the web for the musical artist or band named "${bandName}" ${city ? `from ${city}` : ''} ${genre ? `(Genre: ${genre})` : ''}. 
    Find their official biography, their current or most well-known band members and their roles/instruments, their discography (albums, EPs, singles with release years), and any official social media or streaming links (Spotify, Instagram, Bandcamp, YouTube, Website).
    Return the information strictly matching the requested JSON schema. If you cannot find specific details (like exact members for an obscure local band), provide as much accurate real-world data as exists, or leave arrays empty if completely unknown.`;

    const response = await ai.models.generateContent({
      model: 'gemini-3-flash-preview',
      contents: prompt,
      config: {
        tools: [{ googleSearch: {} }],
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            bio: {
              type: Type.STRING,
              description: 'A compelling 2-3 sentence biography of the band.',
            },
            formedYear: { type: Type.STRING, description: 'Year the band was formed, if known.' },
            hometown: {
              type: Type.STRING,
              description: 'City and State/Country where the band is based.',
            },
            genres: {
              type: Type.ARRAY,
              items: { type: Type.STRING },
              description: 'List of subgenres.',
            },
            members: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  name: { type: Type.STRING },
                  role: {
                    type: Type.STRING,
                    description: 'e.g., Vocals, Lead Guitar, Drums, Bass',
                  },
                },
                required: ['name', 'role'],
              },
            },
            discography: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  title: { type: Type.STRING },
                  year: { type: Type.STRING },
                  type: { type: Type.STRING, description: 'Album, EP, Single, Demo, Split' },
                  label: {
                    type: Type.STRING,
                    description: 'Record label or Independent',
                  },
                },
                required: ['title', 'year', 'type'],
              },
            },
            socials: {
              type: Type.OBJECT,
              properties: {
                instagram: { type: Type.STRING },
                spotify: { type: Type.STRING },
                bandcamp: { type: Type.STRING },
                youtube: { type: Type.STRING },
                website: { type: Type.STRING },
              },
            },
          },
          required: ['bio', 'members', 'discography'],
        },
      },
    });

    const resultText = response.text;
    if (!resultText) {
      throw new Error('Empty response from Gemini');
    }

    const enrichedData = JSON.parse(resultText);
    return res.json({ success: true, data: enrichedData, provider: 'gemini' });
  } catch (error: any) {
    if (isGeminiQuotaOrBillingError(error)) {
      markGeminiQuotaExhausted();
    }
    const fallbackData = await enrichBandViaOpenDatabases(bandName, genre, city);
    return res.json({ success: true, data: fallbackData, provider: 'open-music-db' });
  }
});

bandsRouter.post(
  ['/api/scrape/metal-archives', '/api/scrape/discography'],
  requireAuth,
  scrapeLimiter,
  async (req: express.Request, res: express.Response) => {
    const startTime = Date.now();
    try {
      const rawBandName = req.body.bandName || req.body.query;
      const { country, genre, source = 'auto' } = req.body;
      if (!rawBandName || typeof rawBandName !== 'string') {
        return res.status(400).json({ error: 'Band name is required.' });
      }

      const cleanBandName = rawBandName.trim();
      console.log(
        `[DISCOGRAPHY SCRAPER] Initiating fast lookup for "${cleanBandName}" (source: ${source})...`
      );

      let releases: any[] = [];
      let matchedBand: any = null;
      let providerUsed = 'none';

      const browserHeaders = {
        'User-Agent':
          'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
        Accept: 'application/json, text/javascript, */*; q=0.01',
        'Accept-Language': 'en-US,en;q=0.9',
        Referer: 'https://www.metal-archives.com/',
        'X-Requested-With': 'XMLHttpRequest',
      };

      const fetchWithTimeout = async (url: string, options: any = {}, timeoutMs = 4500) => {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), timeoutMs);
        try {
          const response = await fetch(url, { ...options, signal: controller.signal });
          clearTimeout(timer);
          return response;
        } catch (err) {
          clearTimeout(timer);
          throw err;
        }
      };

      const fetchCoverArtWithTimeout = async (mbid: string, timeoutMs = 2500): Promise<string> => {
        try {
          const caaRes = await fetchWithTimeout(
            `https://coverartarchive.org/release-group/${mbid}`,
            { headers: { Accept: 'application/json' } },
            timeoutMs
          );
          if (caaRes.ok) {
            const caaData = await caaRes.json();
            const frontImg =
              caaData?.images?.find((img: any) => img.front) || caaData?.images?.[0];
            if (frontImg) {
              const rawUrl =
                frontImg.thumbnails?.['500'] ||
                frontImg.thumbnails?.large ||
                frontImg.thumbnails?.small ||
                frontImg.image ||
                '';
              return rawUrl.replace(/^http:\/\//i, 'https://');
            }
          }
        } catch (_) {}
        return '';
      };

      const fetchReleaseTracklist = async (
        releaseGroupMbid: string,
        timeoutMs = 3500
      ): Promise<{ tracks: string[]; label: string }> => {
        try {
          const rgRes = await fetchWithTimeout(
            `https://musicbrainz.org/ws/2/release?release-group=${releaseGroupMbid}&inc=recordings+labels+media&fmt=json&limit=5`,
            {
              headers: {
                'User-Agent': 'NexusCoreMusicOS/2.0 ( https://thenexuscoreapp.com )',
                Accept: 'application/json',
              },
            },
            timeoutMs
          );
          if (!rgRes.ok) return { tracks: [], label: '' };
          const rgData = await rgRes.json();
          const relList: any[] = rgData?.releases || [];
          if (relList.length === 0) return { tracks: [], label: '' };

          const bestRelease =
            relList.find((r) => r.media?.[0]?.tracks?.length > 0) || relList[0];
          const rawTracks: any[] = [];
          for (const medium of bestRelease.media || []) {
            if (Array.isArray(medium.tracks)) {
              rawTracks.push(...medium.tracks);
            }
          }
          const formattedTracks = rawTracks
            .map((t: any, idx: number) => {
              const title = t.title || t.recording?.title || `Track ${idx + 1}`;
              const lengthMs = t.length || t.recording?.length;
              if (lengthMs && typeof lengthMs === 'number') {
                const totalSec = Math.floor(lengthMs / 1000);
                const mins = Math.floor(totalSec / 60);
                const secs = String(totalSec % 60).padStart(2, '0');
                return `${title} (${mins}:${secs})`;
              }
              return title;
            })
            .filter(Boolean);

          const labelName = bestRelease['label-info']?.[0]?.label?.name || '';
          return { tracks: formattedTracks, label: labelName };
        } catch (_) {
          return { tracks: [], label: '' };
        }
      };

      const fetchItunesLookup = async (
        artistQuery: string,
        albumQuery?: string,
        timeoutMs = 2800
      ): Promise<{ coverUrl: string; tracks: string[]; label?: string }> => {
        try {
          const q = encodeURIComponent(
            albumQuery ? `${artistQuery} ${albumQuery}` : artistQuery
          );
          const itunesRes = await fetchWithTimeout(
            `https://itunes.apple.com/search?term=${q}&entity=album&limit=10`,
            { headers: { Accept: 'application/json' } },
            timeoutMs
          );
          if (!itunesRes.ok) return { coverUrl: '', tracks: [] };
          const itunesData = await itunesRes.json();
          const results: any[] = itunesData?.results || [];
          if (results.length === 0) return { coverUrl: '', tracks: [] };

          const normArtist = artistQuery.toLowerCase().trim();
          const normAlbum = (albumQuery || '').toLowerCase().trim();
          const exactArtistCandidates = results
            .filter(
              (r) =>
                r.artistName?.toLowerCase().trim() === normArtist &&
                (!normAlbum ||
                  r.collectionName?.toLowerCase().includes(normAlbum) ||
                  normAlbum.includes(r.collectionName?.toLowerCase().replace(/\s*-\s*(single|ep).*$/i, '').trim()))
            )
            .sort((a, b) => (b.trackCount || 0) - (a.trackCount || 0));

          const partialArtistCandidates = results
            .filter(
              (r) =>
                r.artistName?.toLowerCase().includes(normArtist) &&
                (!normAlbum || r.collectionName?.toLowerCase().includes(normAlbum))
            )
            .sort((a, b) => (b.trackCount || 0) - (a.trackCount || 0));

          const matchedAlbum = exactArtistCandidates[0] || partialArtistCandidates[0];

          if (!matchedAlbum) return { coverUrl: '', tracks: [] };

          const hiResArtwork = matchedAlbum.artworkUrl100
            ? matchedAlbum.artworkUrl100.replace('100x100bb', '600x600bb')
            : '';
          const copyrightLabel = matchedAlbum.copyright
            ? matchedAlbum.copyright.replace(/^℗\s*\d{4}\s*/, '').trim()
            : '';

          let tracks: string[] = [];
          if (matchedAlbum.collectionId) {
            try {
              const lookupRes = await fetchWithTimeout(
                `https://itunes.apple.com/lookup?id=${matchedAlbum.collectionId}&entity=song&limit=200`,
                { headers: { Accept: 'application/json' } },
                2500
              );
              if (lookupRes.ok) {
                const lookupData = await lookupRes.json();
                const songItems = (lookupData?.results || []).filter(
                  (item: any) => item.wrapperType === 'track'
                );
                tracks = songItems
                  .map((s: any) => {
                    const tName = s.trackName;
                    const durMs = s.trackTimeMillis;
                    if (durMs && typeof durMs === 'number') {
                      const totalSec = Math.floor(durMs / 1000);
                      const mins = Math.floor(totalSec / 60);
                      const secs = String(totalSec % 60).padStart(2, '0');
                      return `${tName} (${mins}:${secs})`;
                    }
                    return tName;
                  })
                  .filter(Boolean);
              }
            } catch (_) {}
          }

          return { coverUrl: hiResArtwork, tracks, label: copyrightLabel };
        } catch (_) {
          return { coverUrl: '', tracks: [] };
        }
      };

      const fetchBandcampArtistAlbums = async (artistQuery: string): Promise<any[]> => {
        try {
          const slug = artistQuery.toLowerCase().replace(/[^a-z0-9]/g, '');
          if (!slug) return [];
          const bcUrl = `https://${slug}.bandcamp.com/music`;
          const bcRes = await fetchWithTimeout(
            bcUrl,
            {
              headers: {
                'User-Agent':
                  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36',
                Accept: 'text/html',
              },
            },
            3200
          );
          if (!bcRes.ok) return [];
          const html = await bcRes.text();

          const foundAlbums: any[] = [];
          const gridRegex =
            /<li[^>]*class="[^"]*music-grid-item[^"]*"[^>]*>([\s\S]*?)<\/li>/gi;
          let match: RegExpExecArray | null;
          while ((match = gridRegex.exec(html)) !== null) {
            const block = match[1];
            const hrefMatch = block.match(/href="(\/(?:album|track)\/[^"]+)"/i);
            const titleMatch = block.match(
              /<p[^>]*class="[^"]*title[^"]*"[^>]*>([\s\S]*?)<\/p>/i
            );
            const imgMatch =
              block.match(/data-original="([^"]+)"/i) ||
              block.match(/<img[^>]+src="([^"]+)"/i);
            if (titleMatch) {
              const rawTitle = titleMatch[1]
                .replace(/<[^>]+>/g, '')
                .replace(/\s+/g, ' ')
                .trim();
              const itemUrl = hrefMatch ? `https://${slug}.bandcamp.com${hrefMatch[1]}` : bcUrl;
              const imgUrl = imgMatch ? imgMatch[1].replace(/_\d+\.jpg$/i, '_16.jpg') : '';
              const isTrack = hrefMatch ? hrefMatch[1].startsWith('/track/') : false;
              foundAlbums.push({
                title: rawTitle,
                year: new Date().getFullYear().toString(),
                type: isTrack ? 'Single' : 'Album',
                label: 'Bandcamp Official',
                cover_url: imgUrl,
                bandcamp_url: itemUrl,
                tracks: [],
              });
            }
          }

          if (foundAlbums.length === 0) {
            const ogTitle = html.match(
              /<meta[^>]+property=["']og:title["'][^>]+content=["']([^"']+)["']/i
            )?.[1];
            const ogImage = html.match(
              /<meta[^>]+property=["']og:image["'][^>]+content=["']([^"']+)["']/i
            )?.[1];
            if (ogTitle && !ogTitle.toLowerCase().includes('bandcamp')) {
              const cleanTitle = ogTitle.split(', by ')[0].trim();
              foundAlbums.push({
                title: cleanTitle,
                year: new Date().getFullYear().toString(),
                type: 'Album',
                label: 'Bandcamp Official',
                cover_url: ogImage || '',
                bandcamp_url: `https://${slug}.bandcamp.com`,
                tracks: [],
              });
            }
          }

          return foundAlbums.slice(0, 40);
        } catch (_) {
          return [];
        }
      };

      if (source === 'auto' || source === 'all' || source === 'metal-archives') {
        try {
          const searchUrl = `https://www.metal-archives.com/search/ajax-band-search/?field=name&query=${encodeURIComponent(cleanBandName)}&sEcho=1&iDisplayStart=0&iDisplayLength=10`;
          const searchRes = await fetchWithTimeout(
            searchUrl,
            { headers: browserHeaders },
            3500
          );

          if (searchRes.ok) {
            const contentType = searchRes.headers.get('content-type') || '';
            if (contentType.includes('application/json') || contentType.includes('text/plain')) {
              const searchJson = await searchRes.json();
              const aaData: any[] = searchJson?.aaData || [];

              if (aaData.length > 0) {
                const parsedCandidates = aaData
                  .map((row: string[]) => {
                    const linkHtml = row[0] || '';
                    const genreText = row[1] || '';
                    const countryText = row[2] || '';
                    const hrefMatch = linkHtml.match(
                      /href=["']https?:\/\/www\.metal-archives\.com\/bands\/([^/"']+)\/(\d+)["']/i
                    );
                    const nameMatch = linkHtml.match(/<a[^>]*>(.*?)<\/a>/i);
                    return {
                      slug: hrefMatch ? hrefMatch[1] : '',
                      id: hrefMatch ? hrefMatch[2] : '',
                      name: nameMatch
                        ? nameMatch[1].replace(/<[^>]+>/g, '').trim()
                        : cleanBandName,
                      genre: genreText.replace(/<[^>]+>/g, '').trim(),
                      country: countryText.replace(/<[^>]+>/g, '').trim(),
                    };
                  })
                  .filter((c) => c.id);

                if (parsedCandidates.length > 0) {
                  const normalizedTarget = cleanBandName.toLowerCase();
                  matchedBand =
                    parsedCandidates.find((c) => {
                      const exactName = c.name.toLowerCase() === normalizedTarget;
                      const countryMatch =
                        country && c.country.toLowerCase().includes(country.toLowerCase());
                      return exactName && countryMatch;
                    }) ||
                    parsedCandidates.find((c) => c.name.toLowerCase() === normalizedTarget) ||
                    parsedCandidates[0];

                  const discogUrl = `https://www.metal-archives.com/band/discography/id/${matchedBand.id}/tab/all`;
                  const discogRes = await fetchWithTimeout(
                    discogUrl,
                    {
                      headers: {
                        ...browserHeaders,
                        Accept: 'text/html, */*; q=0.01',
                      },
                    },
                    3500
                  );

                  if (discogRes.ok) {
                    const discogHtml = await discogRes.text();
                    const rowRegex = /<tr[^>]*>([\s\S]*?)<\/tr>/gi;
                    let rowMatch: RegExpExecArray | null;

                    while ((rowMatch = rowRegex.exec(discogHtml)) !== null) {
                      const trContent = rowMatch[1];
                      if (trContent.includes('<th')) continue;

                      const tdRegex = /<td[^>]*>([\s\S]*?)<\/td>/gi;
                      const cells: string[] = [];
                      let tdMatch: RegExpExecArray | null;
                      while ((tdMatch = tdRegex.exec(trContent)) !== null) {
                        cells.push(tdMatch[1]);
                      }

                      if (cells.length >= 3) {
                        const albumCell = cells[0];
                        const typeCell = cells[1];
                        const yearCell = cells[2];

                        const albumUrlMatch = albumCell.match(
                          /href=["'](https?:\/\/www\.metal-archives\.com\/albums\/[^"']+\/(\d+))["']/i
                        );
                        const rawTitle = albumCell
                          .replace(/<[^>]+>/g, '')
                          .replace(/\s+/g, ' ')
                          .trim();
                        const rawType = typeCell
                          .replace(/<[^>]+>/g, '')
                          .replace(/\s+/g, ' ')
                          .trim();
                        const rawYear = yearCell
                          .replace(/<[^>]+>/g, '')
                          .replace(/\s+/g, ' ')
                          .trim();

                        if (rawTitle) {
                          let mappedType = 'Album';
                          const lowerType = rawType.toLowerCase();
                          if (lowerType.includes('ep')) mappedType = 'EP';
                          else if (lowerType.includes('single')) mappedType = 'Single';
                          else if (lowerType.includes('demo')) mappedType = 'Demo';
                          else if (lowerType.includes('split')) mappedType = 'Split';
                          else if (lowerType.includes('live')) mappedType = 'Live Album';
                          else if (lowerType.includes('compilation')) mappedType = 'Compilation';

                          releases.push({
                            title: rawTitle,
                            type: mappedType,
                            originalType: rawType,
                            year: rawYear || 'Unknown',
                            albumUrl: albumUrlMatch ? albumUrlMatch[1] : '',
                            albumId: albumUrlMatch ? albumUrlMatch[2] : '',
                            label: 'Encyclopaedia Metallum',
                            cover_url: '',
                            tracks: [],
                          });
                        }
                      }
                    }

                    if (releases.length > 0) {
                      providerUsed = 'metal-archives';
                      const topMaReleases = releases.slice(0, 12);
                      await Promise.allSettled(
                        topMaReleases.map(async (rel) => {
                          const itunesInfo = await fetchItunesLookup(cleanBandName, rel.title, 2500);
                          if (itunesInfo.coverUrl) rel.cover_url = itunesInfo.coverUrl;
                          if (itunesInfo.tracks.length > 0) rel.tracks = itunesInfo.tracks;
                          if (itunesInfo.label && rel.label === 'Encyclopaedia Metallum') {
                            rel.label = itunesInfo.label;
                          }
                        })
                      );
                    }
                  }
                }
              }
            }
          }
        } catch (maErr: any) {
          console.warn(
            `[DISCOGRAPHY SCRAPER] Metal Archives blocked or timed out (${maErr.message}). Falling back to MusicBrainz...`
          );
        }
      }

      if (releases.length === 0 && (source === 'auto' || source === 'all' || source === 'metal-archives' || source === 'google')) {
        try {
          console.log(
            `[DISCOGRAPHY SCRAPER] Querying MusicBrainz API for "${cleanBandName}"...`
          );
          const mbHeaders = {
            'User-Agent': 'NexusCoreMusicOS/2.0 ( https://thenexuscoreapp.com )',
            Accept: 'application/json',
          };

          const artistSearchUrl = `https://musicbrainz.org/ws/2/artist/?query=artist:${encodeURIComponent(`"${cleanBandName}"`)}&fmt=json&limit=25`;
          const mbSearchRes = await fetchWithTimeout(artistSearchUrl, { headers: mbHeaders }, 4500);

          if (mbSearchRes.ok) {
            const mbData = await mbSearchRes.json();
            const artists: any[] = mbData?.artists || [];

            if (artists.length > 0) {
              const normName = cleanBandName.toLowerCase();
              const isHeavyArtist = (a: any) => {
                const dis = (a.disambiguation || '').toLowerCase();
                const tags = (a.tags || []).map((t: any) => (t.name || '').toLowerCase()).join(' ');
                const combined = `${dis} ${tags}`;
                return /metal|death|grind|black|thrash|doom|sludge|hardcore|gore|brutal|crust|punk|rock/.test(combined);
              };

              const bestArtist =
                artists.find((a) => {
                  const exact = (a.name || '').toLowerCase() === normName;
                  const countryMatch =
                    country &&
                    ((a.country || '').toLowerCase() === country.toLowerCase() ||
                      (a.area?.name || '').toLowerCase().includes(country.toLowerCase()));
                  return exact && countryMatch && isHeavyArtist(a);
                }) ||
                artists.find((a) => (a.name || '').toLowerCase() === normName && isHeavyArtist(a)) ||
                artists.find((a) => {
                  const exact = (a.name || '').toLowerCase() === normName;
                  const countryMatch =
                    country &&
                    ((a.country || '').toLowerCase() === country.toLowerCase() ||
                      (a.area?.name || '').toLowerCase().includes(country.toLowerCase()));
                  return exact && countryMatch;
                }) ||
                artists.find((a) => (a.name || '').toLowerCase() === normName) ||
                artists[0];

              matchedBand = {
                id: bestArtist.id,
                name: bestArtist.name,
                genre:
                  bestArtist.tags
                    ?.slice(0, 3)
                    .map((t: any) => t.name)
                    .join(', ') ||
                  genre ||
                  'Heavy Music',
                country: bestArtist.area?.name || bestArtist.country || country || 'Unknown',
              };

              // Respect MusicBrainz 1-req/sec rate limit between artist search and release-group query
              await new Promise((r) => setTimeout(r, 1050));

              const rgUrl = `https://musicbrainz.org/ws/2/release-group?artist=${bestArtist.id}&fmt=json&limit=100`;
              const rgRes = await fetchWithTimeout(rgUrl, { headers: mbHeaders }, 5500);

              if (rgRes.ok) {
                const rgData = await rgRes.json();
                const releaseGroups: any[] = rgData?.['release-groups'] || [];

                const sortedGroups = releaseGroups.sort((a, b) => {
                  const yearA = parseInt(
                    (a['first-release-date'] || '9999').substring(0, 4),
                    10
                  );
                  const yearB = parseInt(
                    (b['first-release-date'] || '9999').substring(0, 4),
                    10
                  );
                  return yearA - yearB;
                });

                // Keep up to 60 releases so prolific grind/death metal bands (e.g. Birdflesh with 29+ releases) are never truncated
                const topGroups = sortedGroups.slice(0, 60);

                // Parallel Cover Art Archive lookup (no 1-req/sec rate limit on coverartarchive.org)
                const enrichedReleases = await Promise.all(
                  topGroups.map(async (rg) => {
                    const primaryType = rg['primary-type'] || 'Album';
                    const secondaryTypes: string[] = rg['secondary-types'] || [];
                    let mappedType = 'Album';

                    if (secondaryTypes.includes('Live')) mappedType = 'Live Album';
                    else if (secondaryTypes.includes('Compilation')) mappedType = 'Compilation';
                    else if (secondaryTypes.includes('Demo')) mappedType = 'Demo';
                    else if ((rg.title || '').includes(' / ')) mappedType = 'Split';
                    else if (primaryType === 'EP') mappedType = 'EP';
                    else if (primaryType === 'Single') mappedType = 'Single';

                    const releaseYear = rg['first-release-date']
                      ? rg['first-release-date'].substring(0, 4)
                      : 'Unknown';

                    const caaCover = await fetchCoverArtWithTimeout(rg.id, 2500);

                    return {
                      title: rg.title,
                      type: mappedType,
                      originalType: secondaryTypes.length > 0 ? secondaryTypes[0] : primaryType,
                      year: releaseYear,
                      albumUrl: `https://musicbrainz.org/release-group/${rg.id}`,
                      albumId: rg.id,
                      label: 'MusicBrainz Verified',
                      cover_url: caaCover,
                      tracks: [] as string[],
                    };
                  })
                );

                // Fetch tracklists for top full-length albums sequentially with rate-limit spacing (max 4 to keep response fast)
                let mbTrackFetches = 0;
                for (const rel of enrichedReleases) {
                  if (rel.tracks.length === 0 && rel.albumId && rel.type === 'Album' && mbTrackFetches < 4) {
                    mbTrackFetches++;
                    await new Promise((r) => setTimeout(r, 1050));
                    const mbDetail = await fetchReleaseTracklist(rel.albumId, 3200);
                    if (mbDetail.tracks.length > 0) rel.tracks = mbDetail.tracks;
                    if (mbDetail.label && rel.label === 'MusicBrainz Verified') {
                      rel.label = mbDetail.label;
                    }
                  }
                }

                if (enrichedReleases.length > 0) {
                  releases = enrichedReleases;
                  providerUsed = 'musicbrainz';
                }
              }
            }
          }
        } catch (mbErr: any) {
          console.warn(
            `[DISCOGRAPHY SCRAPER] MusicBrainz lookup warning: ${mbErr.message}`
          );
        }
      }

      if (source === 'auto' || source === 'all' || source === 'bandcamp' || releases.length < 5) {
        try {
          const bcAlbums = await fetchBandcampArtistAlbums(cleanBandName);
          if (bcAlbums.length > 0) {
            const existingTitles = new Set(
              releases.map((r) => (r.title || '').toLowerCase().trim())
            );
            for (const bcRel of bcAlbums) {
              const norm = (bcRel.title || '').toLowerCase().trim();
              if (norm && !existingTitles.has(norm)) {
                releases.push(bcRel);
                existingTitles.add(norm);
              }
            }
            if (providerUsed === 'none') {
              providerUsed = 'bandcamp';
              matchedBand = {
                name: cleanBandName,
                genre: genre || 'Independent / Underground',
                country: country || 'Unknown',
              };
            }
          }
        } catch (_) {}
      }

      // Always enrich and merge with iTunes when source is auto/all/itunes so streaming releases & HD artwork/tracklists combine with MusicBrainz
      if (releases.length === 0 || source === 'auto' || source === 'all' || source === 'itunes') {
        try {
          const normTarget = cleanBandName.toLowerCase();
          const isHeavyGenre = (g: string) => /metal|rock|punk|alternative|hardcore|grind|indie/i.test(g || '');
          const isNonHeavyGenre = (g: string) => /hip-hop|rap|afro|pop|r&b|soul|country|dance|house|trance|techno|jazz|classical|reggae|latin/i.test(g || '');

          const artistRes = await fetchWithTimeout(
            `https://itunes.apple.com/search?term=${encodeURIComponent(cleanBandName)}&entity=musicArtist&limit=25`,
            { headers: { Accept: 'application/json' } },
            3200
          );
          if (artistRes.ok) {
            const artistData = await artistRes.json();
            const artistResults: any[] = artistData?.results || [];
            const exactArtists = artistResults.filter(
              (a) => (a.artistName || '').toLowerCase().trim() === normTarget
            );
            const bestItunesArtist =
              exactArtists.find((a) => isHeavyGenre(a.primaryGenreName)) ||
              exactArtists[0] ||
              artistResults.find((a) => isHeavyGenre(a.primaryGenreName)) ||
              artistResults[0];

            if (bestItunesArtist?.artistId) {
              const albumsRes = await fetchWithTimeout(
                `https://itunes.apple.com/lookup?id=${bestItunesArtist.artistId}&entity=album&limit=50`,
                { headers: { Accept: 'application/json' } },
                3500
              );
              if (albumsRes.ok) {
                const albumsData = await albumsRes.json();
                let collections = (albumsData?.results || []).filter(
                  (r: any) =>
                    r.wrapperType === 'collection' &&
                    (r.artistName || '').toLowerCase().trim() === (bestItunesArtist.artistName || '').toLowerCase().trim()
                );
                const heavyCollections = collections.filter((r: any) => !isNonHeavyGenre(r.primaryGenreName));
                if (heavyCollections.length > 0) collections = heavyCollections;

                if (collections.length > 0) {
                  const colIds = collections.map((c: any) => c.collectionId).filter(Boolean);
                  const tracksByCol = new Map<number, string[]>();
                  for (let i = 0; i < colIds.length; i += 8) {
                    const chunk = colIds.slice(i, i + 8);
                    try {
                      const sRes = await fetchWithTimeout(
                        `https://itunes.apple.com/lookup?id=${chunk.join(',')}&entity=song&limit=300`,
                        { headers: { Accept: 'application/json' } },
                        3000
                      );
                      if (sRes.ok) {
                        const sData = await sRes.json();
                        const songItems = (sData?.results || []).filter((x: any) => x.wrapperType === 'track');
                        songItems.sort((a: any, b: any) => (a.trackNumber || 0) - (b.trackNumber || 0));
                        for (const s of songItems) {
                          const list = tracksByCol.get(s.collectionId) || [];
                          const durMs = s.trackTimeMillis;
                          if (durMs && typeof durMs === 'number') {
                            const totalSec = Math.floor(durMs / 1000);
                            const mins = Math.floor(totalSec / 60);
                            const secs = String(totalSec % 60).padStart(2, '0');
                            list.push(`${s.trackName} (${mins}:${secs})`);
                          } else if (s.trackName) {
                            list.push(s.trackName);
                          }
                          tracksByCol.set(s.collectionId, list);
                        }
                      }
                    } catch (_) {}
                  }

                  const itunesReleases = collections.map((c: any) => ({
                    title: c.collectionName,
                    type: /-\s*ep/i.test(c.collectionName || '')
                      ? 'EP'
                      : /-\s*single/i.test(c.collectionName || '') || c.trackCount === 1
                      ? 'Single'
                      : 'Album',
                    originalType: 'Album',
                    year: (c.releaseDate || '').substring(0, 4) || 'Unknown',
                    label: c.copyright ? c.copyright.replace(/^℗\s*\d{4}\s*/, '').trim() : 'Apple Music Verified',
                    cover_url: c.artworkUrl100 ? c.artworkUrl100.replace('100x100bb', '600x600bb') : '',
                    tracks: tracksByCol.get(c.collectionId) || [],
                  }));

                  if (releases.length === 0) {
                    releases = itunesReleases;
                    providerUsed = 'itunes';
                    matchedBand = {
                      name: bestItunesArtist.artistName || cleanBandName,
                      genre: bestItunesArtist.primaryGenreName || genre || 'Metal',
                      country: country || 'Global',
                    };
                  } else {
                    const byNormTitle = new Map<string, number>();
                    releases.forEach((r, idx) => {
                      const norm = (r.title || '').toLowerCase().replace(/\s*-\s*(single|ep).*$/i, '').trim();
                      if (norm) byNormTitle.set(norm, idx);
                    });
                    for (const ir of itunesReleases) {
                      const norm = (ir.title || '').toLowerCase().replace(/\s*-\s*(single|ep).*$/i, '').trim();
                      if (!norm) continue;
                      const matchIdx = byNormTitle.get(norm);
                      if (matchIdx !== undefined) {
                        const existingRel = releases[matchIdx];
                        if (!existingRel.cover_url && ir.cover_url) existingRel.cover_url = ir.cover_url;
                        if ((!existingRel.tracks || existingRel.tracks.length === 0) && ir.tracks.length > 0) {
                          existingRel.tracks = ir.tracks;
                        }
                        if (existingRel.label === 'MusicBrainz Verified' && ir.label) {
                          existingRel.label = ir.label;
                        }
                      } else {
                        releases.push(ir);
                        byNormTitle.set(norm, releases.length - 1);
                      }
                    }
                  }
                }
              }
            }
          }
        } catch (_) {}
      }

      // Check seeded community bands catalog before falling back to Gemini
      if (releases.length === 0) {
        const normTarget = cleanBandName.toLowerCase();
        const seedMatch = INITIAL_COMMUNITY_BANDS.find(
          (b: any) =>
            (b.name || b.band_name || '').toLowerCase().trim() === normTarget ||
            (b.custom_slug || '').toLowerCase().trim() === normTarget.replace(/[^a-z0-9]+/g, '-')
        );
        if (seedMatch && Array.isArray(seedMatch.discography) && seedMatch.discography.length > 0) {
          releases = seedMatch.discography.map((r: any) => ({
            title: r.title,
            type: r.type || 'Album',
            originalType: r.type || 'Album',
            year: String(r.year || 'Unknown'),
            label: r.label || seedMatch.record_label || 'Independent',
            cover_url: r.cover_url || r.cover_image || '',
            tracks: Array.isArray(r.tracks)
              ? r.tracks.map((t: any) =>
                  typeof t === 'string'
                    ? t
                    : `${t.title || 'Track'} (${t.duration || '3:30'})`
                )
              : [],
          }));
          matchedBand = {
            name: seedMatch.name || cleanBandName,
            country: seedMatch.country || country || 'Global',
            genre: seedMatch.genre || genre || 'Extreme Metal',
          };
          providerUsed = 'community-seed';
        }
      }

      if (releases.length === 0) {
        const ai = await getGemini();
        if (ai) {
          try {
            const aiRes = await ai.models.generateContent({
              model: 'gemini-4-hydrogen',
              contents: `Find the official discography (albums, EPs, demos, singles) for the musical artist or metal/rock/punk band "${cleanBandName}" ${country ? `from ${country}` : ''} ${genre ? `(${genre})` : ''}. Search Metal Archives, Bandcamp, Spotify, and Discogs. Return a JSON object with a "releases" array containing objects with "title", "year", "type" (Album, EP, Single, Demo, Split), "label", and "tracks" (array of track titles if known).`,
              config: {
                tools: [{ googleSearch: {} }],
                responseMimeType: 'application/json',
                responseSchema: {
                  type: Type.OBJECT,
                  properties: {
                    bandName: { type: Type.STRING },
                    country: { type: Type.STRING },
                    genre: { type: Type.STRING },
                    releases: {
                      type: Type.ARRAY,
                      items: {
                        type: Type.OBJECT,
                        properties: {
                          title: { type: Type.STRING },
                          year: { type: Type.STRING },
                          type: { type: Type.STRING },
                          label: { type: Type.STRING },
                          tracks: {
                            type: Type.ARRAY,
                            items: { type: Type.STRING },
                          },
                        },
                        required: ['title', 'year', 'type'],
                      },
                    },
                  },
                  required: ['releases'],
                },
              },
            });

            if (aiRes.text) {
              const parsed = JSON.parse(aiRes.text);
              if (Array.isArray(parsed.releases) && parsed.releases.length > 0) {
                releases = await Promise.all(
                  parsed.releases.map(async (r: any, idx: number) => {
                    let coverUrl = '';
                    let tracks: string[] = Array.isArray(r.tracks) ? r.tracks : [];
                    if (idx < 8) {
                      const itunesInfo = await fetchItunesLookup(cleanBandName, r.title, 2200);
                      coverUrl = itunesInfo.coverUrl;
                      if (tracks.length === 0 && itunesInfo.tracks.length > 0) {
                        tracks = itunesInfo.tracks;
                      }
                    }
                    return {
                      title: r.title,
                      type: r.type || 'Album',
                      originalType: r.type || 'Album',
                      year: r.year || 'Unknown',
                      label: r.label || 'Independent',
                      cover_url: coverUrl,
                      tracks,
                    };
                  })
                );
                matchedBand = {
                  name: parsed.bandName || cleanBandName,
                  country: parsed.country || country || 'Unknown',
                  genre: parsed.genre || genre || 'Metal',
                };
                providerUsed = 'gemini-search';
              }
            }
          } catch (aiErr: any) {
            if (isGeminiQuotaOrBillingError(aiErr)) {
              markGeminiQuotaExhausted();
            }
          }
        }
      }

      const elapsedMs = Date.now() - startTime;
      console.log(
        `[DISCOGRAPHY SCRAPER] Completed for "${cleanBandName}" via [${providerUsed}] in ${elapsedMs}ms (${releases.length} releases found).`
      );

      return res.json({
        success: releases.length > 0,
        found: releases.length > 0,
        provider: providerUsed,
        elapsedMs,
        bandName: matchedBand?.name || cleanBandName,
        genre: matchedBand?.genre || genre || 'Extreme Metal',
        country: matchedBand?.country || country || 'Global',
        band: matchedBand || {
          name: cleanBandName,
          genre: genre || '',
          country: country || '',
        },
        releases,
      });
    } catch (error: any) {
      console.error('[DISCOGRAPHY SCRAPER ERROR]:', error);
      res.status(500).json({ error: error.message || 'Failed to fetch discography.' });
    }
  }
);

// ============================================================
// CONTENT-AWARE SCREENSHOT / IMAGE & SMART TRACKLIST PARSER
// ============================================================
bandsRouter.post(
  '/api/scrape/parse-discography-image',
  requireAuth,
  scrapeLimiter,
  express.json({ limit: '25mb' }),
  async (req: express.Request, res: express.Response) => {
    try {
      const {
        images = [],
        rawText = '',
        bandName = '',
        defaultAlbumTitle = '',
        defaultYear = '',
        defaultType = 'Full-length',
        defaultLabel = '',
      } = req.body || {};

      const imageList: string[] = Array.isArray(images) ? images.filter(Boolean) : [];
      if (imageList.length === 0 && (!rawText || !String(rawText).trim())) {
        return res.status(400).json({
          error: 'Please provide at least one screenshot image or pasted tracklist text.',
        });
      }

      const parseRawTextDeterministic = (text: string) => {
        const lines = String(text || '')
          .split(/\r?\n/)
          .map((l) => l.replace(/\bShow lyrics\b/gi, '').replace(/\(loading lyrics\.\.\.\)/gi, '').trim())
          .filter(Boolean);
        const tracks: { num: string; number: number; title: string; duration: string }[] = [];
        for (const line of lines) {
          if (/^(Side [A-Z]|Disc \d+|Songs|Total playing time|Additional notes|Reviews)/i.test(line)) continue;
          const match = line.match(/^(?:(\d+)[\.\)\-\s]+)?(.+?)(?:\s+[\(\[]?(\d{1,2}:\d{2})[\)\]]?)?$/);
          if (match) {
            const title = (match[2] || '').trim();
            if (!title || /^\d{1,2}:\d{2}$/.test(title)) continue;
            const num = tracks.length + 1;
            tracks.push({
              num: String(num),
              number: num,
              title,
              duration: match[3] ? match[3].replace(/^0(\d:)/, '$1') : '3:30',
            });
          }
        }
        return tracks;
      };

      const ai = await getGemini();
      if (!ai) {
        if (rawText && String(rawText).trim()) {
          const parsedTracks = parseRawTextDeterministic(String(rawText));
          return res.json({
            success: parsedTracks.length > 0,
            bandName: bandName || 'Artist',
            genre: 'Extreme Metal',
            country: 'Global',
            releases: [
              {
                title: defaultAlbumTitle || 'Imported Release',
                year: defaultYear || String(new Date().getFullYear()),
                release_date: defaultYear || String(new Date().getFullYear()),
                type: defaultType || 'Full-length',
                label: defaultLabel || 'Metal Archives Verified',
                catalog_id: '',
                cover_url: '',
                tracks: parsedTracks,
              },
            ],
          });
        }
        return res.status(503).json({
          error: 'Vision AI parser is temporarily unavailable while API credits are exhausted. Please paste the tracklist text directly.',
        });
      }

      const parts: any[] = [];
      for (const imgStr of imageList.slice(0, 5)) {
        const match = String(imgStr).match(/^data:(image\/[a-zA-Z0-9.+-]+);base64,(.+)$/);
        if (match) {
          parts.push({
            inlineData: {
              mimeType: match[1],
              data: match[2],
            },
          });
        } else if (String(imgStr).length > 100 && !String(imgStr).startsWith('http')) {
          parts.push({
            inlineData: {
              mimeType: 'image/png',
              data: String(imgStr),
            },
          });
        }
      }

      const promptText = `You are an expert heavy metal archivist and OCR extractor for Encyclopaedia Metallum (Metal-Archives), Bandcamp, Discogs, Spotify, and CD back covers.
Analyze the attached screenshot(s)${rawText ? ' and pasted text' : ''} and extract the complete release information and tracklist(s).

Context hints (use if not explicitly visible in the screenshot):
- Band Name: "${bandName || 'Unknown Artist'}"
- Default Album Title (if screenshot only crops the tracklist rows): "${defaultAlbumTitle || ''}"
- Default Release Year: "${defaultYear || ''}"
- Default Release Type: "${defaultType || 'Full-length'}"
- Default Record Label: "${defaultLabel || ''}"
${rawText ? `\nAdditional Pasted Text:\n${rawText}\n` : ''}

Extraction Rules:
1. Ignore UI clutter such as "Show lyrics", "(loading lyrics...)", "Songs", "Total playing time", "Side A / Side B", "Disc 1 / Disc 2", "Reviews", "Additional notes", or browser tabs.
2. For each release shown (whether a single album tracklist page or a multi-release discography table):
   - Extract "title" (if only tracks are visible in the screenshot and no album title is shown, use the Default Album Title if provided, or infer the official album title from the band "${bandName}" and track names).
   - Extract "year" (4-digit year, e.g., "2012").
   - Extract "type" ("Full-length", "EP", "Demo", "Split", "Single", "Live", or "Compilation").
   - Extract "label" (record label name, e.g. "Metal Blade Records", "Unique Leader Records", or "Independent").
   - Extract "catalogId" (catalog number if visible, e.g. "3984-15150-2").
   - Extract "tracks": ordered array of tracks with "number" (integer starting at 1), "title" (clean song title without track number or "Show lyrics"), and "duration" (formatted as "M:SS" or "MM:SS", e.g., "3:45" or "04:10" -> "4:10"; default to "3:30" if duration is not shown).`;

      parts.push({ text: promptText });

      const aiRes = await ai.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: { parts },
        config: {
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              bandName: { type: Type.STRING },
              genre: { type: Type.STRING },
              country: { type: Type.STRING },
              releases: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    title: { type: Type.STRING },
                    year: { type: Type.STRING },
                    type: { type: Type.STRING },
                    label: { type: Type.STRING },
                    catalogId: { type: Type.STRING },
                    tracks: {
                      type: Type.ARRAY,
                      items: {
                        type: Type.OBJECT,
                        properties: {
                          number: { type: Type.INTEGER },
                          title: { type: Type.STRING },
                          duration: { type: Type.STRING },
                        },
                        required: ['number', 'title', 'duration'],
                      },
                    },
                  },
                  required: ['title', 'type', 'tracks'],
                },
              },
            },
            required: ['releases'],
          },
        },
      });

      const rawJson = (aiRes.text || '{}').trim();
      const parsed = JSON.parse(rawJson);
      const resolvedBandName = parsed.bandName || bandName || 'Artist';
      const extractedReleases: any[] = Array.isArray(parsed.releases) ? parsed.releases : [];

      // Enrich cover artwork (and missing tracks if a discography table screenshot had no tracks) via Apple Music / Cover Art Archive
      const enriched = await Promise.all(
        extractedReleases.map(async (rel: any) => {
          const rTitle = (rel.title || defaultAlbumTitle || 'Untitled Release').trim();
          const rYear = (rel.year || defaultYear || new Date().getFullYear().toString()).replace(/[^0-9]/g, '').slice(0, 4) || new Date().getFullYear().toString();
          const rType = rel.type || defaultType || 'Full-length';
          let rLabel = rel.label || defaultLabel || 'Metal Archives Verified';
          let coverUrl = '';
          let tracks = Array.isArray(rel.tracks)
            ? rel.tracks.map((t: any, idx: number) => ({
                num: String(t.number || idx + 1),
                number: Number(t.number || idx + 1),
                title: String(t.title || `Track ${idx + 1}`).replace(/\bShow lyrics\b/gi, '').trim(),
                duration: String(t.duration || '3:30').replace(/^0(\d:)/, '$1').trim(),
              }))
            : [];

          try {
            const q = encodeURIComponent(`${resolvedBandName} ${rTitle}`);
            const itRes = await fetch(`https://itunes.apple.com/search?term=${q}&entity=album&limit=10`);
            if (itRes.ok) {
              const itData = await itRes.json();
              const results: any[] = itData?.results || [];
              const normA = resolvedBandName.toLowerCase().trim();
              const normT = rTitle.toLowerCase().trim();
              const matched = results
                .filter(
                  (r) =>
                    (r.artistName?.toLowerCase().includes(normA) || normA.includes(r.artistName?.toLowerCase())) &&
                    (r.collectionName?.toLowerCase().includes(normT) || normT.includes(r.collectionName?.toLowerCase().replace(/\s*-\s*(single|ep).*$/i, '').trim()))
                )
                .sort((a, b) => (b.trackCount || 0) - (a.trackCount || 0))[0];

              if (matched) {
                if (matched.artworkUrl100) {
                  coverUrl = matched.artworkUrl100.replace('100x100bb', '600x600bb');
                }
                if ((!rLabel || rLabel === 'Metal Archives Verified') && matched.copyright) {
                  rLabel = matched.copyright.replace(/^℗\s*\d{4}\s*/, '').trim();
                }
                if (tracks.length === 0 && matched.collectionId) {
                  const sRes = await fetch(`https://itunes.apple.com/lookup?id=${matched.collectionId}&entity=song&limit=200`);
                  if (sRes.ok) {
                    const sData = await sRes.json();
                    const songs = (sData?.results || []).filter((x: any) => x.wrapperType === 'track');
                    songs.sort((a, b) => (a.trackNumber || 0) - (b.trackNumber || 0));
                    tracks = songs.map((s: any, idx: number) => {
                      const durMs = s.trackTimeMillis;
                      const dur = durMs
                        ? `${Math.floor(durMs / 60000)}:${String(Math.floor((durMs % 60000) / 1000)).padStart(2, '0')}`
                        : '3:30';
                      return {
                        num: String(idx + 1),
                        number: idx + 1,
                        title: s.trackName || `Track ${idx + 1}`,
                        duration: dur,
                        previewUrl: s.previewUrl || undefined,
                      };
                    });
                  }
                }
              }
            }
          } catch (_) {}

          return {
            title: rTitle,
            year: rYear,
            release_date: rYear,
            type: rType,
            label: rLabel,
            catalog_id: rel.catalogId || '',
            cover_url: coverUrl,
            tracks,
          };
        })
      );

      return res.json({
        success: enriched.length > 0,
        bandName: resolvedBandName,
        genre: parsed.genre || 'Extreme Metal',
        country: parsed.country || 'Global',
        releases: enriched,
      });
    } catch (err: any) {
      if (isGeminiQuotaOrBillingError(err)) {
        markGeminiQuotaExhausted();
        return res.status(503).json({
          error: 'Vision AI parser is temporarily unavailable while API credits are exhausted. Please paste the tracklist text directly.',
        });
      }
      console.error('[SCREENSHOT DISCOGRAPHY PARSER ERROR]:', err);
      return res.status(500).json({
        error: err?.message || 'Failed to parse screenshot discography.',
      });
    }
  }
);

// ============================================================
// RELEASES / DISCOGRAPHY LOCAL & SERVER PERSISTENCE
// ============================================================
const primaryReleasesFile = path.join(dataDir, 'releases_cache.json');

function normalizeServerReleaseTitleKey(rawTitle?: string | null, bandName?: string | null): string {
  let clean = String(rawTitle || '')
    .toLowerCase()
    .trim()
    .replace(/\s+/g, ' ');
  if (!clean) return '';

  for (let pass = 0; pass < 3; pass++) {
    const prev = clean;
    clean = clean
      .replace(
        /\s*\((?:ep|lp|single|split|demo|vinyl(?:\s+lp)?(?:\s*\/\s*cd)?|cd(?:\s+digipak)?|cassette(?:\s+tape)?|digital(?:\s+master)?|deluxe(?:\s+edition)?|re[-\s]?issue|remaster(?:ed)?|explicit|bonus\s+track\s+version)\)\s*$/i,
        ''
      )
      .replace(/(?:\s*[-–—:]\s*|\s+)(?:ep|lp|single|split|demo)\s*$/i, '')
      .trim();
    if (clean === prev) break;
  }

  const bandLower = String(bandName || '')
    .toLowerCase()
    .trim()
    .replace(/\s+/g, ' ');
  if (bandLower) {
    for (const sep of [' - ', ' – ', ' — ', ': ']) {
      if (clean.startsWith(bandLower + sep)) {
        const stripped = clean.slice(bandLower.length + sep.length).trim();
        if (stripped) clean = stripped;
        break;
      }
    }
  }

  return clean.replace(/[^a-z0-9]/g, '');
}

function getServerReleaseScore(r: any): number {
  let score = 0;
  const cover = String(r?.cover_url || r?.cover_image || r?.coverUrl || r?.coverImage || '').trim();
  if (cover.includes('audio-vault') || cover.includes('supabase.co/storage')) score += 40;
  else if (cover.startsWith('http')) score += 15;
  const tracks = Array.isArray(r?.tracks) ? r.tracks : [];
  score += Math.min(tracks.length, 30) * 3;
  score += tracks.filter((t: any) => Boolean(t?.audioUrl || t?.url)).length * 20;
  if (r?.formats && typeof r.formats === 'object' && Object.keys(r.formats).length > 0) score += 25;
  if (r?.band_name || r?.band || r?.artist) score += 5;
  const cat = String(r?.catalog_id || r?.catalogId || '').trim();
  if (cat && !cat.startsWith('IT-')) score += 5;
  return score;
}

function deduplicateServerReleases(list: any[]): any[] {
  if (!Array.isArray(list) || list.length === 0) return [];
  const sorted = [...list]
    .filter((r) => r && r.title)
    .sort((a, b) => getServerReleaseScore(b) - getServerReleaseScore(a));

  const winners: any[] = [];
  const keyMap = new Map<string, number>();

  for (const r of sorted) {
    const idKey = r.id ? `id:${String(r.id).trim()}` : '';
    const bandScope = String(r.band_id || r.band_name || r.band || r.artist || '').toLowerCase().trim();
    const normTitle = normalizeServerReleaseTitleKey(r.title, r.band_name || r.band || r.artist);
    const titleKey = normTitle ? `title:${bandScope}::${normTitle}` : '';

    let matchedIdx: number | undefined;
    if (idKey && keyMap.has(idKey)) matchedIdx = keyMap.get(idKey);
    else if (titleKey && keyMap.has(titleKey)) matchedIdx = keyMap.get(titleKey);

    if (matchedIdx !== undefined) {
      const prev = winners[matchedIdx];
      const prevTracks = Array.isArray(prev.tracks) ? prev.tracks : [];
      const curTracks = Array.isArray(r.tracks) ? r.tracks : [];
      const prevCover = prev.cover_url || prev.cover_image || prev.coverUrl || prev.coverImage || '';
      const curCover = r.cover_url || r.cover_image || r.coverUrl || r.coverImage || '';
      const bestCover = prevCover.includes('audio-vault') || !curCover.includes('audio-vault') ? (prevCover || curCover) : curCover;
      winners[matchedIdx] = {
        ...r,
        ...prev,
        id: prev.id || r.id,
        band_id: prev.band_id || r.band_id,
        band_name: prev.band_name || prev.band || prev.artist || r.band_name || r.band || r.artist || null,
        band: prev.band || prev.band_name || prev.artist || r.band || r.band_name || r.artist || null,
        artist: prev.artist || prev.band_name || prev.band || r.artist || r.band_name || r.band || null,
        catalog_id: prev.catalog_id || prev.catalogId || r.catalog_id || r.catalogId || null,
        cover_url: bestCover,
        cover_image: bestCover,
        coverUrl: bestCover,
        coverImage: bestCover,
        tracks: prevTracks.length >= curTracks.length ? prevTracks : curTracks,
        formats: prev.formats && Object.keys(prev.formats).length > 0 ? prev.formats : (r.formats || {}),
      };
      if (idKey) keyMap.set(idKey, matchedIdx);
      if (titleKey) keyMap.set(titleKey, matchedIdx);
    } else {
      const idx = winners.length;
      winners.push(r);
      if (idKey) keyMap.set(idKey, idx);
      if (titleKey) keyMap.set(titleKey, idx);
    }
  }
  return winners;
}

async function loadCachedReleases(): Promise<any[]> {
  if (fs.existsSync(primaryReleasesFile)) {
    try {
      const content = await fs.promises.readFile(primaryReleasesFile, 'utf8');
      if (content && content.trim()) {
        const parsed = JSON.parse(content);
        if (Array.isArray(parsed) && parsed.length > 0) {
          return parsed;
        }
      }
    } catch (e) {
      console.warn('[SERVER RELEASES] Primary cache read warning:', e);
    }
  }
  return [];
}

async function saveCachedReleases(releasesList: any[]): Promise<void> {
  try {
    const existing = await loadCachedReleases();
    const stampedIncoming = (releasesList || [])
      .filter((r: any) => r && r.title)
      .map((r: any) => ({
        ...r,
        id: r.id || `rel_${Date.now()}_${Math.random().toString(36).substring(2, 8)}`,
        updated_at: new Date().toISOString(),
      }));

    const finalArray = deduplicateServerReleases([...stampedIncoming, ...existing]);
    await atomicWriteJsonFile(primaryReleasesFile, finalArray);
  } catch (e) {
    console.error('[SERVER RELEASES] Cache write error:', e);
    throw e;
  }
}

async function handleGetReleases(req: express.Request, res: express.Response) {
  try {
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
    res.setHeader('Pragma', 'no-cache');
    res.setHeader('Expires', '0');

    const paramVal = req.params.idOrName || '';
    const bandId = ((req.query.band_id as string) || paramVal || '').trim();
    const bandName = ((req.query.band_name as string) || paramVal || '')
      .trim()
      .toLowerCase();

    const cached = await loadCachedReleases();
    let dbReleases: any[] = [];
    const supabase = getSupabaseService();
    if (supabase) {
      try {
        let q = supabase
          .from('releases')
          .select('id, band_id, title, release_type, release_year, cover_url, spotify_url, apple_music_url, youtube_url, bandcamp_embed_url, tracks, created_at')
          .order('created_at', { ascending: false })
          .limit(100);
        if (bandId && !bandId.includes(' ')) q = q.eq('band_id', bandId);
        const { data, error } = await q;
        if (!error && Array.isArray(data)) {
          dbReleases = data;
        }
      } catch (_) {}
    }

    let results = deduplicateServerReleases([...cached, ...dbReleases]);
    if (bandId || bandName) {
      results = results.filter((r: any) => {
        const matchId =
          bandId &&
          r.band_id &&
          String(r.band_id).toLowerCase() === bandId.toLowerCase();
        const matchName =
          bandName &&
          r.band_name &&
          String(r.band_name).trim().toLowerCase() === bandName;
        const matchTitleFallback =
          bandName && r.artist && String(r.artist).trim().toLowerCase() === bandName;
        return matchId || matchName || matchTitleFallback;
      });
    }

    results.sort(
      (a: any, b: any) =>
        (Number(b.release_year || b.year) || 0) -
        (Number(a.release_year || a.year) || 0)
    );
    res.json({ success: true, count: results.length, releases: results });
  } catch (err: any) {
    console.error('[SERVER RELEASES GET ERROR]:', err);
    res.status(500).json({ error: err.message || 'Failed to load releases' });
  }
}

bandsRouter.get('/api/releases', handleGetReleases);
bandsRouter.get('/api/releases/band/:idOrName', handleGetReleases);

bandsRouter.post(
  '/api/releases',
  requireAuth,
  apiMutationLimiter,
  express.json({ limit: '50mb' }),
  async (req: express.Request, res: express.Response) => {
    try {
      const payload = req.body?.releases || req.body?.release || req.body;
      const listToSave = Array.isArray(payload) ? payload : [payload];
      const validList = listToSave.filter((r: any) => r && r.title);

      if (validList.length === 0) {
        return res.status(400).json({ error: 'Valid release with title is required' });
      }

      const user = req.authUser!;
      const supabase = getSupabaseService();
      const ownedIds = await getUserOwnedEntityIds(supabase, user);
      const cachedReleases = await loadCachedReleases();

      for (const rel of validList) {
        if (!user.isAdmin) {
          if (!rel.band_id) {
            return res.status(403).json({
              error: 'Forbidden: A verified band_id is required to create or modify releases.',
            });
          }
          const ownsBand = await assertBandOrEntityOwner(supabase, user, String(rel.band_id));
          if (!ownsBand) {
            return res.status(403).json({
              error: 'Forbidden: You cannot modify releases for an entity you do not own.',
            });
          }
          if (rel.id) {
            const existingCached = cachedReleases.find((c: any) => String(c.id) === String(rel.id));
            if (
              existingCached &&
              !hasAnyOwnershipMatch(user, ownedIds, [existingCached.created_by, existingCached.band_id])
            ) {
              return res.status(403).json({
                error: 'Forbidden: Cannot overwrite another artist release.',
              });
            }
            if (
              supabase &&
              /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(String(rel.id))
            ) {
              const { data: existingDb } = await supabase
                .from('releases')
                .select('id, band_id')
                .eq('id', rel.id)
                .maybeSingle();
              if (existingDb && !hasAnyOwnershipMatch(user, ownedIds, [existingDb.band_id])) {
                return res.status(403).json({
                  error: 'Forbidden: Cannot overwrite another artist release.',
                });
              }
            }
          }
        }
        rel.created_by = user.id;
      }

      const normalizedList: any[] = [];
      for (const r of validList) {
        let coverUrl = r.cover_url || r.coverUrl || '';

        if (typeof coverUrl === 'string' && coverUrl.trim().toLowerCase().startsWith('data:')) {
          const decoded = decodeValidatedBase64Image(coverUrl);
          if (decoded.ok === false) {
            return res.status(400).json({ error: (decoded as { ok: false; error: string }).error });
          }
          const validImg = decoded as { ok: true; buffer: Buffer; ext: string; mimeType: string };
          const fileName = `cover_${Date.now()}_${Math.random().toString(36).substring(2, 8)}.${validImg.ext}`;
          const filePath = path.join(uploadsDir, fileName);
          await fs.promises.writeFile(filePath, validImg.buffer);
          coverUrl = `/uploads/${fileName}`;
        }

        normalizedList.push({
          ...r,
          id:
            r.id ||
            `rel_${Date.now()}_${Math.random().toString(36).substring(2, 8)}`,
          band_id: r.band_id || null,
          band_name: r.band_name || r.artist || null,
          title: String(r.title).trim(),
          release_type: r.release_type || r.type || 'Album',
          release_year:
            Number(r.release_year || r.year) || new Date().getFullYear(),
          cover_url: coverUrl,
          bandcamp_embed_url: r.bandcamp_embed_url || r.bandcamp_url || '',
          spotify_url: r.spotify_url || '',
          apple_music_url: r.apple_music_url || '',
          youtube_url: r.youtube_url || '',
          tracks: Array.isArray(r.tracks) ? r.tracks : [],
          label: r.label || 'Independent',
          created_by: user.id,
          created_at: r.created_at || new Date().toISOString(),
        });
      }

      await saveCachedReleases(normalizedList);

      if (supabase) {
        for (const rel of normalizedList) {
          try {
            const dbPayload: Record<string, any> = {
              band_id: rel.band_id,
              title: rel.title,
              release_type: rel.release_type,
              release_year: rel.release_year,
              cover_url: rel.cover_url,
              spotify_url: rel.spotify_url,
              apple_music_url: rel.apple_music_url,
              youtube_url: rel.youtube_url,
              bandcamp_embed_url: rel.bandcamp_embed_url,
              tracks: rel.tracks,
            };
            if (
              rel.id &&
              /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
                rel.id
              )
            ) {
              dbPayload.id = rel.id;
            }
            await supabase.from('releases').upsert([dbPayload]);
          } catch (_) {}
        }
      }

      const firstBandId = normalizedList[0]?.band_id;
      const firstBandName = (normalizedList[0]?.band_name || '').toLowerCase();
      const allCached = await loadCachedReleases();
      const bandReleases = allCached.filter((r: any) => {
        if (firstBandId && r.band_id === firstBandId) return true;
        if (
          firstBandName &&
          (r.band_name || '').toLowerCase() === firstBandName
        )
          return true;
        return false;
      });

      res.json({
        success: true,
        count: normalizedList.length,
        releases: bandReleases.length > 0 ? bandReleases : normalizedList,
      });
    } catch (err: any) {
      console.error('[SERVER RELEASES POST ERROR]:', err);
      res.status(500).json({ error: err.message || 'Failed to save releases' });
    }
  }
);

async function deleteReleaseRecord(
  authUser: Express.Request['authUser'],
  releaseId?: string,
  title?: string,
  bandId?: string,
  bandName?: string
) {
  const existing = await loadCachedReleases();
  const normTitle = (title || '').trim().toLowerCase();
  const normBandId = (bandId || '').trim().toLowerCase();
  const normBandName = (bandName || '').trim().toLowerCase();

  const supabase = getSupabaseService();
  const ownedIds = await getUserOwnedEntityIds(supabase, authUser!);

  const matchingTargets = existing.filter((r: any) => {
    if (!r) return false;
    if (
      releaseId &&
      releaseId !== 'undefined' &&
      String(r.id) === String(releaseId)
    )
      return true;
    if (normTitle && (r.title || '').trim().toLowerCase() === normTitle) {
      if (normBandId && (r.band_id || '').trim().toLowerCase() === normBandId)
        return true;
      if (
        normBandName &&
        (r.band_name || '').trim().toLowerCase() === normBandName
      )
        return true;
      if (!normBandId && !normBandName) return true;
    }
    return false;
  });

  for (const target of matchingTargets) {
    const isAuthorized = hasAnyOwnershipMatch(authUser!, ownedIds, [
      target.created_by,
      target.band_id,
    ]);
    if (!isAuthorized) {
      const err: any = new Error(
        'Forbidden: You are not authorized to delete this release.'
      );
      err.status = 403;
      throw err;
    }
  }

  if (supabase && releaseId && releaseId !== 'undefined' && !authUser!.isAdmin) {
    const { data: dbRelease } = await supabase
      .from('releases')
      .select('id, band_id')
      .eq('id', releaseId)
      .maybeSingle();
    if (dbRelease && !hasAnyOwnershipMatch(authUser!, ownedIds, [dbRelease.band_id])) {
      const err: any = new Error(
        'Forbidden: You are not authorized to delete this release.'
      );
      err.status = 403;
      throw err;
    }
  }

  const filtered = existing.filter((r: any) => {
    if (!r) return false;
    if (
      releaseId &&
      releaseId !== 'undefined' &&
      String(r.id) === String(releaseId)
    )
      return false;
    if (normTitle && (r.title || '').trim().toLowerCase() === normTitle) {
      if (normBandId && (r.band_id || '').trim().toLowerCase() === normBandId)
        return false;
      if (
        normBandName &&
        (r.band_name || '').trim().toLowerCase() === normBandName
      )
        return false;
      if (!normBandId && !normBandName) return false;
    }
    return true;
  });

  await atomicWriteJsonFile(primaryReleasesFile, filtered);

  if (supabase && releaseId && releaseId !== 'undefined') {
    try {
      await supabase.from('releases').delete().eq('id', releaseId);
    } catch (_) {}
  }
  return filtered.length;
}

bandsRouter.delete(
  '/api/releases/:id',
  requireAuth,
  apiMutationLimiter,
  async (req: express.Request, res: express.Response) => {
    try {
      const releaseId = req.params.id;
      const title = (req.query.title as string) || '';
      const bandId = (req.query.band_id as string) || '';
      const bandName = (req.query.band_name as string) || '';
      const remaining = await deleteReleaseRecord(
        req.authUser,
        releaseId,
        title,
        bandId,
        bandName
      );
      res.json({ success: true, releaseId, remaining });
    } catch (err: any) {
      res
        .status(err.status || 500)
        .json({ error: err.message || 'Failed to delete release' });
    }
  }
);

bandsRouter.post(
  '/api/releases/delete',
  requireAuth,
  apiMutationLimiter,
  express.json(),
  async (req: express.Request, res: express.Response) => {
    try {
      const { id, title, band_id, band_name } = req.body || {};
      const remaining = await deleteReleaseRecord(
        req.authUser,
        id,
        title,
        band_id,
        band_name
      );
      res.json({ success: true, remaining });
    } catch (err: any) {
      res
        .status(err.status || 500)
        .json({ error: err.message || 'Failed to delete release' });
    }
  }
);

export interface KnownBandEntry {
  id: string;
  name: string;
  normalizedName: string;
  genre: string;
}

export function normalizeBandToken(raw?: string | null): string {
  return String(raw || '')
    .toLowerCase()
    .replace(/&/g, ' and ')
    .replace(/['’`]/g, '')
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Loads a bounded directory of known bands from public.bands (explicit columns only)
 * for cross-checking venue calendar performers during heavy-first genre tagging.
 */
export async function loadKnownBandDirectory(
  supabase: any,
  limit = 500
): Promise<KnownBandEntry[]> {
  if (!supabase) return [];
  try {
    const safeLimit = Math.min(Math.max(Number(limit) || 500, 1), 1000);
    const { data, error } = await supabase
      .from('bands')
      .select('id,name,genre')
      .limit(safeLimit);

    if (error || !Array.isArray(data)) {
      return [];
    }

    return data
      .filter((row: any) => row && row.name)
      .map((row: any) => ({
        id: String(row.id || ''),
        name: String(row.name).trim(),
        normalizedName: normalizeBandToken(row.name),
        genre: String(row.genre || '').trim(),
      }))
      .filter((entry: KnownBandEntry) => entry.normalizedName.length > 0);
  } catch {
    return [];
  }
}

// ============================================================
// SEEDED BAND PAGE CLAIM & VERIFICATION WORKFLOW
// ============================================================
bandsRouter.get('/api/bands/claims/summary', async (_req: express.Request, res: express.Response) => {
  try {
    const claims = await loadBandClaimsStore();
    const summary: Record<
      string,
      {
        band_id: string;
        verification_status: string;
        is_verified: boolean;
        has_pending_claim: boolean;
        claim_submitted_at: string | null;
        owner_id: string | null;
        pending_lineup_claims: any[];
      }
    > = {};

    for (const c of claims) {
      if (!c?.band_id) continue;
      if (!summary[c.band_id]) {
        summary[c.band_id] = {
          band_id: c.band_id,
          verification_status: 'unclaimed',
          is_verified: false,
          has_pending_claim: false,
          claim_submitted_at: null,
          owner_id: null,
          pending_lineup_claims: [],
        };
      }
      const isLineupClaim = c.claim_type === 'lineup_member';
      if (isLineupClaim) {
        if (c.verification_status === 'pending_verification') {
          summary[c.band_id].pending_lineup_claims.push(c);
        }
      } else {
        summary[c.band_id].verification_status = c.verification_status;
        summary[c.band_id].is_verified = c.verification_status === 'verified';
        summary[c.band_id].has_pending_claim = c.verification_status === 'pending_verification';
        summary[c.band_id].claim_submitted_at = c.claim_submitted_at || null;
        summary[c.band_id].owner_id = c.owner_id || null;
      }
    }

    return res.json({ success: true, summary });
  } catch (err: any) {
    return res.status(500).json({ error: err?.message || 'Failed to load band claim summary.' });
  }
});

bandsRouter.get(
  '/api/bands/claims/pending',
  requireAuth,
  async (req: express.Request, res: express.Response) => {
    try {
      const supabase = getSupabaseService();
      const isAdmin = await isServerBandClaimAdmin(supabase, req.authUser);
      if (!isAdmin) {
        return res.status(403).json({ error: 'Forbidden: Admin privileges required.' });
      }
      const claims = await loadBandClaimsStore();
      const pending = claims.filter((c) => c.verification_status === 'pending_verification');
      return res.json({ success: true, claims: pending });
    } catch (err: any) {
      return res.status(500).json({ error: err?.message || 'Failed to load pending claims.' });
    }
  }
);

bandsRouter.post(
  '/api/bands/:bandId/claim',
  requireAuth,
  apiMutationLimiter,
  express.json(),
  async (req: express.Request, res: express.Response) => {
    try {
      const supabase = getSupabaseService();
      const rawSlotIdx = req.body?.lineup_slot_index ?? req.body?.lineupSlotIndex;
      const parsedSlotIdx =
        rawSlotIdx !== undefined && rawSlotIdx !== null && rawSlotIdx !== '' && Number.isInteger(Number(rawSlotIdx))
          ? Number(rawSlotIdx)
          : null;
      const result = await submitBandClaimRequest({
        supabase,
        bandId: req.params.bandId,
        user: req.authUser!,
        bandName: req.body?.band_name || req.body?.bandName,
        claimType: req.body?.claim_type || req.body?.claimType,
        bandRole: req.body?.band_role || req.body?.bandRole || '',
        lineupSlotId: req.body?.lineup_slot_id ?? req.body?.lineupSlotId ?? null,
        lineupSlotIndex: parsedSlotIdx,
        lineupSlotName: req.body?.lineup_slot_name ?? req.body?.lineupSlotName ?? null,
        stageName: req.body?.stage_name ?? req.body?.stageName ?? null,
        keepExistingLineupName:
          req.body?.keep_existing_lineup_name ?? req.body?.keepExistingLineupName ?? true,
        contactEmail: req.body?.contact_email || req.body?.contactEmail || '',
        bandcampUrl: req.body?.bandcamp_url || req.body?.bandcampUrl || '',
        instagramUrl: req.body?.instagram_url || req.body?.instagramUrl || '',
        facebookUrl: req.body?.facebook_url || req.body?.facebookUrl || '',
        metalArchivesUrl: req.body?.metal_archives_url || req.body?.metalArchivesUrl || '',
        websiteUrl: req.body?.website_url || req.body?.websiteUrl || '',
        proofNotes: req.body?.proof_notes || req.body?.proofNotes || '',
        claimToken: req.body?.claim_token || req.body?.claimToken,
      });
      if (result.statusCode >= 200 && result.statusCode < 300) {
        const claimData = (result.body as any)?.claim || {};
        const claimantEmail = String(
          claimData.contact_email || req.body?.contact_email || req.body?.contactEmail || req.authUser?.email || ''
        ).trim();
        const bandLabel = String(
          claimData.band_name || req.body?.band_name || req.body?.bandName || req.params.bandId
        ).trim();
        if (claimantEmail) {
          void sendBandClaimEmail({
            event: 'submitted',
            to: claimantEmail,
            bandName: bandLabel,
            claimId: claimData.id,
          }).catch(() => {});
        }
        const adminRecipients = String(process.env.ADMIN_EMAILS || 'goregrindsickness@gmail.com')
          .split(',')
          .map((e) => e.trim())
          .filter(Boolean);
        for (const adminEmail of adminRecipients) {
          void sendBandClaimEmail({
            event: 'admin_alert',
            to: adminEmail,
            bandName: bandLabel,
            claimId: claimData.id,
            claimantEmail: claimantEmail || undefined,
          }).catch(() => {});
        }
      }
      return res.status(result.statusCode).json(result.body);
    } catch (err: any) {
      console.error('[BAND CLAIM SUBMIT ERROR]:', err);
      return res.status(500).json({ error: err?.message || 'Failed to submit band claim.' });
    }
  }
);

bandsRouter.post(
  '/api/bands/:bandId/claim/approve',
  requireAuth,
  apiMutationLimiter,
  express.json(),
  async (req: express.Request, res: express.Response) => {
    try {
      const supabase = getSupabaseService();
      const rawSlotIdx = req.body?.lineup_slot_index ?? req.body?.lineupSlotIndex;
      const parsedSlotIdx =
        rawSlotIdx !== undefined && rawSlotIdx !== null && rawSlotIdx !== '' && Number.isInteger(Number(rawSlotIdx))
          ? Number(rawSlotIdx)
          : undefined;
      const result = await approveBandClaimRequest({
        supabase,
        bandId: req.params.bandId,
        adminUser: req.authUser!,
        claimId: req.body?.claim_id || req.body?.claimId,
        verificationCode: req.body?.verification_code || req.body?.verificationCode,
        keepExistingLineupName:
          typeof req.body?.keep_existing_lineup_name === 'boolean'
            ? req.body.keep_existing_lineup_name
            : typeof req.body?.keepExistingLineupName === 'boolean'
              ? req.body.keepExistingLineupName
              : undefined,
        lineupSlotId: req.body?.lineup_slot_id ?? req.body?.lineupSlotId,
        lineupSlotIndex: parsedSlotIdx,
        lineupSlotName: req.body?.lineup_slot_name ?? req.body?.lineupSlotName,
        stageName: req.body?.stage_name ?? req.body?.stageName,
      });
      if (result.statusCode >= 200 && result.statusCode < 300) {
        const claimData = (result.body as any)?.claim || {};
        const claimantEmail = String(claimData.contact_email || claimData.requester_email || '').trim();
        const bandLabel = String(claimData.band_name || req.params.bandId).trim();
        if (claimantEmail) {
          void sendBandClaimEmail({
            event: 'approved',
            to: claimantEmail,
            bandName: bandLabel,
            claimId: claimData.id,
          }).catch(() => {});
        }
      }
      return res.status(result.statusCode).json(result.body);
    } catch (err: any) {
      console.error('[BAND CLAIM APPROVE ERROR]:', err);
      return res.status(500).json({ error: err?.message || 'Failed to approve band claim.' });
    }
  }
);

bandsRouter.post(
  '/api/bands/:bandId/claim/reject',
  requireAuth,
  apiMutationLimiter,
  express.json(),
  async (req: express.Request, res: express.Response) => {
    try {
      const supabase = getSupabaseService();
      const result = await rejectBandClaimRequest({
        supabase,
        bandId: req.params.bandId,
        adminUser: req.authUser!,
        claimId: req.body?.claim_id || req.body?.claimId,
        reason: req.body?.reason,
      });
      if (result.statusCode >= 200 && result.statusCode < 300) {
        const claimData = (result.body as any)?.claim || {};
        const claimantEmail = String(claimData.contact_email || claimData.requester_email || '').trim();
        const bandLabel = String(claimData.band_name || req.params.bandId).trim();
        if (claimantEmail) {
          void sendBandClaimEmail({
            event: 'rejected',
            to: claimantEmail,
            bandName: bandLabel,
            claimId: claimData.id,
            reason: typeof req.body?.reason === 'string' ? req.body.reason : undefined,
          }).catch(() => {});
        }
      }
      return res.status(result.statusCode).json(result.body);
    } catch (err: any) {
      console.error('[BAND CLAIM REJECT ERROR]:', err);
      return res.status(500).json({ error: err?.message || 'Failed to reject band claim.' });
    }
  }
);


