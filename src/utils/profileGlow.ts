import React from 'react';
import { resolveProfileEntityCategory } from './profileTimelineAndFollows';

export interface ProfileGlowInfo {
  type: 'industry_pro' | 'fan' | 'band' | 'promoter' | 'creative' | 'label';
  name: string;
  color: string;
  rgb: string;
  glowClass: string;
  cardStyle: React.CSSProperties;
  badgeBg: string;
  badgeText: string;
  badgeBorder: string;
}

export const getProfileGlowInfo = (profile: any): ProfileGlowInfo => {
  const rLower = (profile?.role || profile?.portalRole || profile?.account_type || profile?.type || '').toLowerCase();
  const accType = (profile?.account_type || profile?.type || profile?.portalRole || '').toLowerCase();
  const workspaces = [
    ...(Array.isArray(profile?.registered_workspaces) ? profile.registered_workspaces : [])
  ].map((w: any) => typeof w === 'string' ? w.toLowerCase() : (w?.type ? String(w.type).toLowerCase() : ''));

  const createInfo = (
    type: ProfileGlowInfo['type'],
    name: string,
    color: string,
    rgb: string,
    glowClass: string,
    badgeBg: string,
    badgeText: string,
    badgeBorder: string
  ): ProfileGlowInfo => ({
    type,
    name,
    color,
    rgb,
    glowClass,
    cardStyle: {
      borderColor: `rgba(${rgb}, 0.34)`,
      boxShadow: `0 24px 64px -16px rgba(0, 0, 0, 0.88), 0 0 0 1px rgba(255, 255, 255, 0.05), 0 0 36px rgba(${rgb}, 0.14), inset 0 1px 0 rgba(255, 255, 255, 0.08)`
    },
    badgeBg,
    badgeText,
    badgeBorder
  });

  const entityCategory = resolveProfileEntityCategory(profile);

  // 1. Creative = Fuchsia (#d946ef)
  if (entityCategory === 'creative') {
    return createInfo(
      'creative',
      'Creative Specialist',
      '#d946ef',
      '217, 70, 239',
      'pulse-glow-magenta',
      'bg-fuchsia-950/40',
      'text-fuchsia-400',
      'border-fuchsia-500/40'
    );
  }

  // 2. Label = Amber (#f59e0b)
  if (entityCategory === 'label') {
    return createInfo(
      'label',
      'Record Label',
      '#f59e0b',
      '245, 158, 11',
      'pulse-glow-orange',
      'bg-amber-950/40',
      'text-amber-400',
      'border-amber-500/40'
    );
  }

  // 3. Promoter = Yellow (#eab308)
  if (entityCategory === 'promoter') {
    return createInfo(
      'promoter',
      'Promoter / Venue',
      '#eab308',
      '234, 179, 8',
      'pulse-glow-yellow',
      'bg-yellow-950/40',
      'text-yellow-400',
      'border-yellow-500/40'
    );
  }

  // 4. Band = Emerald (#10b981)
  if (entityCategory === 'band') {
    return createInfo(
      'band',
      'Band / Artist',
      '#10b981',
      '16, 185, 129',
      'pulse-glow-green',
      'bg-emerald-950/40',
      'text-emerald-400',
      'border-emerald-500/40'
    );
  }

  // 5. Explicit Fan = Cyan (#06b6d4)
  const isExplicitFan =
    (accType === 'fan' ||
      accType === 'fan_only' ||
      accType === 'listener' ||
      rLower === 'fan' ||
      rLower === 'fan_only' ||
      rLower === 'fan listener' ||
      (rLower.includes('fan') && !rLower.includes('industry'))) &&
    profile?.is_pro !== true &&
    !rLower.includes('industry');

  if (isExplicitFan) {
    return createInfo(
      'fan',
      'Fan Supporter',
      '#06b6d4',
      '6, 182, 212',
      'pulse-glow-blue',
      'bg-cyan-950/40',
      'text-cyan-400',
      'border-cyan-500/40'
    );
  }

  // 6. Industry Pro = Violet (#8b5cf6)
  if (
    workspaces.includes('industry_pro') ||
    workspaces.includes('industry pro') ||
    profile?.account_type === 'industry_pro' ||
    profile?.account_type === 'industry pro' ||
    profile?.account_type === 'pro' ||
    profile?.account_type === 'admin' ||
    profile?.is_pro === true ||
    profile?.hasProAccess === true ||
    profile?.isIndustryProPersonal === true ||
    rLower.includes('industry_pro') ||
    rLower.includes('industry pro') ||
    rLower.includes('industry') ||
    rLower.includes('operator') ||
    rLower.includes('founder') ||
    rLower.includes('admin') ||
    rLower.includes('chief') ||
    workspaces.some((w) => ['creative', 'band', 'promoter', 'label'].includes(w))
  ) {
    return createInfo(
      'industry_pro',
      'Industry Pro',
      '#8b5cf6',
      '139, 92, 246',
      'pulse-glow-purple',
      'bg-violet-950/40',
      'text-violet-400',
      'border-violet-500/40'
    );
  }

  // 7. Fallback Fan = Cyan
  return createInfo(
    'fan',
    'Fan Supporter',
    '#06b6d4',
    '6, 182, 212',
    'pulse-glow-blue',
    'bg-cyan-950/40',
    'text-cyan-400',
    'border-cyan-500/40'
  );
};
