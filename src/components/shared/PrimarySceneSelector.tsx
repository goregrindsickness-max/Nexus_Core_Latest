import React from 'react';
import { Compass, Check, X } from 'lucide-react';
import {
  SCENE_CATEGORY_OPTIONS,
  normalizeSceneCategory,
  type SceneCategoryId,
} from '../../utils/sceneCategories';
import { resolveObsidianWorkspaceTheme } from '../../utils/obsidianWorkspaceTheme';

export interface PrimarySceneSelectorProps {
  value?: string | null;
  onChange: (nextScene: SceneCategoryId | null) => void;
  portalRole?: string | null;
  activeWorkspace?: string | null;
  title?: string;
  subtitle?: string;
  compact?: boolean;
  allowClear?: boolean;
  disabled?: boolean;
  saving?: boolean;
  savedLabel?: string | null;
  className?: string;
}

export const PrimarySceneSelector: React.FC<PrimarySceneSelectorProps> = ({
  value,
  onChange,
  portalRole,
  activeWorkspace,
  title = "What's your primary scene?",
  subtitle = 'Optional — scopes your "My Scene" feed without affecting your genre tags.',
  compact = false,
  allowClear = true,
  disabled = false,
  saving = false,
  savedLabel = null,
  className = '',
}) => {
  const theme = resolveObsidianWorkspaceTheme(portalRole, activeWorkspace);
  const selectedId = normalizeSceneCategory(value);

  return (
    <div
      data-primary-scene-selector="true"
      className={`bg-[#0d0d11] border border-zinc-800/80 rounded-xl ${
        compact ? 'p-3 space-y-2.5' : 'p-4 space-y-3'
      } ${className}`}
    >
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <div className="flex items-center gap-1.5 flex-wrap">
            <Compass className={`w-3.5 h-3.5 shrink-0 ${theme.text}`} />
            <span className="text-[11px] font-mono font-bold uppercase tracking-wider text-zinc-100">
              {title}
            </span>
            <span className="text-[9px] font-mono uppercase tracking-wider px-1.5 py-0.5 rounded bg-zinc-900 border border-zinc-800 text-zinc-400">
              Optional
            </span>
          </div>
          {subtitle && (
            <p className="text-[11px] text-zinc-400 mt-1 leading-snug">{subtitle}</p>
          )}
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          {saving && (
            <span className="text-[10px] font-mono text-zinc-400">Saving...</span>
          )}
          {!saving && savedLabel && (
            <span className={`text-[10px] font-mono font-semibold ${theme.text}`}>
              {savedLabel}
            </span>
          )}
          {allowClear && selectedId && (
            <button
              type="button"
              disabled={disabled || saving}
              onClick={() => onChange(null)}
              className="inline-flex items-center gap-1 px-2 py-1 rounded-md bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 text-[10px] font-mono text-zinc-400 hover:text-zinc-200 transition cursor-pointer disabled:opacity-50"
              title="Clear primary scene"
            >
              <X className="w-2.5 h-2.5" />
              <span>Clear</span>
            </button>
          )}
        </div>
      </div>

      <div
        className={`grid ${
          compact ? 'grid-cols-2 gap-1.5' : 'grid-cols-2 sm:grid-cols-4 gap-2'
        }`}
        role="radiogroup"
        aria-label={title}
      >
        {SCENE_CATEGORY_OPTIONS.map((option) => {
          const isSelected = selectedId === option.id;
          return (
            <button
              key={option.id}
              type="button"
              role="radio"
              aria-checked={isSelected}
              disabled={disabled || saving}
              data-scene-option={option.id}
              onClick={() => {
                if (isSelected && allowClear) {
                  onChange(null);
                } else {
                  onChange(option.id);
                }
              }}
              className={`group text-left rounded-lg border transition-all cursor-pointer disabled:opacity-50 ${
                compact ? 'px-2.5 py-2' : 'px-3 py-2.5'
              } ${
                isSelected
                  ? `${theme.bgTint} ${theme.borderStrong} text-white shadow-sm`
                  : 'bg-[#070709] border-zinc-800/80 text-zinc-300 hover:border-zinc-700 hover:bg-zinc-900/60 hover:text-white'
              }`}
            >
              <div className="flex items-center justify-between gap-1.5">
                <span className="text-[11px] font-semibold leading-tight truncate">
                  {compact ? option.shortLabel : option.label}
                </span>
                {isSelected && (
                  <Check className={`w-3.5 h-3.5 shrink-0 ${theme.text}`} />
                )}
              </div>
              {!compact && (
                <p className="text-[10px] text-zinc-500 mt-1 line-clamp-1">
                  {option.description}
                </p>
              )}
            </button>
          );
        })}
      </div>
    </div>
  );
};
