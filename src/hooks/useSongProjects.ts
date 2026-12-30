import { useState, useEffect, useCallback, useRef } from 'react';
import { supabase } from '../lib/supabaseClient';
import {
  cachedSupabaseQuery,
  invalidateSupabaseQueryCache,
  DEFAULT_QUERY_TTL_MS,
} from '../lib/supabaseQueryCache';
import { uploadAudioVault, deleteAudioVaultObject } from '../lib/storageManager';
import { validateAudioFileFormat, isUploadSizeLimitError } from '../lib/uploadGuard';
import {
  SongProject,
  ProjectCollaborator,
  StemTrack,
  CollaboratorRole,
  ProjectStatus,
  StemVersion,
  StemCategory,
} from '../types/studio';

export interface UseSongProjectsOptions {
  bandId?: string | null;
  activeBand?: any;
  userProfile?: any;
  activeClearanceLevel?: number;
  onNotify?: (msg: string) => void;
}

const getBandStorageKey = (bandId: string) => `nexus_song_projects_v2_${bandId}`;

export function inferStemCategory(title?: string, role?: string): StemCategory {
  const text = `${title || ''} ${role || ''}`.toLowerCase();
  if (/(drum|kick|snare|perc|hihat|hat|cymbal|tom|beat|overhead|blast)/i.test(text)) return 'drums';
  if (/(vocal|vox|scream|growl|sing|choir|chant|harmony|bgv|spoken)/i.test(text)) return 'vocals';
  if (/(bass|sub|808|low\s*end)/i.test(text)) return 'bass';
  if (/(guitar|gtr|riff|lead|rhythm|solo|chug|acoustic|clean)/i.test(text)) return 'guitars';
  if (/(synth|key|piano|pad|fx|ambient|sample|orchestra|strings|noise|intro|outro)/i.test(text)) return 'synths';
  return 'other';
}

export function resolveStudioActor(userProfile?: any): {
  id: string;
  name: string;
  avatar?: string;
} {
  const id = String(userProfile?.id || userProfile?.user_id || '').trim();
  const rawName = String(
    userProfile?.full_name ||
      userProfile?.legal_name ||
      userProfile?.name ||
      userProfile?.console_handle ||
      userProfile?.handle ||
      userProfile?.username ||
      (userProfile?.email ? String(userProfile.email).split('@')[0] : '') ||
      'Band Member'
  ).trim();
  const avatar =
    userProfile?.personal_avatar_url ||
    userProfile?.profile_avatar ||
    userProfile?.avatar_url ||
    userProfile?.avatar ||
    undefined;
  return {
    id,
    name: rawName || 'Band Member',
    avatar: typeof avatar === 'string' && avatar.trim() ? avatar.trim() : undefined,
  };
}

export function canManageStudioEntity(params: {
  entityCreatedBy?: string | null;
  userProfile?: any;
  activeBand?: any;
  activeClearanceLevel?: number;
}): boolean {
  const { entityCreatedBy, userProfile, activeBand, activeClearanceLevel } = params;
  const uid = String(userProfile?.id || userProfile?.user_id || '').trim().toLowerCase();
  const creatorId = String(entityCreatedBy || '').trim().toLowerCase();

  if (uid && creatorId && uid === creatorId) return true;

  const bandCreatorId = String(
    activeBand?.creator_id || activeBand?.owner_id || activeBand?.user_id || ''
  )
    .trim()
    .toLowerCase();
  if (uid && bandCreatorId && uid === bandCreatorId) return true;

  const roleLower = String(userProfile?.role || userProfile?.band_role_mode || '').toLowerCase();
  if (
    userProfile?.is_admin === true ||
    roleLower.includes('owner') ||
    roleLower.includes('admin') ||
    roleLower.includes('tour manager') ||
    roleLower.includes('founder')
  ) {
    return true;
  }

  if (typeof activeClearanceLevel === 'number' && activeClearanceLevel >= 4) {
    return true;
  }

  // If project has no recorded creator_id (legacy local item within the user's own band workspace)
  if (!creatorId) return true;

  return false;
}

const isValidRemoteAudioUrl = (url?: string | null): boolean => {
  if (!url || typeof url !== 'string') return false;
  const trimmed = url.trim();
  if (!trimmed) return false;
  if (trimmed.startsWith('blob:') || trimmed.includes('cdn.freesound.org')) return false;
  return /^https?:\/\//i.test(trimmed);
};

const sanitizeProject = (raw: any, bandId: string): SongProject => {
  const stems: StemTrack[] = Array.isArray(raw?.stems || raw?.song_stems)
    ? (raw.stems || raw.song_stems).map((s: any) => {
        const rawVersions: any[] = Array.isArray(s?.versions) && s.versions.length > 0
          ? s.versions
          : isValidRemoteAudioUrl(s?.file_url)
            ? [
                {
                  id: 'v1',
                  version_number: 1,
                  file_url: s.file_url,
                  uploaded_by: s.uploaded_by || 'Band Member',
                  uploaded_at: s.created_at,
                },
              ]
            : [];

        const cleanVersions: StemVersion[] = rawVersions
          .filter((v) => isValidRemoteAudioUrl(v?.file_url))
          .map((v, idx) => ({
            id: String(v.id || `v${idx + 1}`),
            version_number: Number(v.version_number) || idx + 1,
            file_url: String(v.file_url).trim(),
            file_name: v.file_name,
            file_size_bytes: typeof v.file_size_bytes === 'number' ? v.file_size_bytes : undefined,
            duration_sec: typeof v.duration_sec === 'number' ? v.duration_sec : undefined,
            uploaded_by: v.uploaded_by && v.uploaded_by !== 'You' ? v.uploaded_by : 'Band Member',
            uploaded_by_id: v.uploaded_by_id,
            uploaded_at: v.uploaded_at || s.created_at,
            notes: v.notes,
          }));

        const selectedId =
          cleanVersions.find((v) => v.id === s?.selected_version_id)?.id ||
          cleanVersions[cleanVersions.length - 1]?.id ||
          '';

        return {
          id: String(s.id),
          project_id: String(raw.id),
          band_id: String(s.band_id || raw.band_id || bandId),
          title: s.title || 'Audio Stem',
          track_type: s.track_type,
          track_role: s.track_role,
          instrument_category:
            s.instrument_category || inferStemCategory(s.title, s.track_role || s.track_type),
          volume: typeof s.volume === 'number' ? s.volume : 85,
          muted: Boolean(s.muted),
          solo: Boolean(s.solo),
          selected_version_id: selectedId,
          versions: cleanVersions,
          comments: Array.isArray(s.comments)
            ? s.comments.map((c: any) => ({
                id: String(c.id || `c-${Date.now()}`),
                timestamp_sec: Number(c.timestamp_sec) || 0,
                user_id: c.user_id,
                user_name: c.user_name && c.user_name !== 'You' ? c.user_name : 'Band Member',
                user_avatar: c.user_avatar,
                comment: String(c.comment || ''),
                created_at: c.created_at || new Date().toISOString(),
              }))
            : [],
          created_by: s.created_by || s.user_id,
          created_at: s.created_at,
        };
      })
    : [];

  const collaborators: ProjectCollaborator[] = Array.isArray(
    raw?.collaborators || raw?.project_collaborators
  )
    ? (raw.collaborators || raw.project_collaborators).map((c: any) => ({
        id: String(c.id),
        project_id: String(raw.id),
        user_id: c.user_id,
        name: c.name || c.handle || 'Collaborator',
        handle: c.handle || '',
        email: c.email || '',
        avatar_url: c.avatar_url || c.avatar,
        access_level: (c.access_level as CollaboratorRole) || 'BAND_MEMBER',
        track_role: c.track_role || 'Contributor',
        joined_at: c.joined_at || c.created_at,
      }))
    : [];

  return {
    id: String(raw.id),
    band_id: String(raw.band_id || bandId),
    title: raw.title || raw.name || 'Untitled Session',
    bpm: Number(raw.bpm) || 120,
    musical_key: raw.musical_key || raw.key || 'D Minor',
    time_signature: raw.time_signature || '4/4',
    status: (String(raw.status || 'IN_PROGRESS').toUpperCase() as ProjectStatus) || 'IN_PROGRESS',
    description: raw.description || '',
    liner_notes: raw.liner_notes || '',
    credits: raw.credits || '',
    created_by: raw.created_by || raw.user_id,
    created_by_name: raw.created_by_name,
    created_at: raw.created_at,
    updated_at: raw.updated_at || raw.created_at,
    collaborators,
    stems,
  };
};

export function useSongProjects(options: UseSongProjectsOptions = {}) {
  const { bandId, activeBand, userProfile, activeClearanceLevel, onNotify } = options;
  const resolvedBandId = String(bandId || activeBand?.id || '').trim();

  const [projects, setProjects] = useState<SongProject[]>([]);
  const [activeProjectId, setActiveProjectId] = useState<string | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);

  const projectsRef = useRef<SongProject[]>([]);
  projectsRef.current = projects;

  const activeBandIdRef = useRef<string>(resolvedBandId);
  activeBandIdRef.current = resolvedBandId;

  const persistLocalCache = useCallback((targetBandId: string, updated: SongProject[]) => {
    if (!targetBandId || typeof window === 'undefined') return;
    try {
      localStorage.setItem(getBandStorageKey(targetBandId), JSON.stringify(updated));
    } catch (e) {
      console.error('[Studio] Error saving band projects cache:', e);
    }
  }, []);

  const readLocalCache = useCallback((targetBandId: string): SongProject[] => {
    if (!targetBandId || typeof window === 'undefined') return [];
    try {
      const saved = localStorage.getItem(getBandStorageKey(targetBandId));
      if (!saved) return [];
      const parsed = JSON.parse(saved);
      if (!Array.isArray(parsed)) return [];
      return parsed
        .filter((p: any) => p && p.id !== 'sp-demo-01' && p.id !== 'sp-demo-02')
        .filter((p: any) => !p.band_id || String(p.band_id) === targetBandId)
        .map((p: any) => sanitizeProject(p, targetBandId));
    } catch {
      return [];
    }
  }, []);

  // Load projects strictly scoped to resolvedBandId via cachedSupabaseQuery (no activeProjectId dep!)
  const fetchProjects = useCallback(
    async (forceRefresh = false) => {
      const currentBandId = resolvedBandId;
      if (!currentBandId) {
        setProjects([]);
        setActiveProjectId(null);
        setLoading(false);
        return;
      }

      setLoading(true);
      setError(null);

      const cacheKey = `studio:projects:${currentBandId}`;
      if (forceRefresh) {
        invalidateSupabaseQueryCache(cacheKey);
      }

      const localFallback = readLocalCache(currentBandId);
      if (localFallback.length > 0 && projectsRef.current.length === 0) {
        setProjects(localFallback);
      }

      try {
        const dbRows = await cachedSupabaseQuery<any[] | null>(
          cacheKey,
          async () => {
            let { data, error: dbErr } = await supabase
              .from('song_projects')
              .select('*, project_collaborators(*), song_stems(*)')
              .eq('band_id', currentBandId)
              .order('created_at', { ascending: false })
              .limit(100);

            // Schema-resilience: if older DB lacks band_id column (42703), filter client-side strictly by band_id/owner
            if (
              dbErr &&
              (dbErr.code === '42703' ||
                dbErr.code === 'PGRST204' ||
                String(dbErr.message || '').toLowerCase().includes('band_id'))
            ) {
              const fallback = await supabase
                .from('song_projects')
                .select('*, project_collaborators(*), song_stems(*)')
                .order('created_at', { ascending: false })
                .limit(100);
              data = Array.isArray(fallback.data)
                ? fallback.data.filter(
                    (row: any) => String(row?.band_id || '') === currentBandId
                  )
                : null;
              dbErr = fallback.error;
            }

            if (dbErr) {
              console.warn('[Studio] Supabase song_projects query notice:', dbErr.message);
              return null;
            }
            return Array.isArray(data) ? data : [];
          },
          DEFAULT_QUERY_TTL_MS,
          (rows) => Array.isArray(rows)
        );

        // Guard against band switch mid-flight
        if (activeBandIdRef.current !== currentBandId) return;

        if (Array.isArray(dbRows)) {
          const formatted = dbRows
            .filter((p: any) => p?.id !== 'sp-demo-01' && p?.id !== 'sp-demo-02')
            .map((p: any) => sanitizeProject(p, currentBandId));

          // Merge any local-only projects created offline for THIS band
          const dbIds = new Set(formatted.map((p) => p.id));
          const merged = [
            ...formatted,
            ...localFallback.filter((lp) => !dbIds.has(lp.id) && lp.band_id === currentBandId),
          ];

          setProjects(merged);
          persistLocalCache(currentBandId, merged);
          setActiveProjectId((prev) =>
            prev && merged.some((p) => p.id === prev) ? prev : merged[0]?.id || null
          );
        } else {
          setProjects(localFallback);
          setActiveProjectId((prev) =>
            prev && localFallback.some((p) => p.id === prev) ? prev : localFallback[0]?.id || null
          );
        }
      } catch (err: any) {
        if (activeBandIdRef.current !== currentBandId) return;
        console.warn('[Studio] Project fetch fallback:', err?.message);
        setError(err?.message || 'Unable to sync studio projects');
        setProjects(localFallback);
        setActiveProjectId((prev) =>
          prev && localFallback.some((p) => p.id === prev) ? prev : localFallback[0]?.id || null
        );
      } finally {
        if (activeBandIdRef.current === currentBandId) {
          setLoading(false);
        }
      }
    },
    [resolvedBandId, readLocalCache, persistLocalCache]
  );

  // Reset active project and refetch cleanly when switching bands
  useEffect(() => {
    setActiveProjectId(null);
    setProjects([]);
    fetchProjects();
  }, [resolvedBandId, fetchProjects]);

  const commitProjects = useCallback(
    (updater: (prev: SongProject[]) => SongProject[]) => {
      setProjects((prev) => {
        const next = updater(prev);
        if (resolvedBandId) {
          persistLocalCache(resolvedBandId, next);
          invalidateSupabaseQueryCache(`studio:projects:${resolvedBandId}`);
        }
        return next;
      });
    },
    [resolvedBandId, persistLocalCache]
  );

  // Helper to persist a stem's mutable JSONB/scalar fields to Supabase
  const persistStemRowUpdate = useCallback(
    async (stem: StemTrack) => {
      const payload: Record<string, any> = {
        title: stem.title,
        volume: stem.volume,
        muted: stem.muted,
        solo: stem.solo,
        selected_version_id: stem.selected_version_id,
        versions: stem.versions,
        comments: stem.comments || [],
        file_url:
          stem.versions.find((v) => v.id === stem.selected_version_id)?.file_url ||
          stem.versions[stem.versions.length - 1]?.file_url ||
          '',
      };

      const { error: updErr } = await supabase
        .from('song_stems')
        .update(payload)
        .eq('id', stem.id);

      if (updErr) {
        // Fallback: retry minimal schema columns if optional columns don't exist
        await supabase
          .from('song_stems')
          .update({
            title: stem.title,
            selected_version_id: stem.selected_version_id,
            versions: stem.versions,
            comments: stem.comments || [],
            file_url: payload.file_url,
          })
          .eq('id', stem.id);
      }
    },
    []
  );

  const createProject = async (data: {
    title: string;
    bpm: number;
    musical_key: string;
    time_signature?: string;
    status: ProjectStatus;
    description?: string;
    liner_notes?: string;
    credits?: string;
  }): Promise<SongProject | null> => {
    if (!resolvedBandId) {
      onNotify?.('Select an active band before creating a studio session.');
      return null;
    }

    const actor = resolveStudioActor(userProfile);
    const nowIso = new Date().toISOString();
    const newId = `sp-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    const newProj: SongProject = {
      id: newId,
      band_id: resolvedBandId,
      title: data.title.trim() || 'Untitled Session',
      bpm: Number(data.bpm) || 120,
      musical_key: data.musical_key.trim() || 'D Minor',
      time_signature: data.time_signature?.trim() || '4/4',
      status: data.status || 'IN_PROGRESS',
      description: data.description?.trim() || '',
      liner_notes: data.liner_notes?.trim() || '',
      credits: data.credits?.trim() || '',
      created_by: actor.id || undefined,
      created_by_name: actor.name,
      created_at: nowIso,
      updated_at: nowIso,
      collaborators: [],
      stems: [],
    };

    try {
      const { error: insErr } = await supabase.from('song_projects').insert([
        {
          id: newId,
          band_id: resolvedBandId,
          created_by: actor.id || null,
          title: newProj.title,
          bpm: newProj.bpm,
          musical_key: newProj.musical_key,
          time_signature: newProj.time_signature,
          status: newProj.status,
          description: newProj.description,
          liner_notes: newProj.liner_notes,
          credits: newProj.credits,
        },
      ]);

      if (insErr && (insErr.code === '42703' || insErr.code === 'PGRST204')) {
        // Fallback for schemas without time_signature/liner_notes/credits columns
        await supabase.from('song_projects').insert([
          {
            id: newId,
            band_id: resolvedBandId,
            created_by: actor.id || null,
            title: newProj.title,
            bpm: newProj.bpm,
            musical_key: newProj.musical_key,
            status: newProj.status,
            description: newProj.description,
          },
        ]);
      }
    } catch (e) {
      console.warn('[Studio] Supabase createProject notice:', e);
    }

    commitProjects((prev) => [newProj, ...prev]);
    setActiveProjectId(newId);
    return newProj;
  };

  const updateProject = async (
    projectId: string,
    updates: Partial<
      Pick<
        SongProject,
        'title' | 'bpm' | 'musical_key' | 'time_signature' | 'status' | 'description' | 'liner_notes' | 'credits'
      >
    >
  ): Promise<boolean> => {
    const existing = projectsRef.current.find((p) => p.id === projectId);
    if (!existing) return false;

    const nowIso = new Date().toISOString();
    commitProjects((prev) =>
      prev.map((p) => (p.id === projectId ? { ...p, ...updates, updated_at: nowIso } : p))
    );

    try {
      const { error: updErr } = await supabase
        .from('song_projects')
        .update({ ...updates, updated_at: nowIso })
        .eq('id', projectId);

      if (updErr && (updErr.code === '42703' || updErr.code === 'PGRST204')) {
        const safeUpdates: Record<string, any> = {};
        if (updates.title !== undefined) safeUpdates.title = updates.title;
        if (updates.bpm !== undefined) safeUpdates.bpm = updates.bpm;
        if (updates.musical_key !== undefined) safeUpdates.musical_key = updates.musical_key;
        if (updates.status !== undefined) safeUpdates.status = updates.status;
        if (updates.description !== undefined) safeUpdates.description = updates.description;
        if (Object.keys(safeUpdates).length > 0) {
          await supabase.from('song_projects').update(safeUpdates).eq('id', projectId);
        }
      }
    } catch (e) {
      console.warn('[Studio] Supabase updateProject notice:', e);
    }
    return true;
  };

  const deleteProject = async (projectId: string): Promise<boolean> => {
    const target = projectsRef.current.find((p) => p.id === projectId);
    if (!target) return false;

    const allowed = canManageStudioEntity({
      entityCreatedBy: target.created_by,
      userProfile,
      activeBand,
      activeClearanceLevel,
    });
    if (!allowed) {
      onNotify?.('Only the project creator or band owner/admin can delete this session.');
      return false;
    }

    // Collect all remote audio files for Storage cleanup
    const urlsToDelete: string[] = [];
    (target.stems || []).forEach((s) => {
      (s.versions || []).forEach((v) => {
        if (v.file_url) urlsToDelete.push(v.file_url);
      });
    });

    try {
      await Promise.allSettled(urlsToDelete.map((u) => deleteAudioVaultObject(u)));
      await supabase.from('song_stems').delete().eq('project_id', projectId);
      await supabase.from('project_collaborators').delete().eq('project_id', projectId);
      await supabase.from('song_projects').delete().eq('id', projectId);
    } catch (e) {
      console.warn('[Studio] Supabase deleteProject notice:', e);
    }

    commitProjects((prev) => prev.filter((p) => p.id !== projectId));
    setActiveProjectId((prev) => (prev === projectId ? null : prev));
    return true;
  };

  const inviteCollaborator = async (
    projectId: string,
    collaborator: {
      handle_or_email: string;
      access_level: CollaboratorRole;
      track_role: string;
    }
  ) => {
    const rawInput = collaborator.handle_or_email.trim();
    const newCollab: ProjectCollaborator = {
      id: `collab-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
      project_id: projectId,
      handle: rawInput.includes('@') && !rawInput.startsWith('@')
        ? `@${rawInput.split('@')[0]}`
        : rawInput.startsWith('@')
          ? rawInput
          : `@${rawInput}`,
      email: rawInput.includes('@') && !rawInput.startsWith('@') ? rawInput : '',
      name: rawInput.replace(/^@/, '').split('@')[0] || 'Collaborator',
      access_level: collaborator.access_level,
      track_role: collaborator.track_role.trim() || 'Contributor',
      joined_at: new Date().toISOString(),
    };

    try {
      await supabase.from('project_collaborators').insert([
        {
          id: newCollab.id,
          project_id: projectId,
          handle: newCollab.handle,
          email: newCollab.email,
          name: newCollab.name,
          access_level: newCollab.access_level,
          track_role: newCollab.track_role,
        },
      ]);
    } catch (e) {
      console.warn('[Studio] Supabase collaborator invite notice:', e);
    }

    commitProjects((prev) =>
      prev.map((p) =>
        p.id === projectId
          ? {
              ...p,
              updated_at: new Date().toISOString(),
              collaborators: [...(p.collaborators || []), newCollab],
            }
          : p
      )
    );
  };

  const removeCollaborator = async (projectId: string, collaboratorId: string): Promise<boolean> => {
    const targetProject = projectsRef.current.find((p) => p.id === projectId);
    if (!targetProject) return false;

    const allowed = canManageStudioEntity({
      entityCreatedBy: targetProject.created_by,
      userProfile,
      activeBand,
      activeClearanceLevel,
    });
    if (!allowed) {
      onNotify?.('Only the session owner or band admin can remove collaborators.');
      return false;
    }

    try {
      await supabase
        .from('project_collaborators')
        .delete()
        .eq('id', collaboratorId)
        .eq('project_id', projectId);
    } catch (e) {
      console.warn('[Studio] Supabase removeCollaborator notice:', e);
    }

    commitProjects((prev) =>
      prev.map((p) =>
        p.id === projectId
          ? {
              ...p,
              updated_at: new Date().toISOString(),
              collaborators: (p.collaborators || []).filter((c) => c.id !== collaboratorId),
            }
          : p
      )
    );
    return true;
  };

  const resolveValidatedAudioUrl = async (
    fileOrUrl: File | string,
    projectId: string,
    onProgress?: (pct: number) => void
  ): Promise<{ fileUrl: string; fileName?: string; fileSizeBytes?: number }> => {
    if (typeof fileOrUrl === 'string') {
      const trimmed = fileOrUrl.trim();
      if (!/^https:\/\//i.test(trimmed)) {
        throw new Error('External stem links must use a valid https:// URL.');
      }
      onProgress?.(100);
      return { fileUrl: trimmed };
    }

    const validation = validateAudioFileFormat(fileOrUrl);
    if (!validation.ok) {
      throw new Error(validation.errorMessage || 'Invalid audio file.');
    }

    const uploadRes = await uploadAudioVault(fileOrUrl, fileOrUrl.name, onProgress, {
      bandId: resolvedBandId,
      folder: 'stems',
      projectId,
    });

    if (!uploadRes.url) {
      throw new Error(
        uploadRes.error ||
          'Audio upload to Supabase audio-vault failed. Please check your connection and try again.'
      );
    }

    return {
      fileUrl: uploadRes.url,
      fileName: fileOrUrl.name,
      fileSizeBytes: fileOrUrl.size,
    };
  };

  const uploadStemTrack = async (
    projectId: string,
    stemData: {
      title: string;
      track_role?: string;
      instrument_category?: StemCategory;
      file: File | string;
      notes?: string;
      onProgress?: (pct: number) => void;
    }
  ): Promise<StemTrack> => {
    if (!resolvedBandId) {
      throw new Error('No active band selected for stem upload.');
    }

    const actor = resolveStudioActor(userProfile);
    const { fileUrl, fileName, fileSizeBytes } = await resolveValidatedAudioUrl(
      stemData.file,
      projectId,
      stemData.onProgress
    );

    const nowIso = new Date().toISOString();
    const stemId = `stem-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`;
    const category =
      stemData.instrument_category || inferStemCategory(stemData.title, stemData.track_role);

    const newStem: StemTrack = {
      id: stemId,
      project_id: projectId,
      band_id: resolvedBandId,
      title: stemData.title.trim() || 'Audio Stem',
      track_role: stemData.track_role?.trim() || undefined,
      instrument_category: category,
      volume: 85,
      muted: false,
      solo: false,
      selected_version_id: 'v1',
      created_by: actor.id || undefined,
      created_at: nowIso,
      versions: [
        {
          id: 'v1',
          version_number: 1,
          file_url: fileUrl,
          file_name: fileName,
          file_size_bytes: fileSizeBytes,
          uploaded_by: actor.name,
          uploaded_by_id: actor.id || undefined,
          uploaded_at: nowIso,
          notes: stemData.notes?.trim() || 'Initial take',
        },
      ],
      comments: [],
    };

    try {
      const { error: insErr } = await supabase.from('song_stems').insert([
        {
          id: stemId,
          project_id: projectId,
          band_id: resolvedBandId,
          created_by: actor.id || null,
          title: newStem.title,
          file_url: fileUrl,
          volume: newStem.volume,
          muted: false,
          solo: false,
          selected_version_id: 'v1',
          versions: newStem.versions,
          comments: [],
        },
      ]);

      if (insErr && (insErr.code === '42703' || insErr.code === 'PGRST204')) {
        await supabase.from('song_stems').insert([
          {
            id: stemId,
            project_id: projectId,
            title: newStem.title,
            file_url: fileUrl,
            selected_version_id: 'v1',
            versions: newStem.versions,
          },
        ]);
      }
    } catch (e) {
      if (isUploadSizeLimitError(e)) throw e;
      console.warn('[Studio] Supabase stem insert notice:', e);
    }

    commitProjects((prev) =>
      prev.map((p) =>
        p.id === projectId
          ? {
              ...p,
              updated_at: nowIso,
              stems: [...(p.stems || []), newStem],
            }
          : p
      )
    );

    return newStem;
  };

  const addStemVersion = async (
    projectId: string,
    stemId: string,
    file: File | string,
    notes?: string,
    onProgress?: (pct: number) => void
  ): Promise<StemVersion> => {
    if (!resolvedBandId) {
      throw new Error('No active band selected for stem upload.');
    }

    const actor = resolveStudioActor(userProfile);
    const { fileUrl, fileName, fileSizeBytes } = await resolveValidatedAudioUrl(
      file,
      projectId,
      onProgress
    );

    const nowIso = new Date().toISOString();
    let persistedStem: StemTrack | null = null;
    let createdVersion: StemVersion | null = null;

    commitProjects((prev) =>
      prev.map((p) => {
        if (p.id !== projectId) return p;
        const updatedStems = (p.stems || []).map((s) => {
          if (s.id !== stemId) return s;
          const highestVer = (s.versions || []).reduce(
            (max, v) => Math.max(max, Number(v.version_number) || 0),
            0
          );
          const nextVersionNum = highestVer + 1;
          const newVerId = `v${nextVersionNum}-${Date.now().toString(36)}`;
          const newVersion: StemVersion = {
            id: newVerId,
            version_number: nextVersionNum,
            file_url: fileUrl,
            file_name: fileName,
            file_size_bytes: fileSizeBytes,
            uploaded_by: actor.name,
            uploaded_by_id: actor.id || undefined,
            uploaded_at: nowIso,
            notes: notes?.trim() || `Take v${nextVersionNum}`,
          };
          createdVersion = newVersion;
          const nextStem: StemTrack = {
            ...s,
            selected_version_id: newVerId,
            versions: [...(s.versions || []), newVersion],
          };
          persistedStem = nextStem;
          return nextStem;
        });
        return { ...p, updated_at: nowIso, stems: updatedStems };
      })
    );

    if (persistedStem) {
      try {
        await persistStemRowUpdate(persistedStem);
      } catch (e) {
        console.warn('[Studio] Supabase addStemVersion persist notice:', e);
      }
    }

    if (!createdVersion) {
      throw new Error('Stem track not found.');
    }
    return createdVersion;
  };

  const updateStemTrack = async (
    projectId: string,
    stemId: string,
    updates: Partial<StemTrack>
  ) => {
    let persistedStem: StemTrack | null = null;

    commitProjects((prev) =>
      prev.map((p) => {
        if (p.id !== projectId) return p;
        const updatedStems = (p.stems || []).map((s) => {
          if (s.id !== stemId) return s;
          const nextStem = { ...s, ...updates };
          persistedStem = nextStem;
          return nextStem;
        });
        return { ...p, stems: updatedStems };
      })
    );

    // Persist durable fields (title, volume, mute, solo, version, category) to Supabase
    if (persistedStem) {
      try {
        await persistStemRowUpdate(persistedStem);
      } catch (e) {
        console.warn('[Studio] Supabase updateStemTrack persist notice:', e);
      }
    }
  };

  const deleteStemTrack = async (projectId: string, stemId: string): Promise<boolean> => {
    const project = projectsRef.current.find((p) => p.id === projectId);
    const stem = project?.stems?.find((s) => s.id === stemId);
    if (!project || !stem) return false;

    const allowed = canManageStudioEntity({
      entityCreatedBy: stem.created_by || project.created_by,
      userProfile,
      activeBand,
      activeClearanceLevel,
    });
    if (!allowed) {
      onNotify?.('Only the stem uploader, project creator, or band owner can delete stems.');
      return false;
    }

    const urls = (stem.versions || []).map((v) => v.file_url).filter(Boolean);
    try {
      await Promise.allSettled(urls.map((u) => deleteAudioVaultObject(u)));
      await supabase.from('song_stems').delete().eq('id', stemId).eq('project_id', projectId);
    } catch (e) {
      console.warn('[Studio] Supabase deleteStemTrack notice:', e);
    }

    commitProjects((prev) =>
      prev.map((p) =>
        p.id === projectId
          ? {
              ...p,
              updated_at: new Date().toISOString(),
              stems: (p.stems || []).filter((s) => s.id !== stemId),
            }
          : p
      )
    );
    return true;
  };

  const deleteStemVersion = async (
    projectId: string,
    stemId: string,
    versionId: string
  ): Promise<boolean> => {
    const project = projectsRef.current.find((p) => p.id === projectId);
    const stem = project?.stems?.find((s) => s.id === stemId);
    const targetVersion = stem?.versions?.find((v) => v.id === versionId);
    if (!project || !stem || !targetVersion) return false;

    const allowed = canManageStudioEntity({
      entityCreatedBy: targetVersion.uploaded_by_id || stem.created_by || project.created_by,
      userProfile,
      activeBand,
      activeClearanceLevel,
    });
    if (!allowed) {
      onNotify?.('Only the uploader or band admin can delete this stem version.');
      return false;
    }

    if ((stem.versions || []).length <= 1) {
      // Deleting the last remaining version deletes the stem cleanly
      return deleteStemTrack(projectId, stemId);
    }

    try {
      await deleteAudioVaultObject(targetVersion.file_url);
    } catch (e) {
      console.warn('[Studio] Storage cleanup notice:', e);
    }

    let persistedStem: StemTrack | null = null;
    commitProjects((prev) =>
      prev.map((p) => {
        if (p.id !== projectId) return p;
        const updatedStems = (p.stems || []).map((s) => {
          if (s.id !== stemId) return s;
          const remaining = (s.versions || []).filter((v) => v.id !== versionId);
          const nextSelected =
            s.selected_version_id === versionId
              ? remaining[remaining.length - 1]?.id || ''
              : s.selected_version_id;
          const nextStem: StemTrack = {
            ...s,
            versions: remaining,
            selected_version_id: nextSelected,
          };
          persistedStem = nextStem;
          return nextStem;
        });
        return { ...p, updated_at: new Date().toISOString(), stems: updatedStems };
      })
    );

    if (persistedStem) {
      try {
        await persistStemRowUpdate(persistedStem);
      } catch (e) {
        console.warn('[Studio] Supabase deleteStemVersion persist notice:', e);
      }
    }
    return true;
  };

  const addTimestampComment = async (
    projectId: string,
    stemId: string,
    timestamp_sec: number,
    comment: string
  ) => {
    const trimmed = comment.trim();
    if (!trimmed) return;

    const actor = resolveStudioActor(userProfile);
    const newComment = {
      id: `c-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
      timestamp_sec: Math.max(0, Number(timestamp_sec) || 0),
      user_id: actor.id || undefined,
      user_name: actor.name,
      user_avatar: actor.avatar,
      comment: trimmed,
      created_at: new Date().toISOString(),
    };

    let persistedStem: StemTrack | null = null;
    commitProjects((prev) =>
      prev.map((p) => {
        if (p.id !== projectId) return p;
        const updatedStems = (p.stems || []).map((s) => {
          if (s.id !== stemId) return s;
          const nextStem: StemTrack = {
            ...s,
            comments: [...(s.comments || []), newComment],
          };
          persistedStem = nextStem;
          return nextStem;
        });
        return { ...p, updated_at: new Date().toISOString(), stems: updatedStems };
      })
    );

    if (persistedStem) {
      try {
        await persistStemRowUpdate(persistedStem);
      } catch (e) {
        console.warn('[Studio] Supabase comment persist notice:', e);
      }
    }
  };

  const activeProject = projects.find((p) => p.id === activeProjectId) || projects[0] || null;

  return {
    bandId: resolvedBandId,
    projects,
    activeProject,
    activeProjectId,
    loading,
    error,
    fetchProjects,
    createProject,
    updateProject,
    deleteProject,
    inviteCollaborator,
    removeCollaborator,
    uploadStemTrack,
    addStemVersion,
    updateStemTrack,
    deleteStemTrack,
    deleteStemVersion,
    addTimestampComment,
    selectProject: setActiveProjectId,
  };
}
