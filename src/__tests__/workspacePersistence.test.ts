import { describe, it, expect, beforeEach } from 'vitest';
import {
  clearWorkspacePreference,
  loadWorkspacePreference,
  mapWorkspaceToDefaultTab,
  normalizeWorkspaceKey,
  resolveAuthoritativeWorkspace,
  saveWorkspacePreference,
} from '../utils/workspacePreference';

describe('workspacePreference persistence', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it('persists and restores the selected workspace and matching tab across restarts', () => {
    saveWorkspacePreference('band', 'home-v2', 'user-123');
    const loaded = loadWorkspacePreference('user-123');
    expect(loaded).not.toBeNull();
    expect(loaded?.workspace).toBe('band');
    expect(loaded?.tab).toBe('home-v2');
    expect(localStorage.getItem('nexus_core_active_tab')).toBe('home-v2');

    // Switch to promoter and verify overwrite
    saveWorkspacePreference('promoter', 'promoter', 'user-123');
    const promoterLoaded = loadWorkspacePreference('user-123');
    expect(promoterLoaded?.workspace).toBe('promoter');
    expect(promoterLoaded?.tab).toBe('promoter');
  });

  it('never lets stale remote Supabase active_workspace ("label") override a locally selected workspace', () => {
    saveWorkspacePreference('band', 'home-v2', 'user-123');
    const localPref = loadWorkspacePreference('user-123');

    const resolved = resolveAuthoritativeWorkspace({
      localPreference: localPref,
      currentWorkspace: 'band',
      remoteWorkspace: 'label',
      accountType: 'industry_pro',
    });

    expect(resolved).toBe('band');
  });

  it('falls back to current local workspace over stale remote "label" even if preference key is absent', () => {
    const resolved = resolveAuthoritativeWorkspace({
      localPreference: null,
      currentWorkspace: 'promoter',
      remoteWorkspace: 'label',
      accountType: 'industry_pro',
    });

    expect(resolved).toBe('promoter');
  });

  it('uses remote workspace on a brand-new device with no local workspace state yet', () => {
    const resolved = resolveAuthoritativeWorkspace({
      localPreference: null,
      currentWorkspace: undefined,
      remoteWorkspace: 'creative',
      accountType: 'industry_pro',
    });

    expect(resolved).toBe('creative');
  });

  it('ignores saved preference belonging to a different user ID', () => {
    saveWorkspacePreference('label', 'label', 'user-A');
    expect(loadWorkspacePreference('user-B')).toBeNull();
    expect(loadWorkspacePreference('user-A')?.workspace).toBe('label');
  });

  it('maps each workspace to its expected default tab and normalizes aliases', () => {
    expect(normalizeWorkspaceKey('Industry Pro')).toBe('industry_pro');
    expect(normalizeWorkspaceKey('fan')).toBe('fan_only');
    expect(mapWorkspaceToDefaultTab('band')).toBe('home-v2');
    expect(mapWorkspaceToDefaultTab('promoter')).toBe('promoter');
    expect(mapWorkspaceToDefaultTab('creative')).toBe('creative');
    expect(mapWorkspaceToDefaultTab('label')).toBe('label');
    expect(mapWorkspaceToDefaultTab('industry_pro')).toBe('social');
  });

  it('clears persisted workspace and active tab on logout', () => {
    saveWorkspacePreference('band', 'home-v2', 'user-123');
    clearWorkspacePreference();
    expect(loadWorkspacePreference('user-123')).toBeNull();
    expect(localStorage.getItem('nexus_core_active_tab')).toBeNull();
  });
});
