import React from 'react';
import { ChevronDown, CheckCircle2, ArrowRight } from 'lucide-react';

export interface SettingsSectionGroupProps {
  label: string;
  description?: string;
  children: React.ReactNode;
}

export const SettingsSectionGroup: React.FC<SettingsSectionGroupProps> = ({
  label,
  description,
  children,
}) => {
  return (
    <section className="space-y-2.5">
      <div className="flex items-center justify-between gap-3 px-1 pt-2">
        <div className="flex items-center gap-2 min-w-0">
          <span className="text-[10px] font-mono font-black uppercase tracking-[0.18em] text-zinc-400">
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
      <div className="space-y-2">{children}</div>
    </section>
  );
};

export interface SettingsModuleCardProps {
  id?: string;
  title: string;
  subtitle?: string;
  icon: React.ReactNode;
  badge?: React.ReactNode;
  isExpanded: boolean;
  onToggle: () => void;
  children: React.ReactNode;
  accent?: 'emerald' | 'amber' | 'rose' | 'neutral';
}

export const SettingsModuleCard: React.FC<SettingsModuleCardProps> = ({
  id,
  title,
  subtitle,
  icon,
  badge,
  isExpanded,
  onToggle,
  children,
  accent = 'emerald',
}) => {
  const iconTone =
    accent === 'amber'
      ? 'bg-amber-500/10 border-amber-500/25 text-amber-400'
      : accent === 'rose'
      ? 'bg-rose-500/10 border-rose-500/25 text-rose-400'
      : accent === 'neutral'
      ? 'bg-white/[0.04] border-white/[0.1] text-zinc-300'
      : 'bg-emerald-500/10 border-emerald-500/25 text-emerald-400';

  const containerBorder = isExpanded
    ? accent === 'amber'
      ? 'border-amber-500/35 shadow-[0_12px_32px_-16px_rgba(245,158,11,0.2)]'
      : accent === 'rose'
      ? 'border-rose-500/35 shadow-[0_12px_32px_-16px_rgba(244,63,94,0.2)]'
      : 'border-emerald-500/35 shadow-[0_14px_36px_-18px_rgba(16,185,129,0.24)]'
    : 'border-white/[0.08] hover:border-white/[0.14]';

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
          <div
            className={`w-9 h-9 rounded-xl border flex items-center justify-center shrink-0 transition-colors ${iconTone}`}
          >
            {icon}
          </div>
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
            className={`w-7 h-7 rounded-full border flex items-center justify-center transition-all duration-200 ${
              isExpanded
                ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-300'
                : 'border-white/[0.1] bg-white/[0.03] text-zinc-400'
            }`}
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
        <div className="border-t border-white/[0.07] bg-[#0b0d13]/80">
          {children}
        </div>
      )}
    </div>
  );
};

export interface ReadinessStep {
  key: string;
  label: string;
  done: boolean;
  actionLabel?: string;
  onAction?: () => void;
}

export interface BandEpkReadinessMeterProps {
  steps: ReadinessStep[];
}

export const BandEpkReadinessMeter: React.FC<BandEpkReadinessMeterProps> = ({
  steps,
}) => {
  const total = steps.length || 1;
  const completed = steps.filter((s) => s.done).length;
  const pct = Math.round((completed / total) * 100);
  const nextMissing = steps.find((s) => !s.done);

  return (
    <div className="w-full rounded-xl bg-white/[0.03] border border-white/[0.08] px-3.5 py-2.5 space-y-2">
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <div className="flex items-center gap-2">
          <span className="text-[10px] font-mono font-bold uppercase tracking-widest text-zinc-400">
            EPK Readiness
          </span>
          <span className="text-xs font-mono font-black tabular-nums text-emerald-400">
            {pct}%
          </span>
          <span className="text-[10px] font-mono text-zinc-500 tabular-nums">
            ({completed}/{total})
          </span>
        </div>

        {nextMissing ? (
          <button
            type="button"
            onClick={nextMissing.onAction}
            className="inline-flex items-center gap-1 text-[10px] font-mono font-semibold text-emerald-300 hover:text-emerald-200 transition-colors cursor-pointer"
          >
            <span>Next: {nextMissing.actionLabel || nextMissing.label}</span>
            <ArrowRight className="w-3 h-3" />
          </button>
        ) : (
          <span className="inline-flex items-center gap-1 text-[10px] font-mono font-semibold text-emerald-400">
            <CheckCircle2 className="w-3.5 h-3.5" />
            Press Kit Complete
          </span>
        )}
      </div>

      {/* Segmented hardware progress bar */}
      <div className="grid gap-1" style={{ gridTemplateColumns: `repeat(${total}, minmax(0, 1fr))` }}>
        {steps.map((step) => (
          <div
            key={step.key}
            title={`${step.label}: ${step.done ? 'Complete' : 'Missing'}`}
            className={`h-1.5 rounded-full transition-all duration-300 ${
              step.done
                ? 'bg-emerald-400 shadow-[0_0_8px_rgba(16,185,129,0.5)]'
                : 'bg-white/[0.08]'
            }`}
          />
        ))}
      </div>
    </div>
  );
};
