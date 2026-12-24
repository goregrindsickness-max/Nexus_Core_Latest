import React from 'react';
import { ChevronDown, LogOut, Settings, X } from 'lucide-react';
import { useSessionStore } from '../../store/useSessionStore';
import { normalizeWorkspaceKey, PersistedWorkspaceKey } from '../../utils/workspacePreference';

export interface SettingsWorkspaceAccent {
  workspace: PersistedWorkspaceKey;
  hex: string;
  secondaryHex: string;
  label: string;
  textClass: string;
  softBgClass: string;
  borderClass: string;
  expandedBorderClass: string;
  dotClass: string;
  buttonClass: string;
  badgeClass: string;
  stripeTheme: 'green' | 'orange' | 'pink' | 'amber' | 'purple';
  stripeAccentColor: 'emerald' | 'amber' | 'pink' | 'sky' | 'purple';
}

const WORKSPACE_ACCENT_MAP: Record<PersistedWorkspaceKey, SettingsWorkspaceAccent> = {
  band: {
    workspace: 'band',
    hex: '#39ff14',
    secondaryHex: '#10b981',
    label: 'Band & Touring',
    textClass: 'text-emerald-400',
    softBgClass: 'bg-emerald-500/10',
    borderClass: 'border-emerald-500/25',
    expandedBorderClass:
      'border-emerald-500/40 shadow-[0_14px_36px_-18px_rgba(16,185,129,0.26)]',
    dotClass: 'bg-[#39ff14] shadow-[0_0_8px_rgba(57,255,20,0.75)]',
    buttonClass:
      'bg-emerald-400 hover:bg-emerald-300 text-zinc-950 shadow-[0_8px_20px_-6px_rgba(16,185,129,0.45)]',
    badgeClass: 'bg-emerald-500/10 border-emerald-500/30 text-emerald-300',
    stripeTheme: 'green',
    stripeAccentColor: 'emerald',
  },
  promoter: {
    workspace: 'promoter',
    hex: '#facc15',
    secondaryHex: '#f59e0b',
    label: 'Promoter & Venues',
    textClass: 'text-amber-400',
    softBgClass: 'bg-amber-500/10',
    borderClass: 'border-amber-500/25',
    expandedBorderClass:
      'border-amber-500/40 shadow-[0_14px_36px_-18px_rgba(250,204,21,0.24)]',
    dotClass: 'bg-[#facc15] shadow-[0_0_8px_rgba(250,204,21,0.75)]',
    buttonClass:
      'bg-amber-400 hover:bg-amber-300 text-zinc-950 shadow-[0_8px_20px_-6px_rgba(250,204,21,0.35)]',
    badgeClass: 'bg-amber-500/10 border-amber-500/30 text-amber-300',
    stripeTheme: 'amber',
    stripeAccentColor: 'amber',
  },
  label: {
    workspace: 'label',
    hex: '#f97316',
    secondaryHex: '#ea580c',
    label: 'Record Label',
    textClass: 'text-orange-400',
    softBgClass: 'bg-orange-500/10',
    borderClass: 'border-orange-500/25',
    expandedBorderClass:
      'border-orange-500/40 shadow-[0_14px_36px_-18px_rgba(249,115,22,0.26)]',
    dotClass: 'bg-[#f97316] shadow-[0_0_8px_rgba(249,115,22,0.75)]',
    buttonClass:
      'bg-[#f97316] hover:bg-orange-400 text-zinc-950 shadow-[0_8px_20px_-6px_rgba(249,115,22,0.38)]',
    badgeClass: 'bg-orange-500/10 border-orange-500/30 text-orange-300',
    stripeTheme: 'orange',
    stripeAccentColor: 'amber',
  },
  creative: {
    workspace: 'creative',
    hex: '#ec4899',
    secondaryHex: '#d946ef',
    label: 'Creative Co-Op',
    textClass: 'text-pink-400',
    softBgClass: 'bg-pink-500/10',
    borderClass: 'border-pink-500/25',
    expandedBorderClass:
      'border-pink-500/40 shadow-[0_14px_36px_-18px_rgba(236,72,153,0.26)]',
    dotClass: 'bg-[#ec4899] shadow-[0_0_8px_rgba(236,72,153,0.75)]',
    buttonClass:
      'bg-gradient-to-r from-pink-600 to-fuchsia-600 hover:from-pink-500 hover:to-fuchsia-500 text-white shadow-[0_8px_20px_-6px_rgba(236,72,153,0.38)]',
    badgeClass: 'bg-pink-500/10 border-pink-500/30 text-pink-300',
    stripeTheme: 'pink',
    stripeAccentColor: 'pink',
  },
  fan_only: {
    workspace: 'fan_only',
    hex: '#22d3ee',
    secondaryHex: '#06b6d4',
    label: 'Fan & Discovery',
    textClass: 'text-cyan-400',
    softBgClass: 'bg-cyan-500/10',
    borderClass: 'border-cyan-500/25',
    expandedBorderClass:
      'border-cyan-500/40 shadow-[0_14px_36px_-18px_rgba(34,211,238,0.24)]',
    dotClass: 'bg-[#22d3ee] shadow-[0_0_8px_rgba(34,211,238,0.75)]',
    buttonClass:
      'bg-cyan-400 hover:bg-cyan-300 text-zinc-950 shadow-[0_8px_20px_-6px_rgba(34,211,238,0.35)]',
    badgeClass: 'bg-cyan-500/10 border-cyan-500/30 text-cyan-300',
    stripeTheme: 'purple',
    stripeAccentColor: 'purple',
  },
  industry_pro: {
    workspace: 'industry_pro',
    hex: '#a855f7',
    secondaryHex: '#9333ea',
    label: 'Industry Pro',
    textClass: 'text-purple-400',
    softBgClass: 'bg-purple-500/10',
    borderClass: 'border-purple-500/25',
    expandedBorderClass:
      'border-purple-500/40 shadow-[0_14px_36px_-18px_rgba(168,85,247,0.26)]',
    dotClass: 'bg-[#a855f7] shadow-[0_0_8px_rgba(168,85,247,0.75)]',
    buttonClass:
      'bg-purple-500 hover:bg-purple-400 text-white shadow-[0_8px_20px_-6px_rgba(168,85,247,0.38)]',
    badgeClass: 'bg-purple-500/10 border-purple-500/30 text-purple-300',
    stripeTheme: 'purple',
    stripeAccentColor: 'purple',
  },
};

/**
 * Resolves the canonical Obsidian 2.0 Settings accent palette from an explicit
 * workspace key or the active Zustand session workspace.
 * Never falls back to hardcoded pink — defaults neutrally to `industry_pro` (#a855f7).
 */
export function resolveSettingsAccent(
  explicitWorkspace?: string | null,
  fallbackProfile?: { active_workspace?: string; account_type?: string } | null
): SettingsWorkspaceAccent {
  const fromExplicit = normalizeWorkspaceKey(explicitWorkspace);
  if (fromExplicit && WORKSPACE_ACCENT_MAP[fromExplicit]) {
    return WORKSPACE_ACCENT_MAP[fromExplicit];
  }

  const fromProfile = normalizeWorkspaceKey(
    fallbackProfile?.active_workspace || fallbackProfile?.account_type
  );
  if (fromProfile && WORKSPACE_ACCENT_MAP[fromProfile]) {
    return WORKSPACE_ACCENT_MAP[fromProfile];
  }

  return WORKSPACE_ACCENT_MAP.industry_pro;
}

export function useSettingsAccent(explicitWorkspace?: string | null): SettingsWorkspaceAccent {
  const storeWorkspace = useSessionStore((s) => s.activeWorkspace);
  const storeProfile = useSessionStore((s) => s.userProfile);
  return resolveSettingsAccent(explicitWorkspace || storeWorkspace, storeProfile);
}

export interface SettingsShellProps {
  /** Workspace override (band, promoter, label, creative, fan_only, industry_pro). Defaults to active Zustand session workspace. */
  workspace?: PersistedWorkspaceKey | string;
  /** 'page' renders the standard scrollable settings workspace; 'drawer' renders a full-screen Obsidian 2.0 drawer modal. */
  variant?: 'page' | 'drawer';
  /** Optional header title (omit if rendering a custom hero slot without header). */
  title?: string;
  subtitle?: string;
  headerIcon?: React.ReactNode;
  headerActions?: React.ReactNode;
  heroSlot?: React.ReactNode;
  footerSlot?: React.ReactNode;
  onLogout?: () => void;
  onClose?: () => void;
  maxWidthClass?: string;
  className?: string;
  children: React.ReactNode;
}

export const SettingsShell: React.FC<SettingsShellProps> = ({
  workspace,
  variant = 'page',
  title,
  subtitle,
  headerIcon,
  headerActions,
  heroSlot,
  footerSlot,
  onLogout,
  onClose,
  maxWidthClass = 'max-w-5xl',
  className = '',
  children,
}) => {
  const accent = useSettingsAccent(workspace);
  const cssVars = {
    '--settings-accent': accent.hex,
    '--settings-accent-secondary': accent.secondaryHex,
  } as React.CSSProperties;

  if (variant === 'drawer') {
    return (
      <div
        data-settings-shell="drawer"
        data-workspace={accent.workspace}
        data-workspace-accent={accent.hex}
        style={cssVars}
        className={`fixed inset-0 z-50 bg-[#050608] flex flex-col text-zinc-100 animate-in fade-in duration-200 ${className}`}
      >
        <div className="w-full h-full flex flex-col relative">
          <div
            className="absolute inset-x-0 top-0 h-1 z-20"
            style={{ backgroundColor: accent.hex }}
          />

          <div className="flex items-center justify-between gap-3 px-4 sm:px-6 py-4 border-b border-white/[0.08] bg-[#090a0f]/95 backdrop-blur-md">
            <div className="flex items-center gap-2.5 min-w-0">
              <div
                className={`w-8 h-8 rounded-xl border flex items-center justify-center shrink-0 ${accent.softBgClass} ${accent.borderClass} ${accent.textClass}`}
              >
                {headerIcon || <Settings className="w-4 h-4" />}
              </div>
              <div className="min-w-0">
                {title && (
                  <h3 className="font-mono font-black text-xs tracking-widest uppercase text-white truncate">
                    {title}
                  </h3>
                )}
                {subtitle && (
                  <p className="text-[10px] font-mono text-zinc-500 truncate mt-0.5">
                    {subtitle}
                  </p>
                )}
              </div>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              {headerActions}
              {onClose && (
                <button
                  type="button"
                  onClick={onClose}
                  aria-label="Close settings drawer"
                  className="p-2 text-zinc-400 hover:text-white rounded-xl bg-white/[0.03] hover:bg-white/[0.08] border border-white/[0.08] transition-colors cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              )}
            </div>
          </div>

          <div className="flex-1 overflow-y-auto p-4 sm:p-6 space-y-5 scrollbar-thin">
            {heroSlot}
            {children}
          </div>

          {footerSlot && (
            <div className="p-4 border-t border-white/[0.08] bg-[#090a0f]/95 backdrop-blur-md">
              {footerSlot}
            </div>
          )}
        </div>
      </div>
    );
  }

  return (
    <div
      data-settings-shell="page"
      data-workspace={accent.workspace}
      data-workspace-accent={accent.hex}
      style={cssVars}
      className={`w-full ${maxWidthClass} mx-auto px-3 sm:px-4 pb-8 space-y-5 animate-fade-in ${className}`}
    >
      {(title || headerActions || onLogout) && (
        <div className="relative rounded-2xl bg-[#090a0f] border border-white/[0.08] overflow-hidden">
          <div
            className="h-[2px] w-full opacity-90"
            style={{
              background: `linear-gradient(90deg, ${accent.hex} 0%, ${accent.secondaryHex} 55%, transparent 100%)`,
            }}
          />
          <div className="px-4 sm:px-5 py-3.5 flex flex-wrap sm:flex-nowrap items-start sm:items-center justify-between gap-3">
            <div className="flex items-start sm:items-center gap-3 min-w-0 flex-1">
              <div
                className={`w-9 h-9 rounded-xl border flex items-center justify-center shrink-0 ${accent.softBgClass} ${accent.borderClass} ${accent.textClass}`}
              >
                {headerIcon || <Settings className="w-4 h-4" />}
              </div>
              <div className="min-w-0">
                {title && (
                  <h2 className="text-xs sm:text-sm font-black font-mono tracking-wider text-zinc-100 uppercase leading-snug">
                    {title}
                  </h2>
                )}
                {subtitle && (
                  <p className="text-[10px] text-zinc-500 font-mono leading-snug mt-0.5 uppercase tracking-wide">
                    {subtitle}
                  </p>
                )}
              </div>
            </div>

            <div className="flex items-center gap-2 shrink-0 self-end sm:self-auto">
              {headerActions}
              {onLogout && (
                <button
                  type="button"
                  onClick={onLogout}
                  className="inline-flex items-center justify-center gap-1.5 bg-zinc-950 border border-white/[0.09] hover:border-red-500/70 hover:text-red-400 text-zinc-300 px-3.5 py-2 rounded-xl font-mono text-[10px] uppercase font-bold transition-all cursor-pointer whitespace-nowrap"
                >
                  <LogOut className="w-3.5 h-3.5" />
                  Sign Out
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {heroSlot}

      {children}

      {footerSlot}
    </div>
  );
};

export interface SettingsShellGroupProps {
  label: string;
  description?: string;
  workspace?: PersistedWorkspaceKey | string;
  children: React.ReactNode;
}

export const SettingsShellGroup: React.FC<SettingsShellGroupProps> = ({
  label,
  description,
  workspace,
  children,
}) => {
  const accent = useSettingsAccent(workspace);

  return (
    <section className="space-y-2.5">
      <div className="flex items-center justify-between gap-3 px-1 pt-2">
        <div className="flex items-center gap-2 min-w-0">
          <span className={`w-2 h-2 rounded-full shrink-0 ${accent.dotClass}`} />
          <span className="text-[10.5px] font-mono font-black uppercase tracking-[0.18em] text-zinc-300">
            {label}
          </span>
          {description && (
            <span className="hidden sm:inline text-[10px] font-mono text-zinc-600 truncate">
              · {description}
            </span>
          )}
        </div>
        <div className="h-px flex-1 bg-gradient-to-r from-white/[0.08] to-transparent" />
      </div>
      <div className="space-y-2.5">{children}</div>
    </section>
  );
};

export interface SettingsShellCardProps {
  id?: string;
  title: string;
  subtitle?: string;
  icon?: React.ReactNode;
  badge?: React.ReactNode;
  isExpanded: boolean;
  onToggle: () => void;
  workspace?: PersistedWorkspaceKey | string;
  tone?: 'workspace' | 'neutral' | 'danger';
  children: React.ReactNode;
}

export const SettingsShellCard: React.FC<SettingsShellCardProps> = ({
  id,
  title,
  subtitle,
  icon,
  badge,
  isExpanded,
  onToggle,
  workspace,
  tone = 'workspace',
  children,
}) => {
  const accent = useSettingsAccent(workspace);

  const iconTone =
    tone === 'danger'
      ? 'bg-rose-500/10 border-rose-500/25 text-rose-400'
      : tone === 'neutral'
        ? 'bg-white/[0.04] border-white/[0.1] text-zinc-300'
        : `${accent.softBgClass} ${accent.borderClass} ${accent.textClass}`;

  const containerBorder = isExpanded
    ? tone === 'danger'
      ? 'border-rose-500/35 shadow-[0_12px_32px_-16px_rgba(244,63,94,0.2)]'
      : accent.expandedBorderClass
    : 'border-white/[0.08] hover:border-white/[0.14]';

  const chevronTone = isExpanded
    ? tone === 'danger'
      ? 'border-rose-500/40 bg-rose-500/15 text-rose-300'
      : `${accent.borderClass} ${accent.softBgClass} ${accent.textClass}`
    : 'border-white/[0.1] bg-white/[0.03] text-zinc-400';

  return (
    <div
      id={id}
      className={`w-full rounded-2xl bg-[#090a0f] border overflow-hidden transition-all duration-200 ${containerBorder}`}
    >
      <button
        type="button"
        onClick={onToggle}
        aria-expanded={isExpanded}
        className="w-full px-4 py-3.5 flex items-center justify-between gap-3 text-left hover:bg-white/[0.025] transition-colors cursor-pointer select-none min-h-[58px]"
      >
        <div className="flex items-center gap-3 min-w-0 flex-1">
          {icon && (
            <div
              className={`w-9 h-9 rounded-xl border flex items-center justify-center shrink-0 transition-colors ${iconTone}`}
            >
              {icon}
            </div>
          )}
          <div className="min-w-0 flex-1">
            <div className="text-[13px] font-bold text-white tracking-tight truncate">
              {title}
            </div>
            {subtitle && (
              <div className="text-[11px] text-zinc-500 truncate mt-0.5">
                {subtitle}
              </div>
            )}
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {badge}
          <div
            className={`w-7 h-7 rounded-full border flex items-center justify-center transition-all duration-200 ${chevronTone}`}
          >
            <ChevronDown
              className={`w-4 h-4 transition-transform duration-200 ${
                isExpanded ? 'rotate-180' : ''
              }`}
            />
          </div>
        </div>
      </button>

      {isExpanded && (
        <div className="border-t border-white/[0.07] bg-[#0b0d13]/85">
          {children}
        </div>
      )}
    </div>
  );
};
