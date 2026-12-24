import React, { useState } from 'react';
import { Band, UserProfile } from '../../../types';
import { getSupabase, executeWithSchemaResilience } from '../../../supabase';
import {
  COMMON_TIMEZONES,
  CurrencyCode,
  DateFormat,
  DistanceUnit,
  LocalePreferences,
  SUPPORTED_CURRENCIES,
  TimeFormat,
  useLocalePreferences,
} from '../../../utils/localePreferences';
import { useSessionStore } from '../../../store/useSessionStore';
import { useNotificationStore } from '../../../store/useNotificationStore';
import { useSettingsAccent } from '../SettingsShell';
import { PersistedWorkspaceKey } from '../../../utils/workspacePreference';

export interface SharedLocalePreferencesPanelProps {
  workspace?: PersistedWorkspaceKey | string;
  userProfile?: UserProfile | null;
  activeBand?: Band | null;
  setBands?: React.Dispatch<React.SetStateAction<Band[]>>;
  onSavingChange?: (saving: boolean) => void;
}

/**
 * Shared Locale & Currency Preferences panel backed directly by
 * `useSessionStore.patchUserProfile` and `useNotificationStore.showToast`.
 */
export const SharedLocalePreferencesPanel: React.FC<SharedLocalePreferencesPanelProps> = ({
  workspace,
  userProfile: propProfile,
  activeBand,
  setBands,
  onSavingChange,
}) => {
  const storeProfile = useSessionStore((s) => s.userProfile);
  const effectiveProfile = storeProfile || propProfile || null;
  const accent = useSettingsAccent(workspace);

  const { preferences: localePrefs, updatePreferences: updateLocalePreferences } =
    useLocalePreferences(activeBand, effectiveProfile);
  const [saving, setSaving] = useState(false);

  const handleUpdateLocalePreference = async (patch: {
    currency?: CurrencyCode;
    distanceUnit?: DistanceUnit;
    timeFormat?: TimeFormat;
    dateFormat?: DateFormat;
    timezone?: string;
  }) => {
    const next: LocalePreferences = {
      currency: patch.currency || localePrefs.currency,
      distanceUnit: patch.distanceUnit || localePrefs.distanceUnit,
      timeFormat: patch.timeFormat || localePrefs.timeFormat,
      dateFormat: patch.dateFormat || localePrefs.dateFormat,
      timezone: patch.timezone || localePrefs.timezone,
    };

    updateLocalePreferences(patch);

    // Direct Zustand session mutation (handles profile state + persistence atomically)
    useSessionStore.getState().patchUserProfile({
      preferred_currency: next.currency,
      distance_unit: next.distanceUnit,
      time_format: next.timeFormat,
      date_format: next.dateFormat,
      timezone: next.timezone,
    });

    if (activeBand?.id && setBands) {
      setBands((prev) =>
        prev.map((b) =>
          b?.id === activeBand.id
            ? {
                ...b,
                default_currency: next.currency,
                distance_unit: next.distanceUnit,
                time_format: next.timeFormat,
                date_format: next.dateFormat,
                timezone: next.timezone,
              }
            : b
        )
      );
    }

    const supabase = getSupabase();
    if (supabase && effectiveProfile?.id) {
      setSaving(true);
      onSavingChange?.(true);
      try {
        await executeWithSchemaResilience(
          async (payload) =>
            supabase.from('profiles').update(payload).eq('id', effectiveProfile.id),
          {
            preferred_currency: next.currency,
            distance_unit: next.distanceUnit,
            time_format: next.timeFormat,
            date_format: next.dateFormat,
            timezone: next.timezone,
          }
        );

        if (activeBand?.id) {
          await executeWithSchemaResilience(
            async (payload) => supabase.from('bands').update(payload).eq('id', activeBand.id),
            {
              default_currency: next.currency,
              distance_unit: next.distanceUnit,
              time_format: next.timeFormat,
              date_format: next.dateFormat,
              timezone: next.timezone,
            }
          );
        }
      } catch (err) {
        console.warn('[SharedLocalePreferencesPanel] Failed to persist locale preferences:', err);
      } finally {
        setSaving(false);
        onSavingChange?.(false);
      }
    }

    const changedParts: string[] = [];
    if (patch.currency) changedParts.push(`Currency: ${patch.currency}`);
    if (patch.distanceUnit) changedParts.push(`Distance: ${patch.distanceUnit.toUpperCase()}`);
    if (patch.timeFormat) changedParts.push(`Clock: ${patch.timeFormat}`);
    if (patch.dateFormat) changedParts.push(`Date: ${patch.dateFormat}`);
    if (patch.timezone) changedParts.push(`Timezone: ${patch.timezone}`);
    if (changedParts.length > 0) {
      useNotificationStore
        .getState()
        .showToast(`Locale updated — ${changedParts.join(' • ')}`, 'info');
    }
  };

  return (
    <div className="p-5 grid grid-cols-1 md:grid-cols-2 gap-4">
      <div className="space-y-1.5">
        <label className="text-[9px] font-mono text-zinc-400 uppercase tracking-widest">
          Preferred Currency
        </label>
        <select
          value={localePrefs.currency}
          disabled={saving}
          onChange={(e) =>
            handleUpdateLocalePreference({ currency: e.target.value as CurrencyCode })
          }
          className="w-full bg-[#111319]/60 border border-white/[0.1] text-white rounded-xl px-3.5 py-2.5 font-mono text-xs focus:outline-none focus:border-white/30"
        >
          {SUPPORTED_CURRENCIES.map((c) => (
            <option key={c.code} value={c.code} className="bg-black">
              {c.label}
            </option>
          ))}
        </select>
      </div>

      <div className="space-y-1.5">
        <label className="text-[9px] font-mono text-zinc-400 uppercase tracking-widest">
          Global Timezone (IANA)
        </label>
        <select
          value={localePrefs.timezone}
          disabled={saving}
          onChange={(e) => handleUpdateLocalePreference({ timezone: e.target.value })}
          className="w-full bg-[#111319]/60 border border-white/[0.1] text-white rounded-xl px-3.5 py-2.5 font-mono text-xs focus:outline-none focus:border-white/30"
        >
          {!COMMON_TIMEZONES.some((tz) => tz.value === localePrefs.timezone) && (
            <option value={localePrefs.timezone} className="bg-black">
              {localePrefs.timezone} (Detected)
            </option>
          )}
          {COMMON_TIMEZONES.map((tz) => (
            <option key={tz.value} value={tz.value} className="bg-black">
              {tz.label}
            </option>
          ))}
        </select>
      </div>

      <div className="space-y-1.5">
        <label className="text-[9px] font-mono text-zinc-400 uppercase tracking-widest">
          Distance Units
        </label>
        <div className="grid grid-cols-2 gap-2">
          {(['mi', 'km'] as const).map((unit) => (
            <button
              key={unit}
              type="button"
              onClick={() => handleUpdateLocalePreference({ distanceUnit: unit })}
              className={`py-2.5 px-3 rounded-xl font-mono text-xs font-bold uppercase tracking-wider border transition-all cursor-pointer ${
                localePrefs.distanceUnit === unit
                  ? `${accent.softBgClass} ${accent.borderClass} ${accent.textClass}`
                  : 'bg-[#111319]/60 border-white/[0.08] text-zinc-400 hover:text-white'
              }`}
            >
              {unit === 'mi' ? 'Miles (mi)' : 'Kilometers (km)'}
            </button>
          ))}
        </div>
      </div>

      <div className="space-y-1.5">
        <label className="text-[9px] font-mono text-zinc-400 uppercase tracking-widest">
          Time Display Format
        </label>
        <div className="grid grid-cols-2 gap-2">
          {(['12h', '24h'] as const).map((fmt) => (
            <button
              key={fmt}
              type="button"
              onClick={() => handleUpdateLocalePreference({ timeFormat: fmt })}
              className={`py-2.5 px-3 rounded-xl font-mono text-xs font-bold uppercase tracking-wider border transition-all cursor-pointer ${
                localePrefs.timeFormat === fmt
                  ? `${accent.softBgClass} ${accent.borderClass} ${accent.textClass}`
                  : 'bg-[#111319]/60 border-white/[0.08] text-zinc-400 hover:text-white'
              }`}
            >
              {fmt === '12h' ? '12-Hour (7:30 PM)' : '24-Hour (19:30)'}
            </button>
          ))}
        </div>
      </div>

      <div className="space-y-1.5 md:col-span-2">
        <label className="text-[9px] font-mono text-zinc-400 uppercase tracking-widest">
          Date Display Format
        </label>
        <div className="grid grid-cols-2 gap-2">
          {(['MM/DD/YYYY', 'DD/MM/YYYY'] as const).map((fmt) => (
            <button
              key={fmt}
              type="button"
              onClick={() => handleUpdateLocalePreference({ dateFormat: fmt })}
              className={`py-2.5 px-3 rounded-xl font-mono text-xs font-bold uppercase tracking-wider border transition-all cursor-pointer ${
                localePrefs.dateFormat === fmt
                  ? `${accent.softBgClass} ${accent.borderClass} ${accent.textClass}`
                  : 'bg-[#111319]/60 border-white/[0.08] text-zinc-400 hover:text-white'
              }`}
            >
              {fmt === 'MM/DD/YYYY'
                ? 'MM/DD/YYYY (US · 12/18/2026)'
                : 'DD/MM/YYYY (Intl · 18/12/2026)'}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
};
