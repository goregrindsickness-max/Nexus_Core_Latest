import React from 'react';
import { Clock, Globe, Plus, Trash2, Users } from 'lucide-react';
import { SupportBand } from '../../../../types';
import { COMMON_TIMEZONES } from '../../../../utils/localePreferences';
import { formatShowTimeReadout, ShowFormFieldError } from './showFormConstants';

interface ShowFormScheduleLineupTabProps {
  isTime24Hour: boolean;
  onToggleTimeFormat: (is24h: boolean) => void;
  timezone?: string;
  onChangeTimezone?: (tz: string) => void;
  loadInTime: string;
  setLoadInTime: (val: string) => void;
  soundcheckTime: string;
  setSoundcheckTime: (val: string) => void;
  doorsTime: string;
  setDoorsTime: (val: string) => void;
  setTime: string;
  setSetTime: (val: string) => void;
  merchCallTime: string;
  setMerchCallTime: (val: string) => void;
  curfewTime: string;
  setCurfewTime: (val: string) => void;
  stageName: string;
  setStageName: (val: string) => void;
  timeSlot: string;
  setTimeSlot: (val: string) => void;
  supportLineup: SupportBand[];
  onAddSupportBand: () => void;
  onUpdateSupportBand: (index: number, field: keyof SupportBand, val: string) => void;
  onRemoveSupportBand: (index: number) => void;
  errorsByField: Record<string, ShowFormFieldError>;
  clearFieldError: (field: string) => void;
}

export default function ShowFormScheduleLineupTab({
  isTime24Hour,
  onToggleTimeFormat,
  timezone = 'UTC',
  onChangeTimezone,
  loadInTime,
  setLoadInTime,
  soundcheckTime,
  setSoundcheckTime,
  doorsTime,
  setDoorsTime,
  setTime,
  setSetTime,
  merchCallTime,
  setMerchCallTime,
  curfewTime,
  setCurfewTime,
  stageName,
  setStageName,
  timeSlot,
  setTimeSlot,
  supportLineup,
  onAddSupportBand,
  onUpdateSupportBand,
  onRemoveSupportBand,
  errorsByField,
  clearFieldError,
}: ShowFormScheduleLineupTabProps) {
  const loadInError = errorsByField.loadInTime;
  const setTimeError = errorsByField.setTime;

  const timeFields: {
    id: string;
    label: string;
    required?: boolean;
    value: string;
    onChange: (val: string) => void;
    error?: ShowFormFieldError;
    accentClass?: string;
  }[] = [
    {
      id: 'field-load-in-time',
      label: 'Load-In',
      required: true,
      value: loadInTime,
      onChange: (val) => {
        clearFieldError('loadInTime');
        setLoadInTime(val);
      },
      error: loadInError,
      accentClass: 'focus:border-emerald-400',
    },
    {
      id: 'field-soundcheck-time',
      label: 'Soundcheck',
      value: soundcheckTime,
      onChange: setSoundcheckTime,
      accentClass: 'focus:border-[#8B5CF6]',
    },
    {
      id: 'field-doors-time',
      label: 'Doors',
      value: doorsTime,
      onChange: setDoorsTime,
      accentClass: 'focus:border-[#8B5CF6]',
    },
    {
      id: 'field-set-time',
      label: 'Set Time',
      required: true,
      value: setTime,
      onChange: (val) => {
        clearFieldError('setTime');
        setSetTime(val);
      },
      error: setTimeError,
      accentClass: 'focus:border-emerald-400',
    },
    {
      id: 'field-merch-call-time',
      label: 'Merch Call',
      value: merchCallTime,
      onChange: setMerchCallTime,
      accentClass: 'focus:border-[#8B5CF6]',
    },
    {
      id: 'field-curfew-time',
      label: 'Curfew',
      value: curfewTime,
      onChange: setCurfewTime,
      accentClass: 'focus:border-rose-400',
    },
  ];

  return (
    <div className="space-y-5">
      {/* Time Display Format & Venue Timezone */}
      <div className="bg-[#0e1017] border border-zinc-800 rounded-xl p-3 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Clock className="w-4 h-4 text-[#8B5CF6]" />
            <span className="text-[11px] font-mono font-bold uppercase tracking-wider text-zinc-300">
              Day Sheet Clock Display
            </span>
          </div>
          <div className="inline-flex rounded-lg border border-zinc-800 bg-[#090a0f] p-0.5">
            <button
              type="button"
              onClick={() => onToggleTimeFormat(false)}
              className={`min-h-[34px] px-3 text-[10px] font-mono font-bold uppercase rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                !isTime24Hour ? 'bg-[#8B5CF6] text-white' : 'text-zinc-400 hover:text-white'
              }`}
            >
              12H (AM/PM)
            </button>
            <button
              type="button"
              onClick={() => onToggleTimeFormat(true)}
              className={`min-h-[34px] px-3 text-[10px] font-mono font-bold uppercase rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                isTime24Hour ? 'bg-[#8B5CF6] text-white' : 'text-zinc-400 hover:text-white'
              }`}
            >
              24H (ISO)
            </button>
          </div>
        </div>

        {onChangeTimezone && (
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pt-2.5 border-t border-zinc-800/80">
            <label
              htmlFor="field-venue-timezone"
              className="flex items-center gap-2 text-[10px] font-mono font-bold uppercase tracking-wider text-zinc-400"
            >
              <Globe className="w-3.5 h-3.5 text-emerald-400" />
              <span>Venue Timezone</span>
            </label>
            <select
              id="field-venue-timezone"
              value={timezone}
              onChange={(e) => onChangeTimezone(e.target.value)}
              className="sm:w-72 min-h-[38px] bg-[#090a0f] border border-zinc-800 focus:border-[#8B5CF6] rounded-lg px-2.5 py-1.5 text-xs text-white font-mono [color-scheme:dark] focus:outline-none cursor-pointer"
            >
              {!COMMON_TIMEZONES.some((tz) => tz.value === timezone) && timezone && (
                <option value={timezone}>{timezone}</option>
              )}
              {COMMON_TIMEZONES.map((tz) => (
                <option key={tz.value} value={tz.value}>
                  {tz.label}
                </option>
              ))}
            </select>
          </div>
        )}
      </div>

      {/* Visible & Accessible Call Times Grid */}
      <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
        {timeFields.map((tf) => (
          <div key={tf.id} className="bg-[#0e1017] border border-zinc-800 rounded-xl p-2.5">
            <div className="flex items-center justify-between gap-1 mb-1.5">
              <label
                htmlFor={tf.id}
                className="text-[10px] font-mono font-bold uppercase tracking-wider text-zinc-300"
              >
                {tf.label} {tf.required && <span className="text-emerald-400">*</span>}
              </label>
              <span className="text-[10px] font-mono text-zinc-500 tabular-nums">
                {formatShowTimeReadout(tf.value, isTime24Hour)}
              </span>
            </div>
            <input
              id={tf.id}
              type="time"
              value={tf.value}
              onChange={(e) => tf.onChange(e.target.value)}
              aria-invalid={Boolean(tf.error)}
              className={`w-full min-h-[42px] bg-[#090a0f] border rounded-lg px-2.5 py-2 text-xs text-white font-mono [color-scheme:dark] tabular-nums focus:outline-none ${
                tf.error
                  ? 'border-rose-500 focus:border-rose-400'
                  : `border-zinc-800 hover:border-zinc-700 ${tf.accentClass || 'focus:border-[#8B5CF6]'}`
              }`}
            />
            {tf.error && (
              <p className="mt-1 text-[10px] font-mono text-rose-400">{tf.error.message}</p>
            )}
          </div>
        ))}
      </div>

      {/* Stage & Time Slot */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 bg-[#0e1017] border border-zinc-800 rounded-xl p-3.5">
        <div>
          <label
            htmlFor="field-stage-name"
            className="block text-[10px] font-mono font-bold text-zinc-400 mb-1.5 uppercase tracking-wider"
          >
            Designated Stage Name
          </label>
          <input
            id="field-stage-name"
            type="text"
            value={stageName}
            onChange={(e) => setStageName(e.target.value)}
            placeholder="e.g. Main Stage, Basement Room"
            className="w-full min-h-[42px] bg-[#090a0f] border border-zinc-800 focus:border-[#8B5CF6] rounded-lg px-3 py-2 text-xs text-white font-mono focus:outline-none"
          />
        </div>
        <div>
          <label
            htmlFor="field-time-slot"
            className="block text-[10px] font-mono font-bold text-zinc-400 mb-1.5 uppercase tracking-wider"
          >
            Timing Show Slot
          </label>
          <select
            id="field-time-slot"
            value={timeSlot}
            onChange={(e) => setTimeSlot(e.target.value)}
            className="w-full min-h-[42px] bg-[#090a0f] border border-zinc-800 focus:border-[#8B5CF6] rounded-lg px-3 py-2 text-xs text-white font-mono [color-scheme:dark] focus:outline-none cursor-pointer"
          >
            <option value="all-day">Full Day / Standard</option>
            <option value="early">Early Show (Matinee / Afternoon)</option>
            <option value="late">Late Show (Main Clubnight)</option>
          </select>
        </div>
      </div>

      {/* Support Lineup Builder */}
      <div className="bg-[#0e1017] border border-zinc-800 rounded-xl p-3.5 space-y-3">
        <div className="flex items-center justify-between gap-2 border-b border-zinc-800/80 pb-2.5">
          <div className="flex items-center gap-2">
            <Users className="w-4 h-4 text-[#8B5CF6]" />
            <span className="text-[11px] font-mono font-bold uppercase tracking-wider text-white">
              Support Lineup ({supportLineup.length})
            </span>
          </div>
          <button
            type="button"
            onClick={onAddSupportBand}
            className="min-h-[36px] inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/40 text-emerald-300 font-mono font-bold text-[10px] uppercase tracking-wider whitespace-nowrap cursor-pointer transition-colors"
          >
            <Plus className="w-3.5 h-3.5" />
            Add Support Act
          </button>
        </div>

        {supportLineup.length > 0 ? (
          <div className="space-y-2.5">
            {supportLineup.map((band, idx) => (
              <div
                key={`support-act-${idx}`}
                className="grid grid-cols-1 sm:grid-cols-12 gap-2 items-end bg-[#090a0f] border border-zinc-800 p-2.5 rounded-lg"
              >
                <div className="sm:col-span-5">
                  <label className="block text-[9px] font-mono text-zinc-400 mb-1 uppercase tracking-wider">
                    Band Name
                  </label>
                  <input
                    type="text"
                    value={band.name}
                    onChange={(e) => onUpdateSupportBand(idx, 'name', e.target.value)}
                    placeholder="e.g. Local Opener"
                    className="w-full min-h-[38px] bg-[#0e1017] border border-zinc-800 focus:border-[#8B5CF6] rounded px-2.5 py-1.5 text-xs text-white font-mono focus:outline-none"
                  />
                </div>
                <div className="sm:col-span-3">
                  <label className="block text-[9px] font-mono text-zinc-400 mb-1 uppercase tracking-wider">
                    Start
                  </label>
                  <input
                    type="time"
                    value={band.start_time || ''}
                    onChange={(e) => onUpdateSupportBand(idx, 'start_time', e.target.value)}
                    className="w-full min-h-[38px] bg-[#0e1017] border border-zinc-800 focus:border-[#8B5CF6] rounded px-2 py-1.5 text-xs text-white font-mono [color-scheme:dark] tabular-nums focus:outline-none"
                  />
                </div>
                <div className="sm:col-span-3">
                  <label className="block text-[9px] font-mono text-zinc-400 mb-1 uppercase tracking-wider">
                    End
                  </label>
                  <input
                    type="time"
                    value={band.end_time || ''}
                    onChange={(e) => onUpdateSupportBand(idx, 'end_time', e.target.value)}
                    className="w-full min-h-[38px] bg-[#0e1017] border border-zinc-800 focus:border-[#8B5CF6] rounded px-2 py-1.5 text-xs text-white font-mono [color-scheme:dark] tabular-nums focus:outline-none"
                  />
                </div>
                <div className="sm:col-span-1 flex justify-end">
                  <button
                    type="button"
                    onClick={() => onRemoveSupportBand(idx)}
                    aria-label={`Remove support act ${idx + 1}`}
                    className="min-w-[38px] min-h-[38px] flex items-center justify-center text-zinc-400 hover:text-rose-400 bg-zinc-900 hover:bg-rose-500/10 rounded-lg border border-zinc-800 transition-colors cursor-pointer"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        ) : (
          <div className="text-center py-5 border border-dashed border-zinc-800 rounded-lg bg-[#090a0f]/60">
            <p className="text-[11px] font-mono text-zinc-500">
              No support acts scheduled yet. Add openers or direct support above.
            </p>
          </div>
        )}
      </div>
    </div>
  );
}
