import { getSupabase } from '../../../supabase';
import { executeSanitizedProfileUpsert } from '../../../services/profileService';

export const generateUUID = (): string => {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return 'f' + Date.now().toString(16) + '-4000-8000-8000-' + Math.floor(Math.random() * 1e12).toString(16).padStart(12, '0');
};

export const getPersistentUserUuid = (requestedId?: string | null, postAuthor?: any): string => {
  const uuidRegex = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  
  if (requestedId && uuidRegex.test(requestedId)) {
    return requestedId;
  }

  // Look in localStorage for a saved persistent UUID specifically for this session/user
  const authorIdentifier = postAuthor?.name || postAuthor?.email || requestedId || 'active_user';
  const storageKey = `nexus_user_uuid_${authorIdentifier.toLowerCase().replace(/\s+/g, '_')}`;
  const saved = localStorage.getItem(storageKey);
  if (saved && uuidRegex.test(saved)) {
    return saved;
  }

  const globalSaved = localStorage.getItem('nexus_active_user_uuid');
  if (globalSaved && uuidRegex.test(globalSaved)) {
    return globalSaved;
  }

  const newUuid = generateUUID();
  try {
    localStorage.setItem(storageKey, newUuid);
    localStorage.setItem('nexus_active_user_uuid', newUuid);
  } catch (e) {}

  return newUuid;
};

export const resolveActiveUserId = async (supabase: any): Promise<string | null> => {
  // 1. Try standard Supabase auth session
  try {
    const { data: { session } } = await supabase.auth.getSession();
    if (session?.user?.id) return session.user.id;

    const { data: { user } } = await supabase.auth.getUser();
    if (user?.id) return user.id;
  } catch (e) {
    /* ignore session errors */
  }

  // 2. Scan localStorage for known Nexus profile / user storage keys
  const targetKeys = [
    'nexus_user',
    'nexus_profile',
    'nexus_active_profile',
    'currentUser',
    'activeProfile',
    'sb-cyjnpuneruonskfzpmqo-auth-token',
    'nexus_core_auth_token'
  ];

  for (const key of targetKeys) {
    const item = localStorage.getItem(key);
    if (!item) continue;
    try {
      const parsed = JSON.parse(item);
      const possibleId =
        parsed?.id ||
        parsed?.user?.id ||
        parsed?.profile?.id ||
        parsed?.currentSession?.user?.id;

      if (possibleId && typeof possibleId === 'string' && possibleId.length > 10) {
        console.log(`[Profile Resolver] Found active ID from localStorage key (${key}):`, possibleId);
        return possibleId;
      }
    } catch (e) {
      if (item.length > 20) return item;
    }
  }

  // 3. Check current user profile storage key if it contains a verified user ID
  try {
    const coreProfile = localStorage.getItem('nexus_core_user_profile');
    if (coreProfile) {
      const parsed = JSON.parse(coreProfile);
      const uuidRegex = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
      if (parsed?.id && uuidRegex.test(parsed.id)) {
        return parsed.id;
      }
    }
  } catch (_) {}

  return null;
};

export const ensureProfileRowExists = async (
  supabase: any,
  requestedId: string | null,
  postAuthor?: any
): Promise<string | null> => {
  if (!supabase) return null;

  const uuidRegex = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

  // 1. If requestedId is provided and exists in DB, return it
  if (requestedId && uuidRegex.test(requestedId)) {
    try {
      const { data: existing } = await supabase
        .from('profiles')
        .select('id')
        .eq('id', requestedId)
        .maybeSingle();

      if (existing?.id) return existing.id;
    } catch (err) {
      console.warn('[ensureProfileRowExists] Check error:', err);
    }
  }

  // 2. Try auth session user ID
  try {
    const { data: { session } } = await supabase.auth.getSession();
    if (session?.user?.id) {
      const authId = session.user.id;
      const roleStr = String(postAuthor?.role || '').toLowerCase();
      const accountType = (roleStr.includes('fan') || roleStr.includes('user') || !roleStr) ? 'fan' : 'industry pro';
      const stub = {
        id: authId,
        full_name: postAuthor?.name || session.user.user_metadata?.full_name || session.user.email || 'Nexus Member',
        name: postAuthor?.name || session.user.user_metadata?.full_name || 'Nexus Member',
        email: session.user.email || '',
        account_type: accountType,
        role: postAuthor?.role || 'Fan Listener',
        avatar_url: postAuthor?.avatar || '',
        updated_at: new Date().toISOString()
      };
      const { error: authUpsertErr } = await executeSanitizedProfileUpsert(supabase, stub);
      if (!authUpsertErr) return authId;
    }
  } catch (err) {
    /* ignore */
  }

  // 3. Resolve or generate a persistent UUID specifically for THIS user/session
  const targetUuid = getPersistentUserUuid(requestedId, postAuthor);

  try {
    const roleStr = String(postAuthor?.role || '').toLowerCase();
    const accountType = (roleStr.includes('fan') || roleStr.includes('user') || !roleStr) ? 'fan' : 'industry pro';
    const stub = {
      id: targetUuid,
      full_name: postAuthor?.name || 'Nexus Member',
      name: postAuthor?.name || 'Nexus Member',
      account_type: accountType,
      role: postAuthor?.role || 'Fan Listener',
      avatar_url: postAuthor?.avatar || '',
      updated_at: new Date().toISOString()
    };

    const { error: upsertErr } = await executeSanitizedProfileUpsert(supabase, stub);

    if (!upsertErr) {
      console.log('[ensureProfileRowExists] Upserted profile stub for user UUID:', targetUuid);
      return targetUuid;
    } else {
      console.warn('[ensureProfileRowExists] Stub upsert warning:', upsertErr.message);
    }
  } catch (err) {
    console.warn('[ensureProfileRowExists] Stub upsert exception:', err);
  }

  return targetUuid;
};

export function extractYouTubeId(urlOrText: string | undefined | null): string | undefined {
  if (!urlOrText || typeof urlOrText !== 'string') return undefined;
  const str = urlOrText.trim();
  if (/^[a-zA-Z0-9_-]{11}$/.test(str)) {
    return str;
  }
  const regExp = /(?:youtu\.be\/|youtube\.com\/(?:embed\/|v\/|watch\?v=|watch\?.+&v=))([\w-]{11})/i;
  const match = str.match(regExp);
  return (match && match[1] && match[1].length === 11) ? match[1] : undefined;
}

export const syncPostToSupabase = async (post: any, directUserId?: string): Promise<string | null> => {
  const supabase = getSupabase();
  if (!supabase) return null;

  try {
    const contentText = post.content || post.text || ' ';

    // Reliable YouTube ID and URL extraction
    const ytId =
      post.youtubeId ||
      post.youtube_id ||
      extractYouTubeId(post.youtubeUrl || post.youtube_url || post.mediaUrl || post.media_url || post.image || contentText);

    const ytUrl =
      post.youtubeUrl ||
      post.youtube_url ||
      (ytId ? `https://www.youtube.com/watch?v=${ytId}` : null);

    const stripDataUri = (val: any): string | null => {
      if (typeof val !== 'string') return null;
      const trimmed = val.trim();
      if (!trimmed || trimmed.toLowerCase().startsWith('data:')) return null;
      return trimmed;
    };

    const tapeAudio = stripDataUri(post.tapeData?.audioUrl || post.tapeData?.audio_url || post.tapeData?.audio);
    const songAudio = stripDataUri(post.songData?.audioUrl || post.songData?.audio_url || post.songData?.coverArt);
    const directAudio = stripDataUri(post.audioUrl || post.audio_url);
    const attachmentUrl = stripDataUri(
      Array.isArray(post.attachments) && post.attachments.length > 0
        ? (typeof post.attachments[0] === 'string' ? post.attachments[0] : post.attachments[0]?.url)
        : (post.attachment || post.attachment_url || null)
    );

    const flyerUrl = stripDataUri(post.eventData?.flyerUrl);
    const merchUrl = stripDataUri(post.merchData?.imageUrl);

    const safePostImages = Array.isArray(post.images)
      ? post.images.map(stripDataUri).filter((u: string | null): u is string => Boolean(u))
      : [];

    // Extract media URL reliably across images, video links, audio files, and attachments (never allow data: URIs)
    const mediaUrl =
      stripDataUri(post.mediaUrl) ||
      stripDataUri(post.image) ||
      stripDataUri(post.media_url) ||
      stripDataUri(post.image_url) ||
      (safePostImages.length > 0 ? safePostImages[0] : null) ||
      flyerUrl ||
      merchUrl ||
      ytUrl ||
      tapeAudio ||
      songAudio ||
      directAudio ||
      attachmentUrl ||
      null;

    const imagesArray = safePostImages.length > 0
      ? safePostImages
      : (mediaUrl ? [mediaUrl] : []);

    // Resolve profile ID specifically tied to this user
    const rawUserId = directUserId || post?.author?.id || post?.author?.profile_id || post?.profile_id || (await resolveActiveUserId(supabase));
    const userId = await ensureProfileRowExists(supabase, rawUserId, post?.author);

    if (!userId) {
      console.warn('[syncPostToSupabase] Skipped: Could not resolve active profile_id.');
      return null;
    }

    // Ensure a valid UUID is used for the post ID
    const uuidRegex = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
    const postUuid = (post.id && uuidRegex.test(post.id)) ? post.id : generateUUID();

    const workspaceType = post.workspace_type || post.workspaceType || post.author?.workspace_type || post.author?.workspaceType || post.author?.portalRole || post.portalRole || post.account_type || 'social';
    const resolvedBandId =
      post.band_id ||
      post.bandId ||
      post.author?.band_id ||
      (String(workspaceType).toLowerCase() === 'band' ? post.author?.id : null) ||
      null;

    // Clean author object - never store client-relative isYou or base64 data URIs in the remote database
    const cleanAuthor = { ...(post.author || {}) };
    delete cleanAuthor.isYou;
    if (typeof cleanAuthor.avatar === 'string' && cleanAuthor.avatar.trim().toLowerCase().startsWith('data:')) {
      delete cleanAuthor.avatar;
    }
    if (typeof cleanAuthor.avatar_url === 'string' && cleanAuthor.avatar_url.trim().toLowerCase().startsWith('data:')) {
      delete cleanAuthor.avatar_url;
    }

    const sanitizedEventData = post.eventData
      ? {
          ...post.eventData,
          flyerUrl: stripDataUri(post.eventData.flyerUrl) || undefined,
        }
      : post.eventData;

    const sanitizedMerchData = post.merchData
      ? {
          ...post.merchData,
          imageUrl: stripDataUri(post.merchData.imageUrl) || undefined,
        }
      : post.merchData;

    const normalizedPost: any = {
      ...post,
      id: postUuid,
      content: contentText,
      youtubeId: ytId || post.youtubeId,
      youtube_id: ytId || post.youtube_id,
      youtubeUrl: ytUrl || post.youtubeUrl,
      youtube_url: ytUrl || post.youtube_url,
      bandcampUrl: post.bandcampUrl || post.bandcamp_url || (mediaUrl && mediaUrl.includes('bandcamp.com') ? mediaUrl : undefined),
      bandcamp_url: post.bandcampUrl || post.bandcamp_url || (mediaUrl && mediaUrl.includes('bandcamp.com') ? mediaUrl : undefined),
      bandcampData: post.bandcampData || post.bandcamp_data,
      bandcamp_data: post.bandcampData || post.bandcamp_data,
      mediaUrl: mediaUrl,
      media_url: mediaUrl,
      image: stripDataUri(post.image) || mediaUrl,
      image_url: stripDataUri(post.image_url) || mediaUrl || undefined,
      images: imagesArray,
      workspace_type: workspaceType,
      workspaceType: workspaceType,
      ...(resolvedBandId ? { band_id: resolvedBandId } : {}),
      tapeData: post.tapeData || post.tape_data,
      songData: post.songData || post.song_data || post.attached_song,
      albumData: post.albumData || post.album_data,
      pollData: post.pollData,
      merchData: sanitizedMerchData,
      eventData: sanitizedEventData,
      author: {
        ...cleanAuthor,
        ...(resolvedBandId ? { band_id: resolvedBandId } : {}),
        workspace_type: workspaceType,
        workspaceType: workspaceType
      }
    };
    delete normalizedPost.isYou;

    console.log('[syncPostToSupabase] Publishing post UUID:', postUuid, 'for user UUID:', userId, 'workspace:', workspaceType);

    let insertedPostId: string | null = null;

    // Direct table insert/upsert into nexus_posts (with graceful missing-column fallback)
    try {
      const baseRow = {
        id: postUuid,
        profile_id: userId,
        content: post.content || post.text || ' ',
        media_url: mediaUrl,
        data: normalizedPost,
        created_at: post.created_at || new Date().toISOString()
      };
      const extendedRow: Record<string, any> = {
        ...baseRow,
        workspace_type: workspaceType,
        ...(resolvedBandId ? { band_id: resolvedBandId } : {}),
      };

      let { data: dbData, error: dbErr } = await supabase
        .from('nexus_posts')
        .upsert([extendedRow], { onConflict: 'id' })
        .select('id')
        .maybeSingle();

      if (dbErr && resolvedBandId) {
        const retryWithoutBand = await supabase
          .from('nexus_posts')
          .upsert([{ ...baseRow, workspace_type: workspaceType }], { onConflict: 'id' })
          .select('id')
          .maybeSingle();
        dbData = retryWithoutBand.data;
        dbErr = retryWithoutBand.error;
      }

      if (!dbErr && dbData?.id) {
        insertedPostId = dbData.id;
      } else if (dbErr) {
        const { data: fallbackData, error: fallbackErr } = await supabase
          .from('nexus_posts')
          .upsert([baseRow], { onConflict: 'id' })
          .select('id')
          .maybeSingle();

        if (!fallbackErr && fallbackData?.id) {
          insertedPostId = fallbackData.id;
        }
      }
    } catch (dbEx) {
      console.warn('[syncPostToSupabase] Direct insert note:', dbEx);
    }

    // RPC fallback if direct insert didn't return an ID
    if (!insertedPostId) {
      const { data, error } = await supabase.rpc('publish_post_direct', {
        p_content: post.content || post.text || ' ',
        p_media_url: mediaUrl,
        p_profile_id: userId
      });

      if (!error && data) {
        insertedPostId = typeof data === 'string' ? data : (data?.id || postUuid);
      }
    }

    const finalPostId = insertedPostId || postUuid;

    if (post.pollData) {
      try {
        const { data: createdPoll, error: pollErr } = await supabase
          .from('nexus_polls')
          .insert({
            post_id: finalPostId,
            question: post.pollData.question,
            options: post.pollData.options,
            category: post.pollData.variant || 'standard',
            is_unbiased: !post.pollData.isTimed,
            expires_at: post.pollData.expiresAt || null
          })
          .select('id')
          .maybeSingle();

        if (!pollErr && createdPoll?.id) {
          post.pollData.pollId = createdPoll.id;
          normalizedPost.pollData = {
            ...normalizedPost.pollData,
            pollId: createdPoll.id,
          };
          await supabase
            .from('nexus_posts')
            .update({ data: { ...normalizedPost, id: finalPostId } })
            .eq('id', finalPostId);
        }
      } catch (err) {
        console.error('[syncPostToSupabase] Error creating poll:', err);
      }
    }

    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('nexus_post_created', {
        detail: { id: finalPostId, post: { ...normalizedPost, id: finalPostId } }
      }));
    }

    return finalPostId;
  } catch (e) {
    console.warn('[syncPostToSupabase] Unexpected sync exception:', e);
    return null;
  }
};
