import express from 'express';
import path from 'path';
import fs from 'fs';
import crypto from 'crypto';
import {
  getSupabaseService,
  getUserOwnedEntityIds,
  hasAnyOwnershipMatch,
} from '../lib/supabaseAdmin';
import {
  uploadsDir,
  dataDir,
  MAX_IMAGE_UPLOAD_BYTES,
  MAX_MEDIA_UPLOAD_BYTES,
  validateUploadMagicBytes,
} from '../lib/clients';
import {
  dispatchPushToUsers,
} from '../lib/pushDispatcher';
import {
  requireAuth,
} from '../middleware/auth';
import {
  uploadLimiter,
  apiMutationLimiter,
} from '../middleware/security';

export const socialRouter = express.Router();

// ============================================================
// AVATAR INTERACTIONS (LIKES & COMMENTS)
// ============================================================
const avatarInteractionsFile = path.join(dataDir, 'avatar_interactions.json');

async function loadAvatarInteractions(): Promise<
  Record<
    string,
    {
      reactions: Record<string, number>;
      userReactions: Record<string, Record<string, boolean>>;
      comments: any[];
    }
  >
> {
  try {
    if (fs.existsSync(avatarInteractionsFile)) {
      const content = await fs.promises.readFile(avatarInteractionsFile, 'utf8');
      return JSON.parse(content);
    }
  } catch (e) {
    console.warn('[AVATAR INTERACTIONS] Failed to load file:', e);
  }
  return {};
}

async function saveAvatarInteractions(data: any) {
  try {
    await fs.promises.writeFile(
      avatarInteractionsFile,
      JSON.stringify(data, null, 2),
      'utf8'
    );
  } catch (e) {
    console.warn('[AVATAR INTERACTIONS] Failed to save file:', e);
  }
}

socialRouter.get(
  '/api/avatar-interactions/:profileId',
  async (req: express.Request, res: express.Response) => {
    try {
      const { profileId } = req.params;
      const all = await loadAvatarInteractions();
      const entry = all[profileId] || {
        reactions: { horns: 0, fire: 0, skull: 0, heart: 0 },
        userReactions: {},
        comments: [],
      };
      res.json(entry);
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  }
);

socialRouter.post(
  '/api/avatar-interactions/:profileId/react',
  requireAuth,
  apiMutationLimiter,
  express.json(),
  async (req: express.Request, res: express.Response) => {
    try {
      const { profileId } = req.params;
      const emojiToKey: Record<string, string> = {
        '🔥': 'fire',
        '🤘': 'horns',
        '❤️': 'heart',
        '💀': 'skull',
        '👏': 'clap',
        '😮': 'wow',
        '🌟': 'star',
        '⚡': 'bolt',
      };
      const rawType = req.body?.reactionType || (req.body?.emoji ? emojiToKey[String(req.body.emoji)] : '');
      const reactionType = rawType ? String(rawType) : '';
      const userId = req.authUser!.id;
      if (!reactionType) {
        return res.status(400).json({ error: 'Missing reactionType' });
      }
      const allowedReactions = new Set([
        'horns',
        'fire',
        'skull',
        'heart',
        'likes',
        'clap',
        'wow',
        'star',
        'bolt',
      ]);
      if (!allowedReactions.has(reactionType)) {
        return res.status(400).json({ error: 'Invalid reactionType' });
      }
      const all = await loadAvatarInteractions();
      if (!all[profileId]) {
        all[profileId] = {
          reactions: { horns: 0, fire: 0, skull: 0, heart: 0 },
          userReactions: {},
          comments: [],
        };
      }
      const entry = all[profileId];
      if (!entry.reactions || typeof entry.reactions !== 'object' || Array.isArray(entry.reactions)) {
        entry.reactions = { horns: 0, fire: 0, skull: 0, heart: 0 };
      }
      if (!entry.userReactions || typeof entry.userReactions !== 'object') {
        entry.userReactions = {};
      }
      if (!Array.isArray(entry.comments)) {
        entry.comments = [];
      }
      if (!entry.userReactions[userId]) entry.userReactions[userId] = {};

      const wasActive = Boolean(entry.userReactions[userId][reactionType]);
      entry.userReactions[userId][reactionType] = !wasActive;
      const currentCount = Number(entry.reactions[reactionType]) || 0;
      entry.reactions[reactionType] = wasActive
        ? Math.max(0, currentCount - 1)
        : currentCount + 1;

      await saveAvatarInteractions(all);
      res.json(entry);
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  }
);

socialRouter.post(
  '/api/avatar-interactions/:profileId/comment',
  requireAuth,
  apiMutationLimiter,
  express.json(),
  async (req: express.Request, res: express.Response) => {
    try {
      const { profileId } = req.params;
      const comment = req.body?.comment && typeof req.body.comment === 'object'
        ? req.body.comment
        : {
            text: req.body?.text,
            authorName: req.body?.authorName || req.body?.username,
            authorAvatar: req.body?.authorAvatar || req.body?.avatarUrl,
            authorRole: req.body?.authorRole,
          };
      if (!comment || !comment.text || typeof comment.text !== 'string' || !comment.text.trim()) {
        return res.status(400).json({ error: 'Missing comment text' });
      }
      const all = await loadAvatarInteractions();
      if (!all[profileId]) {
        all[profileId] = {
          reactions: { horns: 0, fire: 0, skull: 0, heart: 0 },
          userReactions: {},
          comments: [],
        };
      }
      if (!Array.isArray(all[profileId].comments)) {
        all[profileId].comments = [];
      }
      const newComment = {
        id: comment.id || `avc_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        userId: req.authUser!.id,
        authorName: String(
          comment.authorName || req.authUser!.userMetadata?.name || 'Scene Member'
        ).slice(0, 80),
        authorAvatar: comment.authorAvatar || '',
        authorRole: String(comment.authorRole || 'Fan').slice(0, 50),
        text: comment.text.trim().slice(0, 1000),
        createdAt: new Date().toISOString(),
      };
      all[profileId].comments.push(newComment);
      await saveAvatarInteractions(all);
      res.json(all[profileId]);
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  }
);

// ============================================================
// MEDIA UPLOAD (SUPABASE CLOUD + LOCAL PERSISTENT FALLBACK)
// ============================================================
const ALLOWED_UPLOAD_EXTENSIONS = new Set([
  'jpg',
  'jpeg',
  'png',
  'webp',
  'gif',
  'avif',
  'mp4',
  'webm',
  'mov',
  'm4v',
  'mp3',
  'wav',
  'ogg',
  'm4a',
  'aac',
  'flac',
  'pdf',
]);

const ALLOWED_UPLOAD_MIME_TO_EXT: Record<string, string> = {
  'image/jpeg': 'jpg',
  'image/jpg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
  'image/gif': 'gif',
  'image/avif': 'avif',
  'video/mp4': 'mp4',
  'video/webm': 'webm',
  'video/quicktime': 'mov',
  'video/x-m4v': 'm4v',
  'audio/mpeg': 'mp3',
  'audio/mp3': 'mp3',
  'audio/wav': 'wav',
  'audio/x-wav': 'wav',
  'audio/ogg': 'ogg',
  'audio/mp4': 'm4a',
  'audio/x-m4a': 'm4a',
  'audio/aac': 'aac',
  'audio/flac': 'flac',
  'application/pdf': 'pdf',
};

const EXT_TO_CANONICAL_MIME: Record<string, string> = {
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  png: 'image/png',
  webp: 'image/webp',
  gif: 'image/gif',
  avif: 'image/avif',
  mp4: 'video/mp4',
  webm: 'video/webm',
  mov: 'video/quicktime',
  m4v: 'video/x-m4v',
  mp3: 'audio/mpeg',
  wav: 'audio/wav',
  ogg: 'audio/ogg',
  m4a: 'audio/mp4',
  aac: 'audio/aac',
  flac: 'audio/flac',
  pdf: 'application/pdf',
};

const IMAGE_UPLOAD_EXTENSIONS = new Set(['jpg', 'jpeg', 'png', 'webp', 'gif', 'avif']);

socialRouter.post(
  '/api/upload',
  requireAuth,
  uploadLimiter,
  express.json({ limit: '70mb' }),
  async (req: express.Request, res: express.Response) => {
    try {
      const { fileData, fileName, mimeType } = req.body || {};
      if (!fileData || typeof fileData !== 'string') {
        return res.status(400).json({ error: 'Missing fileData payload' });
      }

      const matches = fileData.match(/^data:([^;]+);base64,([\s\S]+)$/);
      let buffer: Buffer;
      let rawMime = typeof mimeType === 'string' ? mimeType.split(';')[0].trim().toLowerCase() : '';

      if (matches && matches.length === 3) {
        rawMime = matches[1].split(';')[0].trim().toLowerCase();
        const cleanBase64 = matches[2].replace(/\s+/g, '');
        buffer = Buffer.from(cleanBase64, 'base64');
      } else {
        const cleanBase64 = fileData.replace(/\s+/g, '');
        buffer = Buffer.from(cleanBase64, 'base64');
      }

      if (
        rawMime &&
        (rawMime.includes('svg') || rawMime.includes('html') || rawMime.includes('javascript') || rawMime.includes('xml'))
      ) {
        return res.status(400).json({
          error: 'Unsupported or unsafe MIME type. SVG, HTML, XML, and script uploads are forbidden.',
        });
      }

      let ext = rawMime ? ALLOWED_UPLOAD_MIME_TO_EXT[rawMime] || '' : '';
      if (!ext && fileName && typeof fileName === 'string' && fileName.includes('.')) {
        const candidateExt =
          fileName
            .split('.')
            .pop()
            ?.toLowerCase()
            .replace(/[^a-z0-9]/g, '') || '';
        if (EXT_TO_CANONICAL_MIME[candidateExt]) {
          ext = candidateExt === 'jpeg' ? 'jpg' : candidateExt;
        }
      }

      if (!ext || !ALLOWED_UPLOAD_EXTENSIONS.has(ext)) {
        return res.status(400).json({
          error: 'Unsupported file type. Only JPEG, PNG, WebP, GIF, AVIF, MP4, WebM, MOV, audio, and PDF files are permitted.',
        });
      }

      if (rawMime && ALLOWED_UPLOAD_MIME_TO_EXT[rawMime] && ALLOWED_UPLOAD_MIME_TO_EXT[rawMime] !== ext) {
        return res.status(400).json({
          error: 'File extension does not match declared MIME type.',
        });
      }

      const resolvedMime = EXT_TO_CANONICAL_MIME[ext] || 'application/octet-stream';
      const maxBytes = IMAGE_UPLOAD_EXTENSIONS.has(ext)
        ? MAX_IMAGE_UPLOAD_BYTES
        : MAX_MEDIA_UPLOAD_BYTES;

      if (!buffer || buffer.length === 0) {
        return res.status(400).json({ error: 'Uploaded file payload is empty.' });
      }
      if (buffer.length > maxBytes) {
        return res.status(413).json({
          error: `Uploaded file exceeds maximum allowed size (${Math.round(maxBytes / (1024 * 1024))}MB).`,
        });
      }

      if (!validateUploadMagicBytes(buffer, ext)) {
        return res.status(400).json({
          error: `Uploaded file contents do not match the declared .${ext} format.`,
        });
      }

      const uniqueName = `${Date.now()}_${Math.random().toString(36).substring(2, 9)}.${ext}`;

      const supabase = getSupabaseService();
      if (supabase) {
        try {
          const isVideo =
            resolvedMime.startsWith('video/') ||
            ['mp4', 'webm', 'mov', 'm4v'].includes(ext);
          const bucketName = isVideo ? 'clips' : 'nexus_media';
          const storagePath = `uploads/${uniqueName}`;

          const { data: buckets } = await supabase.storage.listBuckets();
          if (buckets && !buckets.some((b: any) => b.name === bucketName)) {
            await supabase.storage.createBucket(bucketName, { public: true });
          }

          const { error: uploadError } = await supabase.storage
            .from(bucketName)
            .upload(storagePath, buffer, {
              contentType: resolvedMime,
              cacheControl: '31536000',
              upsert: true,
            });

          if (!uploadError) {
            const { data: pubData } = supabase.storage
              .from(bucketName)
              .getPublicUrl(storagePath);
            if (pubData?.publicUrl) {
              const filePath = path.join(uploadsDir, uniqueName);
              await fs.promises.writeFile(filePath, buffer).catch(() => {});
              return res.json({
                url: pubData.publicUrl,
                localUrl: `/uploads/${uniqueName}`,
                size: buffer.length,
                mimeType: resolvedMime,
                cloudPersisted: true,
              });
            }
          } else {
            console.warn(
              '[UPLOAD CLOUD NOTICE] Falling back to local disk storage:',
              uploadError.message
            );
          }
        } catch (cloudErr: any) {
          console.warn('[UPLOAD CLOUD EXCEPTION] Falling back to local disk:', cloudErr.message);
        }
      }

      const filePath = path.join(uploadsDir, uniqueName);
      await fs.promises.writeFile(filePath, buffer);

      return res.json({
        url: `/uploads/${uniqueName}`,
        size: buffer.length,
        mimeType: resolvedMime,
        cloudPersisted: false,
      });
    } catch (err: any) {
      console.error('[UPLOAD ERROR]:', err);
      return res.status(500).json({ error: err.message || 'Upload failed' });
    }
  }
);

// ============================================================
// STORIES PERSISTENCE & CROSS-DEVICE SYNC APIS
// ============================================================
const storiesCacheFile = path.join(dataDir, 'stories_cache.json');

async function loadCachedStories(): Promise<any[]> {
  try {
    if (fs.existsSync(storiesCacheFile)) {
      const content = await fs.promises.readFile(storiesCacheFile, 'utf8');
      const parsed = JSON.parse(content);
      if (Array.isArray(parsed)) {
        const cutoff = Date.now() - 24 * 60 * 60 * 1000;
        return parsed.filter((s: any) => {
          const ts = new Date(s.created_at || 0).getTime();
          return isNaN(ts) || ts >= cutoff;
        });
      }
    }
  } catch (e) {
    console.warn('[SERVER STORIES] Local cache read warning:', e);
  }
  return [];
}

async function saveCachedStories(stories: any[]): Promise<void> {
  try {
    const cutoff = Date.now() - 24 * 60 * 60 * 1000;
    const valid = stories
      .filter((s: any) => {
        if (!s || !s.id) return false;
        const ts = new Date(s.created_at || 0).getTime();
        return isNaN(ts) || ts >= cutoff;
      })
      .slice(0, 100);
    await fs.promises.writeFile(
      storiesCacheFile,
      JSON.stringify(valid, null, 2),
      'utf8'
    );
  } catch (e) {
    console.warn('[SERVER STORIES] Local cache write warning:', e);
  }
}

socialRouter.get('/api/stories', async (_req: express.Request, res: express.Response) => {
  try {
    const cutoffIso = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
    let dbStories: any[] = [];

    const supabase = getSupabaseService();
    if (supabase) {
      const { data: storiesData, error: storiesErr } = await supabase
        .from('nexus_stories')
        .select('id, user_id, media_url, media_type, data, created_at, expires_at')
        .gte('created_at', cutoffIso)
        .order('created_at', { ascending: false })
        .limit(100);

      if (!storiesErr && storiesData && storiesData.length > 0) {
        dbStories = storiesData.map((row: any) => ({
          ...(typeof row.data === 'object' && row.data !== null ? row.data : {}),
          id: row.id,
          user_id: row.user_id,
          media_url: row.media_url || row.data?.media_url,
          media_type: row.media_type || row.data?.media_type || 'image',
          created_at: row.created_at,
        }));
      }

      const { data: storyPostRefs, error: storyRefsErr } = await supabase
        .from('nexus_posts')
        .select('id, profile_id, user_id, created_at')
        .like('id', 'story_%')
        .gte('created_at', cutoffIso)
        .order('created_at', { ascending: false })
        .limit(100);

      const storyPostIds = (!storyRefsErr && Array.isArray(storyPostRefs))
        ? storyPostRefs
            .filter((row: any) => String(row?.id || '').startsWith('story_'))
            .map((row: any) => row.id)
        : [];

      if (storyPostIds.length > 0) {
        const { data: postsData, error: postsErr } = await supabase
          .from('nexus_posts')
          .select('id, user_id, profile_id, media_url, data, created_at')
          .in('id', storyPostIds);

        if (!postsErr && postsData && postsData.length > 0) {
          const storyPosts = postsData.map((row: any) => ({
            ...(typeof row.data === 'object' && row.data !== null ? row.data : {}),
            id: row.id,
            user_id: row.user_id || row.profile_id || row.data?.user_id,
            media_url: row.data?.media_url || row.media_url,
            media_type: row.data?.media_type || 'image',
            created_at: row.created_at || row.data?.created_at,
          }));
          dbStories = [...dbStories, ...storyPosts];
        }
      }
    }

    const localStories = await loadCachedStories();
    const mergedMap = new Map<string, any>();

    for (const s of [...dbStories, ...localStories]) {
      if (s && s.id && s.media_url && !String(s.media_url).startsWith('blob:')) {
        if (!mergedMap.has(s.id)) {
          mergedMap.set(s.id, s);
        }
      }
    }

    const merged = Array.from(mergedMap.values()).sort(
      (a: any, b: any) =>
        new Date(b.created_at || 0).getTime() - new Date(a.created_at || 0).getTime()
    );

    if (merged.length > 0) {
      await saveCachedStories(merged);
    }

    return res.json({ stories: merged });
  } catch (err: any) {
    console.error('[SERVER STORIES GET ERROR]:', err);
    const fallback = await loadCachedStories();
    return res.json({ stories: fallback });
  }
});

socialRouter.post(
  '/api/stories',
  requireAuth,
  apiMutationLimiter,
  async (req: express.Request, res: express.Response) => {
    try {
      const rawStory = req.body;
      if (!rawStory || !rawStory.id || !rawStory.media_url) {
        return res
          .status(400)
          .json({ error: 'Invalid story payload (missing id or media_url)' });
      }

      const authUser = req.authUser!;
      const sb = getSupabaseService();
      const ownedIds = await getUserOwnedEntityIds(sb, authUser);

      const requestedOwner = rawStory.user_id || authUser.id;
      const verifiedOwner = hasAnyOwnershipMatch(authUser, ownedIds, [requestedOwner])
        ? requestedOwner
        : authUser.id;

      const story = {
        ...rawStory,
        user_id: verifiedOwner,
        auth_user_id: authUser.id,
        created_at: rawStory.created_at || new Date().toISOString(),
        expires_at:
          rawStory.expires_at ||
          new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString(),
      };

      const existing = await loadCachedStories();
      const existingTarget = existing.find((s: any) => s.id === story.id);
      if (existingTarget) {
        const canModify =
          existingTarget.auth_user_id === authUser.id ||
          hasAnyOwnershipMatch(authUser, ownedIds, [existingTarget.user_id]);
        if (!canModify) {
          return res
            .status(403)
            .json({ error: 'Forbidden: Cannot overwrite another user story.' });
        }
      }

      const filtered = existing.filter((s: any) => s.id !== story.id);
      await saveCachedStories([story, ...filtered]);

      let persistedToSupabase = false;
      if (sb) {
        const { error: sErr } = await sb.from('nexus_stories').upsert(
          {
            id: story.id,
            user_id: story.user_id,
            media_url: story.media_url,
            media_type: story.media_type || 'image',
            created_at: story.created_at,
            expires_at: story.expires_at,
            data: story,
          },
          { onConflict: 'id' }
        );

        if (!sErr) {
          persistedToSupabase = true;
        } else {
          console.warn(
            '[SERVER STORIES] nexus_stories upsert notice, writing to nexus_posts backup:',
            sErr.message
          );
        }

        const { error: pErr } = await sb.from('nexus_posts').upsert(
          {
            id: story.id.startsWith('story_') ? story.id : `story_${story.id}`,
            user_id: story.user_id,
            created_at: story.created_at,
            data: { ...story, is_story: true },
          },
          { onConflict: 'id' }
        );

        if (!pErr) {
          persistedToSupabase = true;
        }
      }

      return res.json({ success: true, persistedToSupabase, story });
    } catch (err: any) {
      console.error('[SERVER STORIES POST ERROR]:', err);
      return res.status(500).json({ error: err.message || 'Failed to save story' });
    }
  }
);

socialRouter.post(
  '/api/stories/sync',
  requireAuth,
  apiMutationLimiter,
  async (req: express.Request, res: express.Response) => {
    try {
      const { storyId, story } = req.body || {};
      if (!storyId || !story || typeof story !== 'object') {
        return res.status(400).json({ error: 'Missing storyId or story data' });
      }

      const authUser = req.authUser!;
      const supabase = getSupabaseService();
      const ownedIds = await getUserOwnedEntityIds(supabase, authUser);

      const cleanId = String(storyId).replace(/^story_/, '');
      const prefixedId = String(storyId).startsWith('story_') ? String(storyId) : `story_${storyId}`;
      const existing = await loadCachedStories();
      const idx = existing.findIndex(
        (s: any) => s.id === storyId || s.id === cleanId || `story_${s.id}` === prefixedId
      );
      const cachedTarget = idx !== -1 ? existing[idx] : null;

      if (cachedTarget) {
        const canModify =
          cachedTarget.auth_user_id === authUser.id ||
          hasAnyOwnershipMatch(authUser, ownedIds, [cachedTarget.user_id]);
        if (!canModify) {
          return res.status(403).json({
            error: 'Forbidden: Cannot overwrite another user story.',
          });
        }
      } else if (supabase && !authUser.isAdmin) {
        const { data: storyRows } = await supabase
          .from('nexus_stories')
          .select('id, user_id')
          .in('id', [storyId, cleanId, prefixedId])
          .limit(5);
        const existingDbStory = Array.isArray(storyRows) ? storyRows[0] : null;
        if (existingDbStory && !hasAnyOwnershipMatch(authUser, ownedIds, [existingDbStory.user_id])) {
          return res.status(403).json({
            error: 'Forbidden: Cannot overwrite another user story.',
          });
        }
        const { data: postRows } = await supabase
          .from('nexus_posts')
          .select('id, user_id, profile_id')
          .in('id', [storyId, cleanId, prefixedId])
          .limit(5);
        const existingDbPost = Array.isArray(postRows) ? postRows[0] : null;
        if (
          existingDbPost &&
          !hasAnyOwnershipMatch(authUser, ownedIds, [existingDbPost.user_id, existingDbPost.profile_id])
        ) {
          return res.status(403).json({
            error: 'Forbidden: Cannot overwrite another user story.',
          });
        }
      }

      const requestedOwner = cachedTarget?.user_id || story.user_id || authUser.id;
      const verifiedOwner = hasAnyOwnershipMatch(authUser, ownedIds, [requestedOwner])
        ? requestedOwner
        : authUser.id;

      const mergedStory = {
        ...(cachedTarget || {}),
        ...story,
        id: storyId,
        user_id: verifiedOwner,
        auth_user_id: cachedTarget?.auth_user_id || authUser.id,
        created_at: cachedTarget?.created_at || story.created_at || new Date().toISOString(),
      };

      const nextList = [
        mergedStory,
        ...existing.filter((s: any) => s.id !== storyId && s.id !== cleanId),
      ];
      await saveCachedStories(nextList);

      if (supabase) {
        await supabase
          .from('nexus_stories')
          .upsert(
            {
              id: storyId,
              user_id: verifiedOwner,
              media_url: mergedStory.media_url,
              media_type: mergedStory.media_type || 'image',
              created_at: mergedStory.created_at,
              data: mergedStory,
            },
            { onConflict: 'id' }
          )
          .then(() => {}, () => {});

        await supabase
          .from('nexus_posts')
          .upsert(
            {
              id: prefixedId,
              user_id: verifiedOwner,
              created_at: mergedStory.created_at,
              data: { ...mergedStory, is_story: true },
            },
            { onConflict: 'id' }
          )
          .then(() => {}, () => {});
      }

      return res.json({ success: true, story: mergedStory });
    } catch (err: any) {
      return res.status(500).json({ error: err.message || 'Story sync failed' });
    }
  }
);

socialRouter.delete(
  '/api/stories/:id',
  requireAuth,
  apiMutationLimiter,
  async (req: express.Request, res: express.Response) => {
    try {
      const storyId = req.params.id;
      if (!storyId) {
        return res.status(400).json({ error: 'Missing story ID' });
      }

      const authUser = req.authUser!;
      const sb = getSupabaseService();
      const ownedIds = await getUserOwnedEntityIds(sb, authUser);

      const cleanId = storyId.replace(/^story_/, '');
      const prefixedId = storyId.startsWith('story_') ? storyId : `story_${storyId}`;
      const existing = await loadCachedStories();
      const target = existing.find(
        (s: any) =>
          s.id === storyId ||
          `story_${s.id}` === storyId ||
          s.id === cleanId
      );

      if (target) {
        const canDelete =
          target.auth_user_id === authUser.id ||
          hasAnyOwnershipMatch(authUser, ownedIds, [target.user_id]);
        if (!canDelete) {
          return res.status(403).json({
            error: 'Forbidden: Only the story creator or admin may delete this story.',
          });
        }
      } else if (sb && !authUser.isAdmin) {
        const { data: storyRows } = await sb
          .from('nexus_stories')
          .select('id, user_id')
          .in('id', [storyId, cleanId, prefixedId])
          .limit(5);
        const matchedStory = Array.isArray(storyRows) ? storyRows[0] : null;
        if (matchedStory && !hasAnyOwnershipMatch(authUser, ownedIds, [matchedStory.user_id])) {
          return res.status(403).json({
            error: 'Forbidden: Only the story creator or admin may delete this story.',
          });
        }
        const { data: postRows } = await sb
          .from('nexus_posts')
          .select('id, user_id, profile_id')
          .in('id', [storyId, cleanId, prefixedId])
          .limit(5);
        const matchedPost = Array.isArray(postRows) ? postRows[0] : null;
        if (
          matchedPost &&
          !hasAnyOwnershipMatch(authUser, ownedIds, [matchedPost.user_id, matchedPost.profile_id])
        ) {
          return res.status(403).json({
            error: 'Forbidden: Only the story creator or admin may delete this story.',
          });
        }
      }

      const filtered = existing.filter(
        (s: any) =>
          s.id !== storyId &&
          `story_${s.id}` !== storyId &&
          s.id !== storyId.replace(/^story_/, '')
      );
      await saveCachedStories(filtered);

      if (sb) {
        const cleanId = storyId.replace(/^story_/, '');
        const prefixedId = storyId.startsWith('story_') ? storyId : `story_${storyId}`;
        await sb.from('nexus_stories').delete().in('id', [storyId, cleanId, prefixedId]);
        await sb.from('nexus_posts').delete().in('id', [storyId, cleanId, prefixedId]);
      }

      return res.json({ success: true, deletedId: storyId });
    } catch (err: any) {
      console.error('[SERVER STORIES DELETE ERROR]:', err);
      return res.status(500).json({ error: err.message || 'Failed to delete story' });
    }
  }
);

// ============================================================
// CLIPS PERSISTENCE & CROSS-DEVICE SYNC APIS
// ============================================================
const clipsCacheFile = path.join(dataDir, 'clips_cache.json');

async function loadCachedClips(): Promise<any[]> {
  try {
    if (fs.existsSync(clipsCacheFile)) {
      const content = await fs.promises.readFile(clipsCacheFile, 'utf8');
      const parsed = JSON.parse(content);
      if (Array.isArray(parsed)) {
        return parsed.filter(
          (c: any) => c && c.id && c.video_url && !String(c.video_url).startsWith('blob:')
        );
      }
    }
  } catch (e) {
    console.warn('[SERVER CLIPS] Local cache read warning:', e);
  }
  return [];
}

async function saveCachedClips(clips: any[]): Promise<void> {
  try {
    const valid = clips
      .filter(
        (c: any) => c && c.id && c.video_url && !String(c.video_url).startsWith('blob:')
      )
      .slice(0, 150);
    await fs.promises.writeFile(clipsCacheFile, JSON.stringify(valid, null, 2), 'utf8');
  } catch (e) {
    console.warn('[SERVER CLIPS] Local cache write warning:', e);
  }
}

socialRouter.get('/api/clips', async (_req: express.Request, res: express.Response) => {
  try {
    let dbClips: any[] = [];
    const supabase = getSupabaseService();

    if (supabase) {
      const { data: clipsData, error: clipsErr } = await supabase
        .from('clips')
        .select('id, user_id, video_url, caption, song_title, band_name, created_at')
        .order('created_at', { ascending: false })
        .limit(100);

      if (!clipsErr && clipsData && clipsData.length > 0) {
        dbClips = clipsData.map((row: any) => ({
          id: row.id,
          user_id: row.user_id,
          video_url: row.video_url,
          caption: row.caption || '',
          song_title: row.song_title || 'Original Sound',
          band_name: row.band_name,
          created_at: row.created_at,
        }));
      }

      const { data: clipPostRefs, error: clipRefsErr } = await supabase
        .from('nexus_posts')
        .select('id, profile_id, user_id, created_at')
        .like('id', 'clip_%')
        .order('created_at', { ascending: false })
        .limit(150);

      const clipPostIds = (!clipRefsErr && Array.isArray(clipPostRefs))
        ? clipPostRefs
            .filter((row: any) => String(row?.id || '').startsWith('clip_'))
            .map((row: any) => row.id)
        : [];

      if (clipPostIds.length > 0) {
        const { data: postsData, error: postsErr } = await supabase
          .from('nexus_posts')
          .select('id, user_id, profile_id, media_url, data, created_at')
          .in('id', clipPostIds);

        if (!postsErr && postsData && postsData.length > 0) {
          const clipPosts = postsData.map((row: any) => ({
            ...(typeof row.data === 'object' && row.data !== null ? row.data : {}),
            id: String(row.id).replace(/^clip_post_/, ''),
            user_id: row.user_id || row.profile_id || row.data?.user_id,
            video_url: row.data?.video_url || row.media_url,
            created_at: row.created_at || row.data?.created_at,
          }));
          dbClips = [...dbClips, ...clipPosts];
        }
      }
    }

    const localClips = await loadCachedClips();
    const mergedMap = new Map<string, any>();

    for (const c of [...dbClips, ...localClips]) {
      if (c && c.id && c.video_url && !String(c.video_url).startsWith('blob:')) {
        if (!mergedMap.has(c.id)) {
          mergedMap.set(c.id, c);
        } else {
          const existing = mergedMap.get(c.id);
          const existingComments = Array.isArray(existing.comments_list)
            ? existing.comments_list.length
            : 0;
          const incomingComments = Array.isArray(c.comments_list)
            ? c.comments_list.length
            : 0;
          if (
            incomingComments > existingComments ||
            (c.likes || 0) > (existing.likes || 0)
          ) {
            mergedMap.set(c.id, { ...existing, ...c });
          }
        }
      }
    }

    const merged = Array.from(mergedMap.values()).sort(
      (a: any, b: any) =>
        new Date(b.created_at || 0).getTime() - new Date(a.created_at || 0).getTime()
    );

    if (merged.length > 0) {
      await saveCachedClips(merged);
    }

    return res.json({ clips: merged });
  } catch (err: any) {
    console.error('[SERVER CLIPS GET ERROR]:', err);
    const fallback = await loadCachedClips();
    return res.json({ clips: fallback });
  }
});

socialRouter.post(
  '/api/clips',
  requireAuth,
  apiMutationLimiter,
  async (req: express.Request, res: express.Response) => {
    try {
      const rawClip = req.body;
      if (!rawClip || !rawClip.id || !rawClip.video_url) {
        return res
          .status(400)
          .json({ error: 'Invalid clip payload (missing id or video_url)' });
      }

      const authUser = req.authUser!;
      const sb = getSupabaseService();
      const ownedIds = await getUserOwnedEntityIds(sb, authUser);

      const requestedOwner = rawClip.user_id || authUser.id;
      const verifiedOwner = hasAnyOwnershipMatch(authUser, ownedIds, [requestedOwner])
        ? requestedOwner
        : authUser.id;

      const clip = {
        ...rawClip,
        user_id: verifiedOwner,
        auth_user_id: authUser.id,
        created_at: rawClip.created_at || new Date().toISOString(),
      };

      const existing = await loadCachedClips();
      const existingTarget = existing.find((c: any) => c.id === clip.id);
      if (existingTarget) {
        const canModify =
          existingTarget.auth_user_id === authUser.id ||
          hasAnyOwnershipMatch(authUser, ownedIds, [existingTarget.user_id]);
        if (!canModify) {
          return res
            .status(403)
            .json({ error: 'Forbidden: Cannot overwrite another user clip.' });
        }
      }

      const filtered = existing.filter((c: any) => c.id !== clip.id);
      await saveCachedClips([clip, ...filtered]);

      let persistedToSupabase = false;
      if (sb) {
        const { error: cErr } = await sb.from('clips').upsert(
          {
            id: clip.id,
            user_id: clip.user_id,
            band_name: clip.band_name || null,
            video_url: clip.video_url,
            caption: clip.caption || '',
            song_title: clip.song_title || 'Original Sound',
            created_at: clip.created_at,
          },
          { onConflict: 'id' }
        );

        if (!cErr) {
          persistedToSupabase = true;
        }

        const backupPostId = String(clip.id).startsWith('clip_')
          ? clip.id
          : `clip_${clip.id}`;
        const { error: pErr } = await sb.from('nexus_posts').upsert(
          {
            id: backupPostId,
            user_id: clip.user_id,
            created_at: clip.created_at,
            data: { ...clip, is_clip: true },
          },
          { onConflict: 'id' }
        );

        if (!pErr) {
          persistedToSupabase = true;
        }
      }

      return res.json({ success: true, persistedToSupabase, clip });
    } catch (err: any) {
      console.error('[SERVER CLIPS POST ERROR]:', err);
      return res.status(500).json({ error: err.message || 'Failed to save clip' });
    }
  }
);

socialRouter.post(
  '/api/clips/sync',
  requireAuth,
  apiMutationLimiter,
  async (req: express.Request, res: express.Response) => {
    try {
      const { clipId, clip } = req.body || {};
      if (!clipId || !clip || typeof clip !== 'object') {
        return res.status(400).json({ error: 'Missing clipId or clip data' });
      }

      const authUser = req.authUser!;
      const supabase = getSupabaseService();
      const ownedIds = await getUserOwnedEntityIds(supabase, authUser);

      const cleanId = String(clipId).replace(/^clip_/, '');
      const backupPostId = String(clipId).startsWith('clip_') ? String(clipId) : `clip_${clipId}`;

      const existing = await loadCachedClips();
      const idx = existing.findIndex(
        (c: any) => c.id === clipId || c.id === cleanId || `clip_${c.id}` === backupPostId
      );
      const cachedTarget = idx !== -1 ? existing[idx] : null;

      if (cachedTarget) {
        const canModify =
          cachedTarget.auth_user_id === authUser.id ||
          hasAnyOwnershipMatch(authUser, ownedIds, [cachedTarget.user_id]);
        if (!canModify) {
          return res.status(403).json({
            error: 'Forbidden: Cannot overwrite another user clip.',
          });
        }
      } else if (supabase && !authUser.isAdmin) {
        const { data: clipRows } = await supabase
          .from('clips')
          .select('id, user_id')
          .in('id', [clipId, cleanId, backupPostId])
          .limit(5);
        const existingDbClip = Array.isArray(clipRows) ? clipRows[0] : null;
        if (existingDbClip && !hasAnyOwnershipMatch(authUser, ownedIds, [existingDbClip.user_id])) {
          return res.status(403).json({
            error: 'Forbidden: Cannot overwrite another user clip.',
          });
        }
        const { data: postRows } = await supabase
          .from('nexus_posts')
          .select('id, user_id, profile_id')
          .in('id', [clipId, cleanId, backupPostId])
          .limit(5);
        const existingDbPost = Array.isArray(postRows) ? postRows[0] : null;
        if (
          existingDbPost &&
          !hasAnyOwnershipMatch(authUser, ownedIds, [existingDbPost.user_id, existingDbPost.profile_id])
        ) {
          return res.status(403).json({
            error: 'Forbidden: Cannot overwrite another user clip.',
          });
        }
      }

      const requestedOwner = cachedTarget?.user_id || clip.user_id || authUser.id;
      const verifiedOwner = hasAnyOwnershipMatch(authUser, ownedIds, [requestedOwner])
        ? requestedOwner
        : authUser.id;

      const mergedClip = {
        ...(cachedTarget || {}),
        ...clip,
        id: clipId,
        user_id: verifiedOwner,
        auth_user_id: cachedTarget?.auth_user_id || authUser.id,
        created_at: cachedTarget?.created_at || clip.created_at || new Date().toISOString(),
      };

      const nextList = [
        mergedClip,
        ...existing.filter((c: any) => c.id !== clipId && c.id !== cleanId),
      ];
      await saveCachedClips(nextList);

      if (supabase) {
        await supabase
          .from('clips')
          .upsert(
            {
              id: clipId,
              user_id: verifiedOwner,
              band_name: mergedClip.band_name || null,
              video_url: mergedClip.video_url,
              caption: mergedClip.caption || '',
              song_title: mergedClip.song_title || 'Original Sound',
              created_at: mergedClip.created_at,
            },
            { onConflict: 'id' }
          )
          .then(() => {}, () => {});

        await supabase
          .from('nexus_posts')
          .upsert(
            {
              id: backupPostId,
              user_id: verifiedOwner,
              created_at: mergedClip.created_at,
              data: { ...mergedClip, is_clip: true },
            },
            { onConflict: 'id' }
          )
          .then(() => {}, () => {});
      }

      return res.json({ success: true, clip: mergedClip });
    } catch (err: any) {
      return res.status(500).json({ error: err.message || 'Clip sync failed' });
    }
  }
);

socialRouter.delete(
  '/api/clips/:id',
  requireAuth,
  apiMutationLimiter,
  async (req: express.Request, res: express.Response) => {
    try {
      const clipId = req.params.id;
      if (!clipId) {
        return res.status(400).json({ error: 'Missing clip ID' });
      }

      const authUser = req.authUser!;
      const sb = getSupabaseService();
      const ownedIds = await getUserOwnedEntityIds(sb, authUser);

      const cleanId = clipId.replace(/^clip_/, '');
      const prefixedId = clipId.startsWith('clip_') ? clipId : `clip_${clipId}`;
      const existing = await loadCachedClips();
      const target = existing.find(
        (c: any) =>
          c.id === clipId ||
          `clip_${c.id}` === clipId ||
          c.id === cleanId
      );

      if (target) {
        const canDelete =
          target.auth_user_id === authUser.id ||
          hasAnyOwnershipMatch(authUser, ownedIds, [target.user_id]);
        if (!canDelete) {
          return res.status(403).json({
            error: 'Forbidden: Only the clip creator or admin may delete this clip.',
          });
        }
      } else if (sb && !authUser.isAdmin) {
        const { data: clipRows } = await sb
          .from('clips')
          .select('id, user_id')
          .in('id', [clipId, cleanId, prefixedId])
          .limit(5);
        const matchedClip = Array.isArray(clipRows) ? clipRows[0] : null;
        if (matchedClip && !hasAnyOwnershipMatch(authUser, ownedIds, [matchedClip.user_id])) {
          return res.status(403).json({
            error: 'Forbidden: Only the clip creator or admin may delete this clip.',
          });
        }
        const { data: postRows } = await sb
          .from('nexus_posts')
          .select('id, user_id, profile_id')
          .in('id', [clipId, cleanId, prefixedId])
          .limit(5);
        const matchedPost = Array.isArray(postRows) ? postRows[0] : null;
        if (
          matchedPost &&
          !hasAnyOwnershipMatch(authUser, ownedIds, [matchedPost.user_id, matchedPost.profile_id])
        ) {
          return res.status(403).json({
            error: 'Forbidden: Only the clip creator or admin may delete this clip.',
          });
        }
      }

      const filtered = existing.filter(
        (c: any) =>
          c.id !== clipId &&
          `clip_${c.id}` !== clipId &&
          c.id !== clipId.replace(/^clip_/, '')
      );
      await saveCachedClips(filtered);

      if (sb) {
        const cleanId = clipId.replace(/^clip_/, '');
        const prefixedId = clipId.startsWith('clip_') ? clipId : `clip_${clipId}`;
        await sb.from('clips').delete().in('id', [clipId, cleanId, prefixedId]);
        await sb.from('nexus_posts').delete().in('id', [clipId, cleanId, prefixedId]);
      }

      return res.json({ success: true, deletedId: clipId });
    } catch (err: any) {
      console.error('[SERVER CLIPS DELETE ERROR]:', err);
      return res.status(500).json({ error: err.message || 'Failed to delete clip' });
    }
  }
);

// ============================================================
// SOCIAL FEED POST INTERACTIONS (COMMENTS & REACTIONS)
// ============================================================
const primaryInteractionsFile = path.join(dataDir, 'post_interactions_cache.json');

async function loadCachedInteractions(): Promise<{
  comments: Record<string, any[]>;
  reactions: Record<string, any>;
}> {
  let result: { comments: Record<string, any[]>; reactions: Record<string, any> } = {
    comments: {},
    reactions: {},
  };

  if (fs.existsSync(primaryInteractionsFile)) {
    try {
      const content = await fs.promises.readFile(primaryInteractionsFile, 'utf8');
      if (content && content.trim()) {
        const parsed = JSON.parse(content);
        if (parsed && typeof parsed === 'object') {
          result = {
            comments: { ...(parsed.comments || {}) },
            reactions: { ...(parsed.reactions || {}) },
          };
        }
      }
    } catch (err) {
      console.warn('[POST INTERACTIONS CACHE] Read warning:', err);
    }
  }

  if (result.reactions) {
    Object.keys(result.reactions).forEach((pId) => {
      const rx = result.reactions[pId];
      if (rx && rx.users) {
        delete rx.users['user_sarah_blast_venue'];
        delete rx.users['user_metal_dan_creative'];
        if (rx.user_reactions) {
          delete rx.user_reactions['user_sarah_blast_venue'];
          delete rx.user_reactions['user_metal_dan_creative'];
        }
        Object.keys(rx.users).forEach((uId) => {
          if (
            uId.startsWith('user_sarah_') ||
            uId.startsWith('user_metal_') ||
            uId.startsWith('seed_')
          ) {
            delete rx.users[uId];
            if (rx.user_reactions) delete rx.user_reactions[uId];
          }
        });

        if (rx.users['5403162d-1947-43aa-b5f6-38a1bd2a1b80']) {
          rx.users['5403162d-1947-43aa-b5f6-38a1bd2a1b80'].userRole =
            'Industry Pro';
        }

        const cleanCounts: Record<string, number> = {
          likes: 0,
          horns: 0,
          hype: 0,
          brutal: 0,
          respect: 0,
          crushed: 0,
        };
        Object.values(rx.users).forEach((u: any) => {
          if (u && u.reactionType) {
            cleanCounts[u.reactionType] = (cleanCounts[u.reactionType] || 0) + 1;
          }
        });
        rx.reactions = cleanCounts;
        rx.likes_count = rx.reactions.likes || 0;
      }
    });
  }

  return result;
}

async function saveCachedInteractions(data: {
  comments: Record<string, any[]>;
  reactions: Record<string, any>;
}) {
  try {
    const serialized = JSON.stringify(data, null, 2);
    if (!fs.existsSync(dataDir)) {
      await fs.promises.mkdir(dataDir, { recursive: true });
    }
    await fs.promises.writeFile(primaryInteractionsFile, serialized, 'utf8');
  } catch (err) {
    console.warn('[POST INTERACTIONS CACHE] Write error:', err);
  }
}

socialRouter.get(
  '/api/posts/interactions',
  requireAuth,
  async (_req: express.Request, res: express.Response) => {
    try {
      const interactions = await loadCachedInteractions();
      res.json({
        success: true,
        comments: interactions.comments,
        reactions: interactions.reactions,
      });
    } catch (err: any) {
      res
        .status(500)
        .json({ error: err.message || 'Failed to get post interactions' });
    }
  }
);

function sanitizeCommentMediaUrl(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  if (
    /^https?:\/\//i.test(trimmed) ||
    /^data:image\/(png|jpeg|jpg|webp|gif|avif);base64,/i.test(trimmed)
  ) {
    return trimmed;
  }
  return null;
}

socialRouter.post(
  '/api/posts/comments',
  requireAuth,
  apiMutationLimiter,
  express.json(),
  async (req: express.Request, res: express.Response) => {
    try {
      const { postId, comment } = req.body || {};
      const text = String(comment?.text || comment?.content || '').trim();
      const rawMedia = comment?.mediaUrl || comment?.media_url || '';
      const mediaUrl = sanitizeCommentMediaUrl(rawMedia);
      if (rawMedia && !mediaUrl) {
        return res
          .status(400)
          .json({ error: 'Invalid comment media URL protocol' });
      }
      if (!postId || !comment || (!text && !mediaUrl)) {
        return res
          .status(400)
          .json({ error: 'Missing postId or comment content/media' });
      }

      const authUser = req.authUser!;
      const sb = getSupabaseService();
      const ownedIds = await getUserOwnedEntityIds(sb, authUser);

      const requestedActorId = comment.userId || comment.user_id || authUser.id;
      const userId = hasAnyOwnershipMatch(authUser, ownedIds, [requestedActorId])
        ? requestedActorId
        : authUser.id;

      const requestedBandId = comment.band_id || comment.bandId || null;
      const verifiedBandId =
        requestedBandId &&
        hasAnyOwnershipMatch(authUser, ownedIds, [requestedBandId])
          ? String(requestedBandId)
          : null;
      const workspaceType =
        verifiedBandId
          ? 'band'
          : typeof (comment.workspace_type || comment.workspaceType) === 'string'
            ? String(comment.workspace_type || comment.workspaceType).slice(0, 40)
            : 'personal';

      const interactions = await loadCachedInteractions();
      if (!interactions.comments[postId]) {
        interactions.comments[postId] = [];
      }

      const uuidRegex =
        /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
      const validId =
        comment.id && uuidRegex.test(comment.id)
          ? comment.id
          : typeof crypto !== 'undefined' && crypto.randomUUID
            ? crypto.randomUUID()
            : `00000000-0000-4000-8000-${Date.now().toString(16).padStart(12, '0').slice(-12)}`;

      const author = String(comment.username || comment.author || 'Member').trim().slice(0, 120);
      const safeAvatar = sanitizeCommentMediaUrl(comment.avatar || comment.userAvatar) || '';
      const mediaType =
        mediaUrl && typeof (comment.mediaType || comment.media_type) === 'string'
          ? String(comment.mediaType || comment.media_type).slice(0, 32)
          : mediaUrl
            ? 'image'
            : null;
      const nowIso = comment.created_at || new Date().toISOString();

      const newCommentObj = {
        id: validId,
        post_id: postId,
        user_id: userId,
        auth_user_id: authUser.id,
        band_id: verifiedBandId,
        workspace_type: workspaceType,
        username: author,
        author: author,
        avatar: safeAvatar,
        userAvatar: safeAvatar,
        text: text,
        content: text,
        mediaUrl: mediaUrl,
        media_url: mediaUrl,
        mediaType: mediaType,
        parent_comment_id:
          comment.parent_comment_id || comment.parentCommentId || null,
        created_at: nowIso,
        time: comment.time || 'Just now',
        timeAgo: comment.timeAgo || 'Just now',
        timestamp: nowIso,
      };

      const existingIdx = interactions.comments[postId].findIndex(
        (c: any) => c.id === validId
      );
      if (existingIdx >= 0) {
        const existingComment = interactions.comments[postId][existingIdx];
        const canEdit =
          existingComment.auth_user_id === authUser.id ||
          hasAnyOwnershipMatch(authUser, ownedIds, [
            existingComment.user_id,
            existingComment.band_id,
          ]);
        if (!canEdit) {
          return res.status(403).json({
            error: "Forbidden: You cannot overwrite another user's comment.",
          });
        }
        interactions.comments[postId][existingIdx] = {
          ...existingComment,
          ...newCommentObj,
        };
      } else {
        interactions.comments[postId].push(newCommentObj);
      }

      await saveCachedInteractions(interactions);

      try {
        const cleanPostId = String(postId).replace(/^nexus_post_/, '');
        const isUUID =
          /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
            cleanPostId
          );
        let postAuthorId: string | null = null;
        let postAuthorEmail: string | null = null;

        if (sb && isUUID) {
          const { data: pData } = await sb
            .from('nexus_posts')
            .select('id, profile_id, data')
            .eq('id', cleanPostId)
            .limit(1);
          if (pData && pData.length > 0) {
            postAuthorId = pData[0].profile_id;
            const pObj =
              typeof pData[0].data === 'string'
                ? JSON.parse(pData[0].data)
                : pData[0].data || {};
            postAuthorEmail = pObj.author?.email || pObj.email || null;
            if (!postAuthorId)
              postAuthorId = pObj.author?.id || pObj.author_id || null;

            const existingComments: any[] = Array.isArray(pObj.comments)
              ? pObj.comments
              : [];
            const updatedComments = [
              ...existingComments.filter((c: any) => c.id !== validId),
              newCommentObj,
            ];
            await sb
              .from('nexus_posts')
              .update({ data: { ...pObj, comments: updatedComments } })
              .eq('id', pData[0].id);
          }

          try {
            const baseRow: Record<string, any> = {
              id: validId,
              post_id: cleanPostId,
              user_id: userId,
              author_name: author,
              content: text || (mediaUrl ? '[Media]' : ''),
              parent_comment_id:
                comment.parent_comment_id || comment.parentCommentId || null,
              created_at: nowIso,
            };
            const extendedRow: Record<string, any> = {
              ...baseRow,
              ...(mediaUrl ? { media_url: mediaUrl } : {}),
              ...(safeAvatar ? { author_avatar: safeAvatar } : {}),
              ...(verifiedBandId ? { band_id: verifiedBandId } : {}),
              workspace_type: workspaceType,
            };
            const { error: upsertErr } = await sb
              .from('nexus_post_comments')
              .upsert(extendedRow, { onConflict: 'id' });
            if (upsertErr) {
              await sb
                .from('nexus_post_comments')
                .upsert(baseRow, { onConflict: 'id' });
            }
          } catch (_) {}
        }

        if (
          postAuthorId &&
          postAuthorId !== userId &&
          postAuthorId !== authUser.id
        ) {
          const previewBody = text
            ? `"${text.slice(0, 100)}${text.length > 100 ? '...' : ''}"`
            : 'Shared an image in the comments';
          await dispatchPushToUsers({
            userIds: [postAuthorId],
            userEmails: postAuthorEmail ? [postAuthorEmail] : undefined,
            excludeUserId: authUser.id,
            title: `💬 ${author} commented on your transmission`,
            body: previewBody,
            tag: `nexus-comment-${cleanPostId}`,
            data: {
              type: 'notice',
              targetId: cleanPostId,
              route: `/post/${cleanPostId}`,
              targetTab: 'social',
              category: 'artist_interactions',
              priority: 'P1',
              postId: cleanPostId,
              commentId: validId,
              commenterId: userId,
            },
          });
        }
      } catch (pushErr) {
        console.warn('[PUSH COMMENT DISPATCH NOTICE]', pushErr);
      }

      res.json({
        success: true,
        comment: newCommentObj,
        comments: interactions.comments[postId],
      });
    } catch (err: any) {
      res.status(500).json({ error: err.message || 'Failed to save comment' });
    }
  }
);

socialRouter.put(
  '/api/posts/comments/:commentId',
  requireAuth,
  apiMutationLimiter,
  express.json(),
  async (req: express.Request, res: express.Response) => {
    try {
      const { commentId } = req.params;
      const {
        text,
        content,
        postId,
        author,
        username,
        avatar,
        user_id,
        userId,
      } = req.body || {};
      const newText = (text || content || '').trim();

      if (!newText) {
        return res.status(400).json({ error: 'Comment text cannot be empty' });
      }

      const authUser = req.authUser!;
      const sb = getSupabaseService();
      const ownedIds = await getUserOwnedEntityIds(sb, authUser);

      const interactions = await loadCachedInteractions();
      let updatedComment: any = null;
      let unauthorized = false;

      Object.keys(interactions.comments).forEach((pId) => {
        const comment = interactions.comments[pId].find(
          (c: any) => c.id === commentId
        );
        if (comment) {
          const isOwner =
            comment.auth_user_id === authUser.id ||
            hasAnyOwnershipMatch(authUser, ownedIds, [
              comment.user_id,
              comment.band_id,
            ]);
          if (!isOwner) {
            unauthorized = true;
            return;
          }
          comment.text = newText;
          comment.content = newText;
          comment.updated_at = new Date().toISOString();
          comment.edited = true;
          updatedComment = comment;
        }
      });

      if (unauthorized) {
        return res.status(403).json({
          error:
            'Forbidden: Only the comment author or admin can edit this comment.',
        });
      }

      if (!updatedComment && postId) {
        let authorizedToCreateEdit = false;
        const requestedActor = userId || user_id;
        if (
          !requestedActor ||
          hasAnyOwnershipMatch(authUser, ownedIds, [requestedActor])
        ) {
          if (sb) {
            const { data: existingSbComment } = await sb
              .from('nexus_post_comments')
              .select('user_id')
              .eq('id', commentId)
              .maybeSingle();
            if (
              !existingSbComment ||
              hasAnyOwnershipMatch(authUser, ownedIds, [
                existingSbComment.user_id,
              ])
            ) {
              authorizedToCreateEdit = true;
            }
          } else {
            authorizedToCreateEdit = true;
          }
        }

        if (!authorizedToCreateEdit) {
          return res.status(403).json({
            error: "Forbidden: You cannot edit another user's comment.",
          });
        }

        if (!interactions.comments[postId]) {
          interactions.comments[postId] = [];
        }
        const resolvedActorId =
          requestedActor &&
          hasAnyOwnershipMatch(authUser, ownedIds, [requestedActor])
            ? requestedActor
            : authUser.id;
        const authorName = username || author || 'Member';
        const nowIso = new Date().toISOString();
        updatedComment = {
          id: commentId,
          post_id: postId,
          user_id: resolvedActorId,
          auth_user_id: authUser.id,
          username: authorName,
          author: authorName,
          avatar: avatar || '',
          userAvatar: avatar || '',
          text: newText,
          content: newText,
          edited: true,
          created_at: nowIso,
          updated_at: nowIso,
          time: 'Just now',
          timeAgo: 'Edited just now',
          timestamp: nowIso,
        };
        interactions.comments[postId].push(updatedComment);
      }

      if (updatedComment) {
        await saveCachedInteractions(interactions);

        if (sb && postId) {
          try {
            const cleanPostId = String(postId).replace(/^nexus_post_/, '');
            const isUUID =
              /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
                cleanPostId
              );
            if (isUUID) {
              const { data: rows } = await sb
                .from('nexus_posts')
                .select('id, data')
                .eq('id', cleanPostId)
                .limit(1);
              if (rows && rows.length > 0) {
                const postObj =
                  typeof rows[0].data === 'string'
                    ? JSON.parse(rows[0].data)
                    : rows[0].data || {};
                const existing = Array.isArray(postObj.comments)
                  ? postObj.comments
                  : [];
                let foundInSb = false;
                const nextComms = existing.map((c: any) => {
                  if (c.id === commentId) {
                    foundInSb = true;
                    return {
                      ...c,
                      text: newText,
                      content: newText,
                      edited: true,
                      updated_at: updatedComment.updated_at,
                    };
                  }
                  return c;
                });
                if (!foundInSb) {
                  nextComms.push(updatedComment);
                }
                await sb
                  .from('nexus_posts')
                  .update({ data: { ...postObj, comments: nextComms } })
                  .eq('id', rows[0].id);
              }
              await sb.from('nexus_post_comments').upsert(
                {
                  id: commentId,
                  post_id: cleanPostId,
                  content: newText,
                  edited: true,
                  updated_at: updatedComment.updated_at,
                },
                { onConflict: 'id' }
              );
            }
          } catch (sbPutErr) {
            console.warn(
              '[SERVER COMMENT EDIT SUPABASE SYNC NOTICE]',
              sbPutErr
            );
          }
        }

        return res.json({ success: true, comment: updatedComment });
      }

      res.status(404).json({ error: 'Comment not found' });
    } catch (err: any) {
      res.status(500).json({ error: err.message || 'Failed to update comment' });
    }
  }
);

socialRouter.delete(
  '/api/posts/comments/:commentId',
  requireAuth,
  apiMutationLimiter,
  async (req: express.Request, res: express.Response) => {
    try {
      const { commentId } = req.params;
      const requestedPostId =
        typeof req.query?.postId === 'string'
          ? req.query.postId
          : typeof (req.body as any)?.postId === 'string'
            ? (req.body as any).postId
            : null;
      const authUser = req.authUser!;
      const sb = getSupabaseService();
      const ownedIds = await getUserOwnedEntityIds(sb, authUser);

      const interactions = await loadCachedInteractions();
      let modified = false;
      let unauthorized = false;
      const affectedPostIds = new Set<string>();
      if (requestedPostId) {
        affectedPostIds.add(String(requestedPostId).replace(/^nexus_post_/, ''));
      }

      for (const pId of Object.keys(interactions.comments)) {
        const targetComment = interactions.comments[pId].find(
          (c: any) => c.id === commentId
        );
        if (targetComment) {
          let isAuthorized =
            targetComment.auth_user_id === authUser.id ||
            hasAnyOwnershipMatch(authUser, ownedIds, [
              targetComment.user_id,
              targetComment.band_id,
            ]);
          const cleanPostId = String(pId).replace(/^nexus_post_/, '');
          if (!isAuthorized && sb && /^[0-9a-f-]{36}$/i.test(cleanPostId)) {
            const { data: postRow } = await sb
              .from('nexus_posts')
              .select('profile_id, data')
              .eq('id', cleanPostId)
              .maybeSingle();
            const postData =
              typeof postRow?.data === 'string'
                ? JSON.parse(postRow.data)
                : postRow?.data || {};
            if (
              postRow &&
              hasAnyOwnershipMatch(authUser, ownedIds, [
                postRow.profile_id,
                postData?.band_id,
                postData?.author?.id,
              ])
            ) {
              isAuthorized = true;
            }
          }
          if (!isAuthorized) {
            unauthorized = true;
            break;
          }
          affectedPostIds.add(cleanPostId);
          const prevLen = interactions.comments[pId].length;
          interactions.comments[pId] = interactions.comments[pId].filter(
            (c: any) => c.id !== commentId && c.parent_comment_id !== commentId
          );
          if (interactions.comments[pId].length !== prevLen) modified = true;
        }
      }

      if (unauthorized) {
        return res.status(403).json({
          error:
            'Forbidden: Only the comment author, post owner, or admin can delete this comment.',
        });
      }

      // Also verify and delete from Supabase nexus_post_comments + nexus_posts.data.comments
      if (sb) {
        try {
          const { data: sbComment } = await sb
            .from('nexus_post_comments')
            .select('id, post_id, user_id')
            .eq('id', commentId)
            .maybeSingle();

          if (sbComment) {
            let canDeleteSb = hasAnyOwnershipMatch(authUser, ownedIds, [
              sbComment.user_id,
            ]);
            const sbPostId = String(sbComment.post_id || '').replace(
              /^nexus_post_/,
              ''
            );
            if (!canDeleteSb && /^[0-9a-f-]{36}$/i.test(sbPostId)) {
              const { data: postRow } = await sb
                .from('nexus_posts')
                .select('profile_id, data')
                .eq('id', sbPostId)
                .maybeSingle();
              const postData =
                typeof postRow?.data === 'string'
                  ? JSON.parse(postRow.data)
                  : postRow?.data || {};
              if (
                postRow &&
                hasAnyOwnershipMatch(authUser, ownedIds, [
                  postRow.profile_id,
                  postData?.band_id,
                  postData?.author?.id,
                ])
              ) {
                canDeleteSb = true;
              }
            }
            if (!canDeleteSb) {
              return res.status(403).json({
                error:
                  'Forbidden: Only the comment author, post owner, or admin can delete this comment.',
              });
            }
            if (sbPostId) affectedPostIds.add(sbPostId);

            await sb
              .from('nexus_post_comments')
              .delete()
              .or(`id.eq.${commentId},parent_comment_id.eq.${commentId}`);
            modified = true;
          }

          for (const cleanPostId of affectedPostIds) {
            if (!/^[0-9a-f-]{36}$/i.test(cleanPostId)) continue;
            const { data: postRow } = await sb
              .from('nexus_posts')
              .select('id, profile_id, data')
              .eq('id', cleanPostId)
              .maybeSingle();
            if (!postRow) continue;
            const postObj =
              typeof postRow.data === 'string'
                ? JSON.parse(postRow.data)
                : postRow.data || {};
            const existingComms: any[] = Array.isArray(postObj.comments)
              ? postObj.comments
              : [];
            const targetInJson = existingComms.find(
              (c: any) => c?.id === commentId
            );
            if (!targetInJson) continue;

            const canDeleteJson =
              hasAnyOwnershipMatch(authUser, ownedIds, [
                targetInJson.user_id,
                targetInJson.band_id,
                postRow.profile_id,
                postObj?.band_id,
                postObj?.author?.id,
              ]) || targetInJson.auth_user_id === authUser.id;
            if (!canDeleteJson) {
              return res.status(403).json({
                error:
                  'Forbidden: Only the comment author, post owner, or admin can delete this comment.',
              });
            }

            const nextComms = existingComms.filter(
              (c: any) =>
                c?.id !== commentId && c?.parent_comment_id !== commentId
            );
            await sb
              .from('nexus_posts')
              .update({ data: { ...postObj, comments: nextComms } })
              .eq('id', postRow.id);
            modified = true;
          }
        } catch (sbDelErr) {
          console.warn('[SERVER COMMENT DELETE SUPABASE SYNC NOTICE]', sbDelErr);
        }
      }

      if (modified) {
        await saveCachedInteractions(interactions);
      }

      res.json({ success: true, deleted: modified });
    } catch (err: any) {
      res.status(500).json({ error: err.message || 'Failed to delete comment' });
    }
  }
);

socialRouter.post(
  '/api/posts/reactions',
  requireAuth,
  apiMutationLimiter,
  express.json(),
  async (req: express.Request, res: express.Response) => {
    try {
      const {
        postId,
        userId: requestedUserId,
        reactionType = 'likes',
        userName,
        userAvatar,
        userRole,
      } = req.body || {};

      if (!postId) {
        return res.status(400).json({ error: 'Missing postId' });
      }

      const authUser = req.authUser!;
      const ownedIds = await getUserOwnedEntityIds(getSupabaseService(), authUser);
      const userId =
        requestedUserId &&
        hasAnyOwnershipMatch(authUser, ownedIds, [requestedUserId])
          ? requestedUserId
          : authUser.id;

      const keyMap: Record<string, string> = {
        like: 'likes',
        likes: 'likes',
        thumbs: 'likes',
        heart: 'likes',
        flame: 'hype',
        hype: 'hype',
        fire: 'hype',
        heavy: 'brutal',
        brutal: 'brutal',
        skull: 'brutal',
        horns: 'horns',
        respect: 'respect',
        crushed: 'crushed',
        rocket: 'hype',
      };
      const reactionKey = keyMap[reactionType] || reactionType;

      const interactions = await loadCachedInteractions();
      if (!interactions.reactions[postId]) {
        interactions.reactions[postId] = {
          reactions: {
            likes: 0,
            horns: 0,
            hype: 0,
            brutal: 0,
            respect: 0,
            crushed: 0,
          },
          likes_count: 0,
          user_reactions: {},
          users: {},
          updatedAt: Date.now(),
        };
      }

      const postRx = interactions.reactions[postId];
      if (!postRx.user_reactions) postRx.user_reactions = {};
      if (!postRx.user_reactions[userId]) postRx.user_reactions[userId] = {};
      if (!postRx.users) postRx.users = {};

      delete postRx.users['user_sarah_blast_venue'];
      delete postRx.users['user_metal_dan_creative'];
      delete postRx.user_reactions['user_sarah_blast_venue'];
      delete postRx.user_reactions['user_metal_dan_creative'];
      Object.keys(postRx.users).forEach((uId) => {
        if (
          uId.startsWith('user_sarah_') ||
          uId.startsWith('user_metal_') ||
          uId.startsWith('seed_')
        ) {
          delete postRx.users[uId];
          delete postRx.user_reactions[uId];
        }
      });

      const userMap = postRx.user_reactions[userId];
      const wasActive = Boolean(userMap[reactionKey]);

      if (!wasActive) {
        Object.keys(userMap).forEach((k) => {
          if (k !== reactionKey && userMap[k]) {
            userMap[k] = false;
          }
        });
        userMap[reactionKey] = true;

        const isMiguel =
          userId === '5403162d-1947-43aa-b5f6-38a1bd2a1b80' ||
          (userName && userName.toLowerCase().includes('miguel'));
        let resolvedRole = userRole;
        if (!resolvedRole) {
          if (userId.startsWith('band:')) {
            resolvedRole = 'Band / Artist';
          } else if (userId.startsWith('promoter:')) {
            resolvedRole = 'Venue Promoter';
          } else if (userId.startsWith('creative:')) {
            resolvedRole = 'Creative Pro';
          } else if (userId.startsWith('label:')) {
            resolvedRole = 'Record Label';
          } else if (isMiguel) {
            resolvedRole = 'Industry Pro';
          } else {
            resolvedRole = 'Scene Fan';
          }
        }

        postRx.users[userId] = {
          userId,
          userName:
            userName ||
            (isMiguel ? 'Miguel Goregrinder Medina' : 'Scene Member'),
          userAvatar:
            userAvatar ||
            (isMiguel
              ? 'https://images.unsplash.com/photo-1570295999919-56ceb5ecca61?w=150'
              : 'https://images.unsplash.com/photo-1535713875002-d1d0cf377fde?w=150'),
          userRole: resolvedRole,
          reactionType: reactionKey,
          reactedAt: new Date().toISOString(),
        };
      } else {
        userMap[reactionKey] = false;
        delete postRx.users[userId];
      }

      const freshCounts: Record<string, number> = {
        likes: 0,
        horns: 0,
        hype: 0,
        brutal: 0,
        respect: 0,
        crushed: 0,
      };
      Object.values(postRx.users).forEach((u: any) => {
        if (u && u.reactionType) {
          freshCounts[u.reactionType] = (freshCounts[u.reactionType] || 0) + 1;
        }
      });
      postRx.reactions = freshCounts;
      postRx.likes_count = postRx.reactions.likes || 0;
      postRx.updatedAt = Date.now();

      await saveCachedInteractions(interactions);

      res.json({
        success: true,
        reactions: postRx.reactions,
        likes_count: postRx.likes_count,
        user_reactions: userMap,
        users: postRx.users,
      });
    } catch (err: any) {
      res.status(500).json({ error: err.message || 'Failed to save reaction' });
    }
  }
);

// ============================================================
// DIRECT MESSAGE CREATION + SERVER-TRIGGERED PUSH DISPATCH
// ============================================================
const VALID_INBOX_WORKSPACES = new Set([
  'band',
  'promoter',
  'creative',
  'label',
  'venue',
  'industry_pro',
  'personal',
]);

function normalizeServerWorkspaceType(
  requestedWorkspaceType: unknown,
  verifiedBandId: string | null,
  verifiedPromoterId: string | null
): string {
  if (verifiedBandId) return 'band';
  const raw = String(requestedWorkspaceType || '').toLowerCase().trim();
  if (raw && VALID_INBOX_WORKSPACES.has(raw) && raw !== 'band') {
    return raw;
  }
  if (verifiedPromoterId) return 'promoter';
  return 'personal';
}

function sanitizeServerAvatarUrl(url: unknown): string | undefined {
  if (!url || typeof url !== 'string') return undefined;
  const trimmed = url.trim();
  if (!trimmed || /[\u0000-\u001F\u007F]/.test(trimmed)) return undefined;
  const lower = trimmed.toLowerCase();
  if (
    lower.startsWith('data:') ||
    lower.startsWith('javascript:') ||
    lower.startsWith('vbscript:') ||
    lower.startsWith('blob:') ||
    trimmed.startsWith('//') ||
    trimmed.startsWith('/\\')
  ) {
    return undefined;
  }
  if (trimmed.startsWith('/')) return trimmed;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return parsed.href;
    }
    return undefined;
  } catch {
    return undefined;
  }
}

function canonicalizeServerScopeKey(
  workspaceType: string,
  entityId: string | null,
  fallbackUserId: string
): string {
  const normType =
    workspaceType === 'industry_pro' ? 'personal' : workspaceType || 'personal';
  const resolvedEntity = String(entityId || fallbackUserId || 'default').trim().toLowerCase();
  return `${normType}:${resolvedEntity}`;
}

const SOCIAL_UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function isSocialUuid(value: unknown): value is string {
  return typeof value === 'string' && SOCIAL_UUID_RE.test(value.trim());
}

/**
 * Returns lowercase user IDs from candidateIds that have a block relationship
 * with any of senderIds in either direction in public.blocks.
 */
async function getBlockedUserIdsForSender(
  sb: any,
  senderIds: string[],
  candidateIds: string[]
): Promise<Set<string>> {
  const blocked = new Set<string>();
  if (!sb) return blocked;

  const validSenders = Array.from(
    new Set(senderIds.map((id) => String(id || '').trim()).filter(isSocialUuid))
  );
  const validCandidates = Array.from(
    new Set(candidateIds.map((id) => String(id || '').trim()).filter(isSocialUuid))
  );
  if (validSenders.length === 0 || validCandidates.length === 0) {
    return blocked;
  }

  try {
    const [outgoingRes, incomingRes] = await Promise.all([
      sb
        .from('blocks')
        .select('blocked_id')
        .in('blocker_id', validSenders)
        .in('blocked_id', validCandidates),
      sb
        .from('blocks')
        .select('blocker_id')
        .in('blocker_id', validCandidates)
        .in('blocked_id', validSenders),
    ]);

    if (!outgoingRes?.error && Array.isArray(outgoingRes?.data)) {
      outgoingRes.data.forEach((row: any) => {
        if (row?.blocked_id) blocked.add(String(row.blocked_id).trim().toLowerCase());
      });
    }
    if (!incomingRes?.error && Array.isArray(incomingRes?.data)) {
      incomingRes.data.forEach((row: any) => {
        if (row?.blocker_id) blocked.add(String(row.blocker_id).trim().toLowerCase());
      });
    }
  } catch (err: any) {
    console.warn('[SOCIAL BLOCK CHECK] Failed to query public.blocks:', err?.message || err);
  }

  return blocked;
}

/**
 * Returns lowercase recipient user IDs that currently have an active mute
 * for any of the provided thread keys in public.muted_conversations.
 */
async function getMutedRecipientIdsForThread(
  sb: any,
  recipientIds: string[],
  threadKeys: string[]
): Promise<Set<string>> {
  const muted = new Set<string>();
  if (!sb) return muted;

  const validRecipients = Array.from(
    new Set(recipientIds.map((id) => String(id || '').trim()).filter(isSocialUuid))
  );
  const cleanKeys = Array.from(
    new Set(threadKeys.map((k) => String(k || '').trim()).filter(Boolean))
  );
  if (validRecipients.length === 0 || cleanKeys.length === 0) {
    return muted;
  }

  try {
    const { data, error } = await sb
      .from('muted_conversations')
      .select('user_id, muted_until')
      .in('user_id', validRecipients)
      .in('thread_key', cleanKeys);

    if (!error && Array.isArray(data)) {
      const nowMs = Date.now();
      data.forEach((row: any) => {
        const uid = String(row?.user_id || '').trim().toLowerCase();
        if (!uid) return;
        if (!row.muted_until) {
          muted.add(uid);
          return;
        }
        const untilMs = Date.parse(row.muted_until);
        if (Number.isNaN(untilMs) || untilMs > nowMs) {
          muted.add(uid);
        }
      });
    }
  } catch (err: any) {
    console.warn('[SOCIAL MUTE CHECK] Failed to query public.muted_conversations:', err?.message || err);
  }

  return muted;
}

/**
 * Evaluates whether an inbound 1:1 DM should be treated as restricted or a cold Message Request
 * for the recipient so notifications and push alerts are deferred cleanly.
 */
async function evaluateRecipientRequestOrRestricted(
  sb: any,
  senderIds: string[],
  recipientId: string,
  senderHints: {
    workspaceType?: string;
    verifiedBandId?: string | null;
  }
): Promise<{ isRestricted: boolean; isColdRequest: boolean }> {
  if (!sb || !isSocialUuid(recipientId)) {
    return { isRestricted: false, isColdRequest: false };
  }
  const validSenders = Array.from(
    new Set(senderIds.map((id) => String(id || '').trim()).filter(isSocialUuid))
  );
  if (validSenders.length === 0) {
    return { isRestricted: false, isColdRequest: false };
  }

  try {
    const [restrictedRes, recipientProfRes] = await Promise.all([
      sb
        .from('restricted_profiles')
        .select('restricted_id')
        .eq('restricting_id', recipientId)
        .in('restricted_id', validSenders)
        .limit(1),
      sb
        .from('profiles')
        .select('gatekeeper_setting')
        .eq('id', recipientId)
        .maybeSingle(),
    ]);

    const isRestricted =
      !restrictedRes?.error &&
      Array.isArray(restrictedRes?.data) &&
      restrictedRes.data.length > 0;
    if (isRestricted) {
      return { isRestricted: true, isColdRequest: false };
    }

    const gatekeeper = String(recipientProfRes?.data?.gatekeeper_setting || 'everyone')
      .trim()
      .toLowerCase();
    if (gatekeeper !== 'mutuals' && gatekeeper !== 'artists_bands') {
      return { isRestricted: false, isColdRequest: false };
    }

    // Check if recipient already follows sender or has replied to sender before
    const [followRes, priorReplyRes] = await Promise.all([
      sb
        .from('follows')
        .select('followed_id')
        .eq('follower_id', recipientId)
        .in('followed_id', validSenders)
        .limit(1),
      sb
        .from('nexus_chats')
        .select('id')
        .eq('sender_id', recipientId)
        .in('receiver_id', validSenders)
        .limit(1),
    ]);

    const recipientFollowsSender =
      !followRes?.error && Array.isArray(followRes?.data) && followRes.data.length > 0;
    const recipientRepliedBefore =
      !priorReplyRes?.error &&
      Array.isArray(priorReplyRes?.data) &&
      priorReplyRes.data.length > 0;

    if (recipientFollowsSender || recipientRepliedBefore) {
      return { isRestricted: false, isColdRequest: false };
    }

    if (gatekeeper === 'mutuals') {
      return { isRestricted: false, isColdRequest: true };
    }

    // gatekeeper === 'artists_bands': allow verified band workspace or artist/band accounts
    if (senderHints.workspaceType === 'band' || Boolean(senderHints.verifiedBandId)) {
      return { isRestricted: false, isColdRequest: false };
    }

    const { data: senderProf } = await sb
      .from('profiles')
      .select('active_workspace, account_type, band_id')
      .eq('id', validSenders[0])
      .maybeSingle();

    const ws = String(senderProf?.active_workspace || '').trim().toLowerCase();
    const acct = String(senderProf?.account_type || '').trim().toLowerCase();
    const isArtistOrBand =
      ws === 'band' ||
      ws === 'artist' ||
      Boolean(senderProf?.band_id) ||
      acct.includes('band') ||
      acct.includes('artist');

    return { isRestricted: false, isColdRequest: !isArtistOrBand };
  } catch (err: any) {
    console.warn('[SOCIAL GATEKEEPER CHECK] Non-fatal lookup warning:', err?.message || err);
    return { isRestricted: false, isColdRequest: false };
  }
}

async function handleCreateDirectMessage(req: express.Request, res: express.Response) {
  try {
    const authUser = req.authUser!;
    const usesServiceRole = Boolean(process.env.SUPABASE_SERVICE_ROLE_KEY);
    const sb = getSupabaseService(req.headers.authorization);
    const ownedIds = await getUserOwnedEntityIds(sb, authUser);

    const {
      recipientId: rawRecipientId,
      receiver_id,
      recipient_id,
      recipientEmail,
      message,
      content,
      text,
      mediaUrl,
      media_url,
      attachment_url,
      senderName,
      senderAvatar,
      senderId: requestedSenderId,
      bandId: requestedBandId,
      promoterId: requestedPromoterId,
      threadType: requestedThreadType,
      workspaceType: requestedWorkspaceType,
      senderWorkspaceType: requestedSenderWorkspaceType,
      senderEntityId: requestedSenderEntityId,
      senderBandId: requestedSenderBandId,
      senderPromoterId: requestedSenderPromoterId,
      recipientWorkspaceType: requestedRecipientWorkspaceType,
      recipientEntityId: requestedRecipientEntityId,
      recipientBandId: requestedRecipientBandId,
      recipientPromoterId: requestedRecipientPromoterId,
      recipientName: requestedRecipientName,
      recipientAvatar: requestedRecipientAvatar,
      previewText,
    } = req.body || {};

    const rawText = String(message ?? content ?? text ?? '').trim();
    const resolvedMediaUrl = mediaUrl || media_url || attachment_url || null;
    const rawTarget = String(rawRecipientId || receiver_id || recipient_id || '').trim();

    if (!rawTarget && !recipientEmail) {
      return res.status(400).json({ error: 'recipientId or recipientEmail is required' });
    }
    if (!rawText && !resolvedMediaUrl) {
      return res.status(400).json({ error: 'Message content or attachment is required' });
    }
    if (
      (typeof resolvedMediaUrl === 'string' &&
        (resolvedMediaUrl.trim().startsWith('data:image/') ||
          resolvedMediaUrl.trim().startsWith('data:audio/'))) ||
      rawText.includes('data:image/') ||
      rawText.includes('data:audio/')
    ) {
      return res.status(400).json({
        error: 'Inline base64 images or audio are not allowed in nexus_chats. Upload to Supabase Storage first.',
      });
    }

    const verifiedSenderId =
      usesServiceRole &&
      requestedSenderId &&
      hasAnyOwnershipMatch(authUser, ownedIds, [String(requestedSenderId)])
        ? String(requestedSenderId)
        : authUser.id;

    // Verify sender bandId & promoterId ownership so callers cannot spoof another entity's workspace
    const candidateSenderBandId = requestedSenderBandId || requestedBandId || (String(requestedSenderWorkspaceType || requestedWorkspaceType || '').toLowerCase() === 'band' ? requestedSenderEntityId : null);
    const candidateSenderPromoterId = requestedSenderPromoterId || requestedPromoterId || (String(requestedSenderWorkspaceType || requestedWorkspaceType || '').toLowerCase() === 'promoter' ? requestedSenderEntityId : null);

    const verifiedBandId =
      candidateSenderBandId && hasAnyOwnershipMatch(authUser, ownedIds, [String(candidateSenderBandId)])
        ? String(candidateSenderBandId).trim()
        : null;
    const verifiedPromoterId =
      candidateSenderPromoterId && hasAnyOwnershipMatch(authUser, ownedIds, [String(candidateSenderPromoterId)])
        ? String(candidateSenderPromoterId).trim()
        : null;
    const normalizedWorkspaceType = normalizeServerWorkspaceType(
      requestedSenderWorkspaceType || requestedWorkspaceType,
      verifiedBandId,
      verifiedPromoterId
    );
    const verifiedSenderEntityId =
      normalizedWorkspaceType === 'band'
        ? verifiedBandId
        : normalizedWorkspaceType === 'promoter'
          ? verifiedPromoterId || authUser.id
          : authUser.id;

    const normalizedThreadType =
      requestedThreadType && ['booking', 'promoter', 'offer', 'personal'].includes(String(requestedThreadType).toLowerCase().trim())
        ? String(requestedThreadType).toLowerCase().trim()
        : undefined;

    let resolvedRecipientId = rawTarget;
    let resolvedRecipientEmail = recipientEmail ? String(recipientEmail).trim().toLowerCase() : '';
    if (!resolvedRecipientEmail && resolvedRecipientId.includes('@')) {
      resolvedRecipientEmail = resolvedRecipientId.toLowerCase();
    }

    let senderProfileName = senderName ? String(senderName).trim() : '';

    if (sb) {
      try {
        if (!senderProfileName) {
          const { data: senderProf } = await sb
            .from('profiles')
            .select('full_name, console_handle')
            .eq('id', authUser.id)
            .maybeSingle();
          if (senderProf) {
            senderProfileName = senderProf.full_name || senderProf.console_handle || '';
          }
        }

        if ((!resolvedRecipientId || resolvedRecipientId.includes('@')) && resolvedRecipientEmail) {
          const { data: recProf } = await sb
            .from('profiles')
            .select('id, email')
            .eq('email', resolvedRecipientEmail)
            .maybeSingle();
          if (recProf?.id) {
            resolvedRecipientId = recProf.id;
          }
        } else if (resolvedRecipientId && !resolvedRecipientEmail) {
          const { data: recProf } = await sb
            .from('profiles')
            .select('id, email')
            .eq('id', resolvedRecipientId)
            .maybeSingle();
          if (recProf?.email) {
            resolvedRecipientEmail = String(recProf.email).trim().toLowerCase();
          }
        }
      } catch (_) {}
    }

    const isSameUserTarget = Boolean(
      (resolvedRecipientId &&
        (resolvedRecipientId.toLowerCase() === verifiedSenderId.toLowerCase() ||
          resolvedRecipientId.toLowerCase() === authUser.id.toLowerCase())) ||
        (resolvedRecipientEmail &&
          authUser.email &&
          resolvedRecipientEmail === authUser.email.toLowerCase())
    );

    const rawRecWs = String(requestedRecipientWorkspaceType || '').toLowerCase().trim();
    const hasRecipientScope = Boolean(
      rawRecWs ||
        requestedRecipientEntityId ||
        requestedRecipientBandId ||
        requestedRecipientPromoterId
    );

    let verifiedRecipientWorkspaceType: string | undefined;
    let verifiedRecipientEntityId: string | null = null;
    let verifiedRecipientBandId: string | null = null;
    let verifiedRecipientPromoterId: string | null = null;

    if (hasRecipientScope) {
      if (rawRecWs && VALID_INBOX_WORKSPACES.has(rawRecWs)) {
        verifiedRecipientWorkspaceType = rawRecWs;
      } else if (requestedRecipientBandId) {
        verifiedRecipientWorkspaceType = 'band';
      } else if (requestedRecipientPromoterId) {
        verifiedRecipientWorkspaceType = 'promoter';
      } else {
        verifiedRecipientWorkspaceType = 'personal';
      }

      if (verifiedRecipientWorkspaceType === 'band') {
        const candidateRecBand = String(requestedRecipientBandId || requestedRecipientEntityId || '').trim();
        if (candidateRecBand) {
          if (isSameUserTarget && !hasAnyOwnershipMatch(authUser, ownedIds, [candidateRecBand])) {
            return res.status(403).json({
              error: 'Cannot route an internal workspace message to a band you do not own',
            });
          }
          verifiedRecipientBandId = candidateRecBand;
          verifiedRecipientEntityId = candidateRecBand;
        }
      } else if (verifiedRecipientWorkspaceType === 'promoter') {
        const candidateRecPromoter = String(
          requestedRecipientPromoterId || requestedRecipientEntityId || resolvedRecipientId || authUser.id
        ).trim();
        if (
          isSameUserTarget &&
          candidateRecPromoter &&
          !hasAnyOwnershipMatch(authUser, ownedIds, [candidateRecPromoter])
        ) {
          return res.status(403).json({
            error: 'Cannot route an internal workspace message to an unowned promoter scope',
          });
        }
        verifiedRecipientPromoterId = candidateRecPromoter || null;
        verifiedRecipientEntityId = candidateRecPromoter || null;
      } else {
        verifiedRecipientEntityId = resolvedRecipientId || authUser.id;
      }
    }

    if (isSameUserTarget) {
      if (!hasRecipientScope || !verifiedRecipientWorkspaceType) {
        return res.status(400).json({
          error: 'Select a distinct target workspace to message between your own workspaces.',
        });
      }
      const senderKey = canonicalizeServerScopeKey(
        normalizedWorkspaceType,
        verifiedSenderEntityId,
        authUser.id
      );
      const recipientKey = canonicalizeServerScopeKey(
        verifiedRecipientWorkspaceType,
        verifiedRecipientEntityId,
        resolvedRecipientId || authUser.id
      );
      if (senderKey === recipientKey) {
        return res.status(400).json({
          error: 'Cannot send a direct message to the exact same active workspace.',
        });
      }
    }

    // Enforce bidirectional block checks in public.blocks before inserting DM
    if (sb && !isSameUserTarget && resolvedRecipientId) {
      const blockedSet = await getBlockedUserIdsForSender(
        sb,
        [verifiedSenderId, authUser.id],
        [resolvedRecipientId]
      );
      if (blockedSet.has(resolvedRecipientId.trim().toLowerCase())) {
        return res.status(403).json({
          error: 'Message blocked: you cannot message this user.',
        });
      }
    }

    // Evaluate recipient's restricted list & gatekeeper setting so alerts are deferred for restricted/request DMs
    let recipientDeliveryGate = { isRestricted: false, isColdRequest: false };
    if (sb && !isSameUserTarget && resolvedRecipientId) {
      recipientDeliveryGate = await evaluateRecipientRequestOrRestricted(
        sb,
        [verifiedSenderId, authUser.id],
        resolvedRecipientId,
        {
          workspaceType: normalizedWorkspaceType,
          verifiedBandId,
        }
      );
    }

    const displaySender =
      senderProfileName ||
      authUser.userMetadata?.full_name ||
      authUser.userMetadata?.name ||
      authUser.email?.split('@')[0] ||
      'Nexus Contact';
    const safeSenderAvatar = sanitizeServerAvatarUrl(senderAvatar);
    const safeRecipientAvatar = sanitizeServerAvatarUrl(requestedRecipientAvatar);
    const cleanRecipientName = requestedRecipientName
      ? String(requestedRecipientName).trim().slice(0, 120)
      : undefined;

    let cleanMessageBody = String(previewText || '').trim();
    if (!cleanMessageBody) {
      if (rawText.startsWith('[[NX_RICH_V1]]')) {
        try {
          const parsedRich = JSON.parse(rawText.slice('[[NX_RICH_V1]]'.length));
          cleanMessageBody =
            parsedRich?.text?.trim() ||
            (parsedRich?.reactionUpdate?.emoji
              ? `Reacted ${parsedRich.reactionUpdate.emoji}`
              : parsedRich?.audioCard?.title
                ? `🎵 ${parsedRich.audioCard.title}`
                : parsedRich?.offerCard?.title
                  ? `📋 ${parsedRich.offerCard.title}`
                  : parsedRich?.attachment?.name
                    ? `📎 ${parsedRich.attachment.name}`
                    : 'New rich message');
        } catch {
          cleanMessageBody = 'New message';
        }
      } else {
        cleanMessageBody = rawText || 'Sent an attachment';
      }
    }

    const dualEndpointFields = hasRecipientScope
      ? {
          senderWorkspaceType: normalizedWorkspaceType,
          senderEntityId: verifiedSenderEntityId,
          senderBandId: verifiedBandId,
          senderPromoterId: verifiedPromoterId,
          recipientWorkspaceType: verifiedRecipientWorkspaceType,
          recipientEntityId: verifiedRecipientEntityId,
          recipientBandId: verifiedRecipientBandId,
          recipientPromoterId: verifiedRecipientPromoterId,
          recipientName: cleanRecipientName,
          recipientAvatar: safeRecipientAvatar,
        }
      : {
          senderWorkspaceType: normalizedWorkspaceType,
          senderEntityId: verifiedSenderEntityId,
          senderBandId: verifiedBandId,
          senderPromoterId: verifiedPromoterId,
        };

    let dbMessagePayload = rawText || 'Sent an attachment';
    if (rawText.startsWith('[[NX_RICH_V1]]')) {
      try {
        const parsedRich = JSON.parse(rawText.slice('[[NX_RICH_V1]]'.length));
        const enriched = {
          ...parsedRich,
          mediaUrl: parsedRich.mediaUrl || resolvedMediaUrl || undefined,
          workspaceType: normalizedWorkspaceType,
          bandId: verifiedBandId,
          promoterId: verifiedPromoterId,
          threadType: normalizedThreadType || parsedRich.threadType || undefined,
          senderName: parsedRich.senderName || displaySender,
          senderAvatar:
            sanitizeServerAvatarUrl(parsedRich.senderAvatar) || safeSenderAvatar || undefined,
          ...dualEndpointFields,
        };
        dbMessagePayload = `[[NX_RICH_V1]]${JSON.stringify(enriched)}`;
      } catch {
        dbMessagePayload = rawText;
      }
    } else if (
      resolvedMediaUrl ||
      verifiedBandId ||
      verifiedPromoterId ||
      normalizedThreadType ||
      hasRecipientScope ||
      (normalizedWorkspaceType && normalizedWorkspaceType !== 'personal')
    ) {
      dbMessagePayload = `[[NX_RICH_V1]]${JSON.stringify({
        v: 1,
        text: rawText || '',
        mediaUrl: resolvedMediaUrl || undefined,
        workspaceType: normalizedWorkspaceType,
        bandId: verifiedBandId,
        promoterId: verifiedPromoterId,
        threadType: normalizedThreadType,
        senderName: displaySender,
        senderAvatar: safeSenderAvatar,
        ...dualEndpointFields,
      })}`;
    }

    const nowIso = new Date().toISOString();

    let insertedChat: any = {
      id: `dm_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`,
      sender_id: verifiedSenderId,
      receiver_id: resolvedRecipientId || resolvedRecipientEmail,
      recipient_id: resolvedRecipientId || resolvedRecipientEmail,
      message: dbMessagePayload,
      content: dbMessagePayload,
      is_read: false,
      created_at: nowIso,
    };

    if (sb) {
      const insertPayload: Record<string, any> = {
        sender_id: verifiedSenderId,
        receiver_id: resolvedRecipientId || resolvedRecipientEmail,
        recipient_id: resolvedRecipientId || resolvedRecipientEmail,
        message: dbMessagePayload,
        content: dbMessagePayload,
        is_read: false,
        created_at: nowIso,
      };

      const { data: chatRow, error: chatErr } = await sb
        .from('nexus_chats')
        .insert([insertPayload])
        .select()
        .maybeSingle();

      if (!chatErr && chatRow) {
        insertedChat = chatRow;
      } else if (chatErr) {
        console.warn('[SOCIAL DM] Supabase nexus_chats insert notice:', chatErr.message);
        return res.status(502).json({
          success: false,
          error: chatErr.message || 'Failed to save message to database',
        });
      }

      const isReactionOnly =
        dbMessagePayload.startsWith('[[NX_RICH_V1]]') &&
        dbMessagePayload.includes('"reactionUpdate"');

      const recipientTarget = resolvedRecipientId || resolvedRecipientEmail;
      if (
        !isReactionOnly &&
        !isSameUserTarget &&
        !recipientDeliveryGate.isRestricted &&
        !recipientDeliveryGate.isColdRequest &&
        recipientTarget &&
        recipientTarget !== verifiedSenderId &&
        recipientTarget !== authUser.id
      ) {
        try {
          await sb.from('nexus_notifications').insert([
            {
              id:
                typeof crypto !== 'undefined' && crypto.randomUUID
                  ? crypto.randomUUID()
                  : `notif_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`,
              user_id: recipientTarget,
              actor_id: verifiedSenderId,
              title: '💬 NEW MESSAGE',
              message: `New message from ${displaySender}: "${cleanMessageBody.slice(0, 60)}"`,
              content: cleanMessageBody,
              category: 'CHAT',
              type: 'direct_message',
              is_read: false,
              read: false,
              created_at: nowIso,
            },
          ]);
        } catch (_) {}
      }
    }

    let pushResult = {
      success: true,
      delivered: 0,
      failed: 0,
      fcmDelivered: 0,
      fcmSkipped: 0,
      webPushDelivered: 0,
      deactivatedCount: 0,
      deactivatedTokens: [] as string[],
    };

    const isReactionOnlyPush =
      dbMessagePayload.startsWith('[[NX_RICH_V1]]') &&
      dbMessagePayload.includes('"reactionUpdate"');

    const recipientTarget = resolvedRecipientId || resolvedRecipientEmail;
    if (
      !isReactionOnlyPush &&
      !isSameUserTarget &&
      !recipientDeliveryGate.isRestricted &&
      !recipientDeliveryGate.isColdRequest &&
      recipientTarget &&
      recipientTarget !== verifiedSenderId &&
      recipientTarget !== authUser.id
    ) {
      const dmThreadKeys = [
        verifiedSenderId,
        authUser.id,
        normalizedWorkspaceType === 'band' && verifiedBandId
          ? `ws::band::${verifiedBandId}::${verifiedSenderId}`
          : '',
        normalizedWorkspaceType === 'promoter' && verifiedPromoterId
          ? `ws::promoter::${verifiedPromoterId}::${verifiedSenderId}`
          : '',
      ].filter(Boolean);

      const mutedRecipients = resolvedRecipientId
        ? await getMutedRecipientIdsForThread(sb, [resolvedRecipientId], dmThreadKeys)
        : new Set<string>();
      const isRecipientMuted =
        Boolean(resolvedRecipientId) &&
        mutedRecipients.has(resolvedRecipientId.trim().toLowerCase());

      if (!isRecipientMuted) {
        const dmPreview = cleanMessageBody.slice(0, 120);
        const dmThreadId = verifiedSenderId;
        pushResult = await dispatchPushToUsers({
          userIds: resolvedRecipientId ? [resolvedRecipientId] : [],
          userEmails: resolvedRecipientEmail ? [resolvedRecipientEmail] : [],
          excludeUserId: verifiedSenderId,
          excludeUserEmail: authUser.email,
          title: `💬 Direct Message from ${displaySender}`,
          body: dmPreview,
          tag: `nexus-dm-${dmThreadId}`,
          data: {
            type: 'dm',
            targetId: String(insertedChat?.id || verifiedSenderId),
            route: '/messages',
            targetTab: 'messages',
            category: 'direct_messages',
            priority: 'P1',
            senderId: verifiedSenderId,
            senderName: displaySender,
            senderAvatar: safeSenderAvatar || '',
            threadId: dmThreadId,
            groupId: '',
            workspaceType: normalizedWorkspaceType,
            bandId: verifiedBandId || '',
            promoterId: verifiedPromoterId || '',
            recipientWorkspaceType: verifiedRecipientWorkspaceType || 'personal',
            recipientEntityId: verifiedRecipientEntityId || resolvedRecipientId || '',
            previewText: dmPreview,
            messageId: String(insertedChat?.id || ''),
          },
        });
      }
    }

    return res.json({
      success: true,
      message: insertedChat,
      pushResult,
    });
  } catch (err: any) {
    console.error('[SOCIAL DM ERROR]', err);
    return res.status(500).json({ error: err.message || 'Failed to create direct message' });
  }
}

async function handleCreateGroupMessage(req: express.Request, res: express.Response) {
  try {
    const authUser = req.authUser!;
    const usesServiceRole = Boolean(process.env.SUPABASE_SERVICE_ROLE_KEY);
    const sb = getSupabaseService(req.headers.authorization);
    const ownedIds = await getUserOwnedEntityIds(sb, authUser);

    const {
      groupId,
      groupName,
      recipientIds,
      encodedPayload,
      previewText,
      senderId: requestedSenderId,
      senderName,
      senderAvatar: requestedSenderAvatar,
      bandId: requestedBandId,
      promoterId: requestedPromoterId,
      workspaceType: requestedWorkspaceType,
      recipientWorkspaceType: requestedRecipientWorkspaceType,
      recipientEntityId: requestedRecipientEntityId,
    } = req.body || {};

    const targets: string[] = Array.isArray(recipientIds)
      ? Array.from(new Set(recipientIds.map((id: any) => String(id || '').trim()).filter(Boolean)))
      : [];

    if (!groupId || targets.length === 0 || !encodedPayload) {
      return res.status(400).json({ error: 'groupId, recipientIds, and encodedPayload are required' });
    }
    const payloadStr = String(encodedPayload);
    if (payloadStr.includes('data:image/') || payloadStr.includes('data:audio/')) {
      return res.status(400).json({
        error: 'Inline base64 images or audio are not allowed in nexus_chats. Upload to Supabase Storage first.',
      });
    }

    const verifiedSenderId =
      usesServiceRole &&
      requestedSenderId &&
      hasAnyOwnershipMatch(authUser, ownedIds, [String(requestedSenderId)])
        ? String(requestedSenderId)
        : authUser.id;

    const verifiedBandId =
      requestedBandId && hasAnyOwnershipMatch(authUser, ownedIds, [String(requestedBandId)])
        ? String(requestedBandId).trim()
        : null;
    const verifiedPromoterId =
      requestedPromoterId && hasAnyOwnershipMatch(authUser, ownedIds, [String(requestedPromoterId)])
        ? String(requestedPromoterId).trim()
        : null;
    const normalizedWorkspaceType = normalizeServerWorkspaceType(
      requestedWorkspaceType,
      verifiedBandId,
      verifiedPromoterId
    );
    const safeGroupSenderAvatar = sanitizeServerAvatarUrl(requestedSenderAvatar);

    const displaySender =
      (senderName && String(senderName).trim()) ||
      authUser.userMetadata?.full_name ||
      authUser.userMetadata?.name ||
      authUser.email?.split('@')[0] ||
      'Nexus Member';

    const cleanTargets = targets.filter((id) => id !== verifiedSenderId && id !== authUser.id);
    if (cleanTargets.length === 0) {
      return res.status(400).json({ error: 'At least one other valid recipient is required.' });
    }
    if (cleanTargets.length > 25) {
      return res.status(400).json({
        error: 'Group messages are limited to a maximum of 25 recipients per dispatch.',
      });
    }

    const cleanGroupId = String(groupId).trim().slice(0, 128);
    if (sb && !authUser.isAdmin) {
      try {
        const escapedGroupNeedle = cleanGroupId.replace(/[%_\\]/g, '\\$&');
        const { data: existingGroupRows, error: membershipLookupErr } = await sb
          .from('nexus_chats')
          .select('sender_id, receiver_id, recipient_id')
          .ilike('message', `%"groupId":"${escapedGroupNeedle}"%`)
          .order('created_at', { ascending: false })
          .limit(200);

        if (membershipLookupErr) {
          console.error('[SOCIAL GROUP DM] Group membership check failed:', membershipLookupErr.message);
          return res.status(503).json({
            error: 'Unable to verify group membership right now. Please try again.',
          });
        }

        if (Array.isArray(existingGroupRows) && existingGroupRows.length > 0) {
          const participantIds = new Set<string>();
          existingGroupRows.forEach((row: any) => {
            if (row?.sender_id) participantIds.add(String(row.sender_id));
            if (row?.receiver_id) participantIds.add(String(row.receiver_id));
            if (row?.recipient_id) participantIds.add(String(row.recipient_id));
          });
          const isMember =
            hasAnyOwnershipMatch(authUser, ownedIds, Array.from(participantIds));
          if (!isMember) {
            return res.status(403).json({
              error: 'Forbidden: You are not a member of this group chat thread.',
            });
          }
        }
      } catch (membershipEx: any) {
        console.error('[SOCIAL GROUP DM] Exception verifying group membership:', membershipEx?.message || membershipEx);
        return res.status(503).json({
          error: 'Unable to verify group membership right now. Please try again.',
        });
      }
    }

    // Filter out blocked recipients (bidirectional) before fan-out insert & push
    const blockedGroupRecipients = sb
      ? await getBlockedUserIdsForSender(sb, [verifiedSenderId, authUser.id], cleanTargets)
      : new Set<string>();
    const deliverableTargets = cleanTargets.filter(
      (id) => !blockedGroupRecipients.has(id.trim().toLowerCase())
    );
    if (deliverableTargets.length === 0) {
      return res.status(403).json({
        error: 'Message blocked: cannot deliver to blocked recipient(s).',
      });
    }

    let safeEncodedPayload = payloadStr;
    if (payloadStr.startsWith('[[NX_GROUP_V1]]')) {
      try {
        const parsedGrp = JSON.parse(payloadStr.slice('[[NX_GROUP_V1]]'.length));
        safeEncodedPayload = `[[NX_GROUP_V1]]${JSON.stringify({
          ...parsedGrp,
          bandId: verifiedBandId,
          promoterId: verifiedPromoterId,
          workspaceType: normalizedWorkspaceType,
        })}`;
      } catch {
        safeEncodedPayload = payloadStr;
      }
    }

    const nowIso = new Date().toISOString();
    let insertedRows: any[] = [];

    if (sb && deliverableTargets.length > 0) {
      const chatRows = deliverableTargets.map((targetId) => ({
        sender_id: verifiedSenderId,
        receiver_id: targetId,
        recipient_id: targetId,
        message: safeEncodedPayload,
        content: safeEncodedPayload,
        is_read: false,
        created_at: nowIso,
      }));

      const { data: dbRows, error: dbErr } = await sb
        .from('nexus_chats')
        .insert(chatRows)
        .select();

      if (!dbErr && Array.isArray(dbRows)) {
        insertedRows = dbRows;
      } else if (dbErr) {
        console.warn('[SOCIAL GROUP DM] Supabase nexus_chats batch insert notice:', dbErr.message);
        return res.status(502).json({
          success: false,
          error: dbErr.message || 'Failed to save group message to database',
        });
      }

      const isReactionOnlyGroup = safeEncodedPayload.includes('"reactionUpdate"');
      const snippet = String(previewText || 'Sent a group message').slice(0, 80);
      const safeGroupTitle = String(groupName || 'Group Thread').slice(0, 50);

      if (!isReactionOnlyGroup) {
        try {
          await sb.from('nexus_notifications').insert(
            deliverableTargets.map((targetId) => ({
              id:
                typeof crypto !== 'undefined' && crypto.randomUUID
                  ? crypto.randomUUID()
                  : `notif_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`,
              user_id: targetId,
              actor_id: verifiedSenderId,
              title: `💬 ${safeGroupTitle}`,
              message: `${displaySender}: "${snippet}"`,
              content: snippet,
              category: 'CHAT',
              type: 'group_message',
              is_read: false,
              read: false,
              created_at: nowIso,
            }))
          );
        } catch (_) {}
      }
    }

    const snippet = String(previewText || 'Sent a group message').slice(0, 120);
    const safeGroupTitle = String(groupName || 'Group Thread').slice(0, 50);
    const isReactionOnlyGroupPush = safeEncodedPayload.includes('"reactionUpdate"');
    const normalizedGroupRecWorkspace = requestedRecipientWorkspaceType
      ? normalizeServerWorkspaceType(requestedRecipientWorkspaceType, null, null)
      : normalizedWorkspaceType;

    // Exclude recipients who muted this group thread from push dispatch
    const mutedGroupRecipients =
      !isReactionOnlyGroupPush && deliverableTargets.length > 0
        ? await getMutedRecipientIdsForThread(sb, deliverableTargets, [cleanGroupId])
        : new Set<string>();
    const pushTargets = deliverableTargets.filter(
      (id) => !mutedGroupRecipients.has(id.trim().toLowerCase())
    );

    const pushResult =
      !isReactionOnlyGroupPush && pushTargets.length > 0
        ? await dispatchPushToUsers({
            userIds: pushTargets,
            excludeUserId: verifiedSenderId,
            excludeUserEmail: authUser.email,
            title: `💬 ${safeGroupTitle}`,
            body: `${displaySender}: ${snippet}`,
            tag: `nexus-group-${cleanGroupId}`,
            data: {
              type: 'dm',
              targetId: cleanGroupId,
              threadId: cleanGroupId,
              groupId: cleanGroupId,
              groupName: safeGroupTitle,
              route: '/messages',
              targetTab: 'messages',
              category: 'direct_messages',
              priority: 'P1',
              senderId: verifiedSenderId,
              senderName: displaySender,
              senderAvatar: safeGroupSenderAvatar || '',
              workspaceType: normalizedWorkspaceType,
              bandId: verifiedBandId || '',
              promoterId: verifiedPromoterId || '',
              recipientWorkspaceType: normalizedGroupRecWorkspace,
              recipientEntityId: requestedRecipientEntityId
                ? String(requestedRecipientEntityId).trim().slice(0, 128)
                : verifiedBandId || verifiedPromoterId || '',
              previewText: snippet,
              messageId: String(insertedRows[0]?.id || ''),
            },
          })
        : {
            success: true,
            delivered: 0,
            failed: 0,
            fcmDelivered: 0,
            fcmSkipped: 0,
            webPushDelivered: 0,
            deactivatedCount: 0,
            deactivatedTokens: [] as string[],
          };

    return res.json({
      success: true,
      insertedCount: insertedRows.length,
      messages: insertedRows,
      pushResult,
    });
  } catch (err: any) {
    console.error('[SOCIAL GROUP DM ERROR]', err);
    return res.status(500).json({ error: err.message || 'Failed to send group message' });
  }
}

socialRouter.post('/api/social/dm', requireAuth, apiMutationLimiter, express.json(), handleCreateDirectMessage);
socialRouter.post('/api/dm', requireAuth, apiMutationLimiter, express.json(), handleCreateDirectMessage);
socialRouter.post('/api/social/group-dm', requireAuth, apiMutationLimiter, express.json(), handleCreateGroupMessage);

