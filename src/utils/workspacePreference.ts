/**
 * Authoritative client-side workspace preference persistence.
 *
 * Prevents stale IndexedDB caches or background Supabase profile hydration
 * from reverting the user's last selected workspace (e.g. snapping back to
 * Label / "Apex Brutality") after exiting and reopening the app.
 */

export type PersistedWorkspaceKey =
  | 'band'
  | 'promoter'
  | 'creative'
  | 'label'
  | 'industry_pro'
  | 'fan_only';

export interface WorkspacePreferenceRecord {
  workspace: PersistedWorkspaceKey;
  tab: string;
  userId?: string;
  updatedAt: number;
}

const WORKSPACE_PREF_STORAGE_KEY = 'nexus_core_active_workspace_pref_v1';
const ACTIVE_TAB_STORAGE_KEY = 'nexus_core_active_tab';

const VALID_WORKSPACES = new Set<string>([
  'band',
  'promoter',
  'creative',
  'label',
  'industry_pro',
  'fan_only',
]);

export function normalizeWorkspaceKey(raw?: string | null): PersistedWorkspaceKey | null {
  if (!raw || typeof raw !== 'string') return null;
  const cleaned = raw.trim().toLowerCase();
  if (cleaned === 'fan' || cleaned === 'fan_only') return 'fan_only';
  if (cleaned === 'industry pro' || cleaned === 'industry_pro' || cleaned === 'pro') {
    return 'industry_pro';
  }
  if (VALID_WORKSPACES.has(cleaned)) {
    return cleaned as PersistedWorkspaceKey;
  }
  return null;
}

export function mapWorkspaceToDefaultTab(workspace: string | null | undefined): string {
  const norm = normalizeWorkspaceKey(workspace);
  switch (norm) {
    case 'band':
      return 'home-v2';
    case 'promoter':
      return 'promoter';
    case 'creative':
      return 'creative';
    case 'label':
      return 'label';
    case 'fan_only':
    case 'industry_pro':
    default:
      return 'social';
  }
}

export function saveWorkspacePreference(
  workspace: string | null | undefined,
  tab?: string | null,
  userId?: string | null
): WorkspacePreferenceRecord | null {
  const norm = normalizeWorkspaceKey(workspace);
  if (!norm) return null;

  const resolvedTab =
    tab && tab !== 'landing' ? String(tab) : mapWorkspaceToDefaultTab(norm);

  const record: WorkspacePreferenceRecord = {
    workspace: norm,
    tab: resolvedTab,
    ...(userId ? { userId: String(userId) } : {}),
    updatedAt: Date.now(),
  };

  if (typeof window !== 'undefined') {
    try {
      localStorage.setItem(WORKSPACE_PREF_STORAGE_KEY, JSON.stringify(record));
      localStorage.setItem(ACTIVE_TAB_STORAGE_KEY, resolvedTab);
    } catch {
      // ignore storage quota errors
    }
  }

  return record;
}

export function loadWorkspacePreference(
  expectedUserId?: string | null
): WorkspacePreferenceRecord | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = localStorage.getItem(WORKSPACE_PREF_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    const norm = normalizeWorkspaceKey(parsed?.workspace);
    if (!norm) return null;

    if (
      expectedUserId &&
      parsed?.userId &&
      String(parsed.userId) !== String(expectedUserId)
    ) {
      return null;
    }

    const tab =
      typeof parsed?.tab === 'string' && parsed.tab && parsed.tab !== 'landing'
        ? parsed.tab
        : mapWorkspaceToDefaultTab(norm);

    return {
      workspace: norm,
      tab,
      userId: parsed?.userId ? String(parsed.userId) : undefined,
      updatedAt: Number(parsed?.updatedAt) || 0,
    };
  } catch {
    return null;
  }
}

export function clearWorkspacePreference(): void {
  if (typeof window === 'undefined') return;
  try {
    localStorage.removeItem(WORKSPACE_PREF_STORAGE_KEY);
    localStorage.removeItem(ACTIVE_TAB_STORAGE_KEY);
  } catch {
    // ignore storage errors
  }
}

/**
 * Resolves the authoritative workspace when merging remote Supabase or IndexedDB
 * profile snapshots into the live client session.
 *
 * Explicit local workspace choices ALWAYS take priority over stale remote/IDB values
 * so reopening the app lands in the workspace the user actually switched to.
 */
export function resolveAuthoritativeWorkspace(params: {
  localPreference?: WorkspacePreferenceRecord | null;
  currentWorkspace?: string | null;
  remoteWorkspace?: string | null;
  accountType?: string | null;
}): PersistedWorkspaceKey {
  const { localPreference, currentWorkspace, remoteWorkspace, accountType } = params;

  const isFanOnly =
    String(accountType || '').toLowerCase() === 'fan' ||
    String(accountType || '').toLowerCase() === 'fan_only';

  if (isFanOnly) {
    return 'fan_only';
  }

  return (
    normalizeWorkspaceKey(localPreference?.workspace) ||
    normalizeWorkspaceKey(currentWorkspace) ||
    normalizeWorkspaceKey(remoteWorkspace) ||
    'industry_pro'
  );
}
