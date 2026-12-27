import React from 'react';

export interface ObsidianToggleSwitchProps {
  checked: boolean;
  onChange: (nextChecked: boolean) => void;
  label: string;
  description?: string;
  badge?: string;
  trackOnClassName?: string;
  disabled?: boolean;
  className?: string;
  id?: string;
}

export const ObsidianToggleSwitch: React.FC<ObsidianToggleSwitchProps> = ({
  checked,
  onChange,
  label,
  description,
  badge,
  trackOnClassName = 'bg-purple-700',
  disabled = false,
  className = '',
  id,
}) => {
  const handleToggle = () => {
    if (disabled) return;
    onChange(!checked);
  };

  return (
    <div
      className={`flex items-center justify-between gap-3 rounded-xl border border-white/10 bg-white/[0.03] px-3 py-2.5 transition-colors ${
        disabled ? 'opacity-50 cursor-not-allowed' : 'hover:border-white/20'
      } ${className}`}
    >
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-2 flex-wrap">
          <span className="text-xs font-semibold text-zinc-100 leading-snug">{label}</span>
          {badge && (
            <span className="text-[10px] font-mono text-zinc-400 bg-white/[0.06] border border-white/10 px-1.5 py-0.5 rounded-md whitespace-nowrap shrink-0">
              {badge}
            </span>
          )}
        </div>
        {description && (
          <p className="text-[10px] text-zinc-400 leading-snug mt-0.5">{description}</p>
        )}
      </div>

      <button
        id={id}
        type="button"
        role="switch"
        aria-checked={checked}
        aria-label={label}
        disabled={disabled}
        onClick={handleToggle}
        className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full border transition-colors cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-white/30 ${
          checked
            ? `${trackOnClassName} border-white/20`
            : 'bg-zinc-900 border-white/15'
        } ${disabled ? 'cursor-not-allowed' : ''}`}
      >
        <span
          aria-hidden="true"
          className={`pointer-events-none inline-block h-4 w-4 transform rounded-full bg-white shadow transition-transform duration-150 ${
            checked ? 'translate-x-5' : 'translate-x-1'
          }`}
        />
      </button>
    </div>
  );
};

export default ObsidianToggleSwitch;
