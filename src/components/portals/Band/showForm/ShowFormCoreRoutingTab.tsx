import React from 'react';
import { AlertTriangle, Building, Calendar, Lock, MapPin, Megaphone, Plus } from 'lucide-react';
import { Show } from '../../../../types';
import {
  COUNTRIES,
  getRegionsForCountry,
  normalizeCountryCode,
  SHOW_TYPE_OPTIONS,
  ShowFormFieldError,
  VenueSuggestion,
} from './showFormConstants';

interface ShowFormCoreRoutingTabProps {
  isPublished: boolean;
  setIsPublished: (val: boolean) => void;
  eventScope: 'tour' | 'single';
  setEventScope: (val: 'tour' | 'single') => void;
  showType: 'headliner' | 'support' | 'opener' | 'festival';
  setShowType: (val: 'headliner' | 'support' | 'opener' | 'festival') => void;
  festivalName: string;
  setFestivalName: (val: string) => void;
  tourId: string;
  setTourId: (val: string) => void;
  uniqueTours: string[];
  name: string;
  onVenueSearch: (val: string) => void;
  showVenueDropdown: boolean;
  setShowVenueDropdown: (val: boolean) => void;
  isSearchingVenues: boolean;
  venueSuggestions: VenueSuggestion[];
  onSelectVenueSuggestion: (sug: VenueSuggestion) => void;
  date: string;
  setDate: (val: string) => void;
  venueAddress: string;
  setVenueAddress: (val: string) => void;
  city: string;
  setCity: (val: string) => void;
  stateProvince: string;
  setStateProvince: (val: string) => void;
  customStateMode: boolean;
  setCustomStateMode: (val: boolean) => void;
  country: string;
  setCountry: (val: string) => void;
  customCountryMode: boolean;
  setCustomCountryMode: (val: boolean) => void;
  existingDuplicateMatch: Show | null | undefined;
  errorsByField: Record<string, ShowFormFieldError>;
  clearFieldError: (field: string) => void;
}

export default function ShowFormCoreRoutingTab({
  isPublished,
  setIsPublished,
  eventScope,
  setEventScope,
  showType,
  setShowType,
  festivalName,
  setFestivalName,
  tourId,
  setTourId,
  uniqueTours,
  name,
  onVenueSearch,
  showVenueDropdown,
  setShowVenueDropdown,
  isSearchingVenues,
  venueSuggestions,
  onSelectVenueSuggestion,
  date,
  setDate,
  venueAddress,
  setVenueAddress,
  city,
  setCity,
  stateProvince,
  setStateProvince,
  customStateMode,
  setCustomStateMode,
  country,
  setCountry,
  customCountryMode,
  setCustomCountryMode,
  existingDuplicateMatch,
  errorsByField,
  clearFieldError,
}: ShowFormCoreRoutingTabProps) {
  const [isCustomTourMode, setIsCustomTourMode] = React.useState<boolean>(() => {
    if (!tourId) return uniqueTours.length === 0;
    return !uniqueTours.some((t) => t.toLowerCase() === tourId.toLowerCase());
  });

  React.useEffect(() => {
    if (uniqueTours.length === 0) {
      setIsCustomTourMode(true);
    } else if (tourId && !uniqueTours.some((t) => t.toLowerCase() === tourId.toLowerCase())) {
      setIsCustomTourMode(true);
    }
  }, [uniqueTours, tourId]);

  const nameError = errorsByField.name;
  const dateError = errorsByField.date;
  const normalizedCountry = normalizeCountryCode(country);
  const regionOptions = getRegionsForCountry(normalizedCountry);

  return (
    <div className="space-y-4">
      {/* Publish to Public Feed Toggle */}
      <div className="bg-[#0e1017] border border-zinc-800 rounded-xl p-3.5 flex items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <div
            className={`w-10 h-10 rounded-lg flex items-center justify-center border shrink-0 ${
              isPublished
                ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-400'
                : 'bg-amber-500/10 border-amber-500/35 text-amber-400'
            }`}
          >
            {isPublished ? <Megaphone className="w-4 h-4" /> : <Lock className="w-4 h-4" />}
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <span className="text-xs font-bold text-white">
                {isPublished ? 'Publish to Public Feed' : 'Working Draft / Embargoed'}
              </span>
              <span
                className={`text-[9px] font-mono font-bold px-2 py-0.5 rounded uppercase tracking-wider ${
                  isPublished
                    ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/35'
                    : 'bg-amber-500/15 text-amber-300 border border-amber-500/35'
                }`}
              >
                {isPublished ? 'PUBLIC LIVE' : 'PRIVATE'}
              </span>
            </div>
            <p className="text-[11px] text-zinc-400 mt-0.5">
              {isPublished
                ? 'Visible in upcoming shows across public feeds & tour directories.'
                : 'Kept inside your private band workspace until you publish.'}
            </p>
          </div>
        </div>
        <button
          type="button"
          role="switch"
          aria-checked={isPublished}
          aria-label="Publish to Public Feed"
          onClick={() => setIsPublished(!isPublished)}
          className={`relative inline-flex h-7 w-12 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 focus:outline-none focus:ring-2 focus:ring-[#8B5CF6] ${
            isPublished ? 'bg-emerald-500' : 'bg-zinc-700'
          }`}
        >
          <span
            className={`pointer-events-none inline-block h-6 w-6 transform rounded-full bg-white shadow transition duration-200 ${
              isPublished ? 'translate-x-5' : 'translate-x-0'
            }`}
          />
        </button>
      </div>

      {/* Event Scope & Show Type */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <div className="bg-[#0e1017] border border-zinc-800 rounded-xl p-3 space-y-2">
          <span className="text-[10px] font-mono font-bold uppercase tracking-widest text-zinc-400 block">
            Event Scope
          </span>
          <div className="grid grid-cols-2 gap-1.5">
            <button
              type="button"
              onClick={() => setEventScope('tour')}
              className={`min-h-[40px] px-2.5 text-[10px] font-mono font-black uppercase tracking-wider rounded-lg border transition-all whitespace-nowrap cursor-pointer ${
                eventScope === 'tour'
                  ? 'bg-[#8B5CF6] text-white border-[#8B5CF6] shadow-[0_0_14px_rgba(139,92,246,0.28)]'
                  : 'bg-[#090a0f] border-zinc-800 text-zinc-400 hover:border-zinc-700 hover:text-white'
              }`}
            >
              Tour Stop
            </button>
            <button
              type="button"
              onClick={() => setEventScope('single')}
              className={`min-h-[40px] px-2.5 text-[10px] font-mono font-black uppercase tracking-wider rounded-lg border transition-all whitespace-nowrap cursor-pointer ${
                eventScope === 'single'
                  ? 'bg-[#8B5CF6] text-white border-[#8B5CF6] shadow-[0_0_14px_rgba(139,92,246,0.28)]'
                  : 'bg-[#090a0f] border-zinc-800 text-zinc-400 hover:border-zinc-700 hover:text-white'
              }`}
            >
              One-Off / Festival
            </button>
          </div>
        </div>

        <div className="bg-[#0e1017] border border-zinc-800 rounded-xl p-3 space-y-2">
          <span className="text-[10px] font-mono font-bold uppercase tracking-widest text-zinc-400 block">
            Billing / Show Type
          </span>
          <div className="grid grid-cols-2 gap-1.5">
            {SHOW_TYPE_OPTIONS.map((opt) => (
              <button
                key={opt.value}
                type="button"
                onClick={() => setShowType(opt.value)}
                className={`min-h-[40px] px-2 text-[10px] font-mono font-bold uppercase tracking-wider rounded-lg border transition-all whitespace-nowrap cursor-pointer ${
                  showType === opt.value
                    ? 'bg-emerald-500/20 text-emerald-300 border-emerald-500/60'
                    : 'bg-[#090a0f] border-zinc-800 text-zinc-400 hover:border-zinc-700 hover:text-white'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Tour Grouping */}
      {eventScope === 'tour' && (
        <div className="bg-[#0e1017] border border-zinc-800 rounded-xl p-3.5 space-y-2">
          <div className="flex items-center justify-between gap-2">
            <label
              htmlFor="field-tour-grouping"
              className="text-[10px] font-mono font-bold uppercase tracking-widest text-zinc-400"
            >
              Tour Grouping (Optional)
            </label>
            {uniqueTours.length > 0 && (
              <button
                type="button"
                onClick={() => setIsCustomTourMode((prev) => !prev)}
                className="inline-flex items-center gap-1 text-[10px] font-mono font-bold text-[#8B5CF6] hover:text-violet-300 cursor-pointer"
              >
                <Plus className="w-3 h-3" />
                {isCustomTourMode ? 'Select Existing Tour' : 'Type New Tour Name'}
              </button>
            )}
          </div>

          {isCustomTourMode || uniqueTours.length === 0 ? (
            <input
              id="field-tour-grouping"
              type="text"
              value={tourId}
              onChange={(e) => setTourId(e.target.value)}
              placeholder="Enter tour name (e.g. Autumn Midwest Run)"
              className="w-full min-h-[42px] bg-[#090a0f] border border-zinc-800 focus:border-[#8B5CF6] rounded-lg px-3 py-2 text-xs text-white font-mono focus:outline-none"
            />
          ) : (
            <select
              id="field-tour-grouping"
              value={tourId}
              onChange={(e) => {
                if (e.target.value === '__new__') {
                  setIsCustomTourMode(true);
                  setTourId('');
                } else {
                  setTourId(e.target.value);
                }
              }}
              className="w-full min-h-[42px] bg-[#090a0f] border border-zinc-800 focus:border-[#8B5CF6] rounded-lg px-3 py-2 text-xs text-white font-mono focus:outline-none [color-scheme:dark] cursor-pointer"
            >
              <option value="">Standalone / Unassigned Tour</option>
              {uniqueTours.map((t) => (
                <option key={t} value={t}>
                  {t}
                </option>
              ))}
              <option value="__new__">+ Enter Custom Tour Name...</option>
            </select>
          )}
        </div>
      )}

      {/* Festival Name when Festival is active */}
      {(showType === 'festival' || festivalName.trim().length > 0) && (
        <div>
          <label
            htmlFor="field-festival-name"
            className="block text-[10px] font-mono font-bold text-emerald-400 mb-1.5 uppercase tracking-wider"
          >
            Festival Name
          </label>
          <input
            id="field-festival-name"
            type="text"
            value={festivalName}
            onChange={(e) => setFestivalName(e.target.value)}
            placeholder="e.g. Maryland Deathfest, Bloodstock Open Air"
            className="w-full min-h-[42px] bg-[#0e1017] border border-emerald-500/40 focus:border-emerald-400 rounded-lg px-3 py-2 text-xs text-white font-mono focus:outline-none"
          />
        </div>
      )}

      {/* Venue / Event Title & Date */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <div className="sm:col-span-2 relative">
          <label
            htmlFor="field-show-name"
            className="block text-[10px] font-mono font-bold text-zinc-400 mb-1.5 uppercase tracking-wider"
          >
            Venue or Event Name <span className="text-emerald-400">*</span>
          </label>
          <div className="relative">
            <Building className="absolute left-3 top-3 w-4 h-4 text-zinc-500 pointer-events-none" />
            <input
              id="field-show-name"
              type="text"
              value={name}
              onChange={(e) => {
                clearFieldError('name');
                onVenueSearch(e.target.value);
              }}
              onFocus={() => {
                if (name.length > 2) setShowVenueDropdown(true);
              }}
              onBlur={() => {
                setTimeout(() => setShowVenueDropdown(false), 200);
              }}
              placeholder="e.g. The Fillmore, St. Vitus Bar"
              aria-invalid={Boolean(nameError)}
              className={`w-full min-h-[42px] bg-[#0e1017] border rounded-lg pl-9 pr-3 py-2 text-xs text-white focus:outline-none transition-colors ${
                nameError
                  ? 'border-rose-500 focus:border-rose-400'
                  : 'border-zinc-800 hover:border-zinc-700 focus:border-[#8B5CF6]'
              }`}
            />

            {showVenueDropdown && name.length > 2 && (
              <div className="absolute z-[100] w-full mt-1 bg-[#141722] border border-zinc-700 rounded-lg shadow-2xl overflow-hidden font-mono top-full">
                {isSearchingVenues ? (
                  <div className="px-3 py-3 text-[10px] text-zinc-400 flex items-center gap-2">
                    <span className="w-3 h-3 rounded-full border-2 border-zinc-600 border-t-emerald-400 animate-spin" />
                    SCANNING REGISTRIES...
                  </div>
                ) : venueSuggestions.length > 0 ? (
                  <div className="max-h-52 overflow-y-auto">
                    {venueSuggestions.map((sug, i) => (
                      <button
                        key={`${sug.name}-${i}`}
                        type="button"
                        onMouseDown={(e) => {
                          e.preventDefault();
                          onSelectVenueSuggestion(sug);
                          clearFieldError('name');
                        }}
                        className="w-full text-left px-3 py-2 hover:bg-zinc-800/80 cursor-pointer border-b border-zinc-800/60 flex flex-col gap-0.5 transition-colors"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs text-white font-bold truncate">{sug.name}</span>
                          <span
                            className={`text-[9px] px-1.5 py-0.5 rounded uppercase font-bold shrink-0 ${
                              sug.source === 'directory'
                                ? 'bg-emerald-500/15 text-emerald-400'
                                : 'bg-violet-500/15 text-violet-300'
                            }`}
                          >
                            {sug.source === 'directory' ? 'Directory' : 'Map'}
                          </span>
                        </div>
                        <span className="text-[10px] text-zinc-400 truncate">
                          {[sug.address, sug.city, sug.state].filter(Boolean).join(', ')}
                        </span>
                      </button>
                    ))}
                  </div>
                ) : (
                  <div className="px-3 py-2.5 text-[10px] text-zinc-500 text-center">
                    No matching venue records — keep typing custom name
                  </div>
                )}
              </div>
            )}
          </div>
          {nameError && (
            <p className="mt-1 text-[11px] font-mono text-rose-400">{nameError.message}</p>
          )}
        </div>

        <div>
          <label
            htmlFor="field-show-date"
            className="block text-[10px] font-mono font-bold text-zinc-400 mb-1.5 uppercase tracking-wider"
          >
            Show Date <span className="text-emerald-400">*</span>
          </label>
          <div className="relative">
            <Calendar className="absolute left-3 top-3 w-4 h-4 text-zinc-500 pointer-events-none" />
            <input
              id="field-show-date"
              type="date"
              value={date}
              onChange={(e) => {
                clearFieldError('date');
                setDate(e.target.value);
              }}
              aria-invalid={Boolean(dateError)}
              className={`w-full min-h-[42px] bg-[#0e1017] border rounded-lg pl-9 pr-2.5 py-2 text-xs text-white font-mono [color-scheme:dark] focus:outline-none tabular-nums ${
                dateError
                  ? 'border-rose-500 focus:border-rose-400'
                  : 'border-zinc-800 hover:border-zinc-700 focus:border-[#8B5CF6]'
              }`}
            />
          </div>
          {dateError && (
            <p className="mt-1 text-[11px] font-mono text-rose-400">{dateError.message}</p>
          )}
        </div>
      </div>

      {/* Duplicate Event Match Warning */}
      {existingDuplicateMatch && (
        <div className="bg-amber-950/30 border border-amber-500/40 rounded-xl p-3 text-[11px] text-amber-200 font-mono flex items-start gap-2.5">
          <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
          <div>
            <div className="font-bold">Potential Existing Event Match</div>
            <p className="text-[10px] text-zinc-300 mt-0.5">
              An event at <strong className="text-white">{existingDuplicateMatch.name}</strong> on{' '}
              <strong className="text-white">{existingDuplicateMatch.date}</strong> already exists in your
              schedule.
            </p>
          </div>
        </div>
      )}

      {/* Address & Location */}
      <div className="bg-[#0e1017] border border-zinc-800 rounded-xl p-3.5 space-y-3">
        <div>
          <label
            htmlFor="field-venue-address"
            className="block text-[10px] font-mono font-bold text-zinc-400 mb-1.5 uppercase tracking-wider"
          >
            Venue Street Address
          </label>
          <div className="relative">
            <MapPin className="absolute left-3 top-3 w-4 h-4 text-zinc-500 pointer-events-none" />
            <input
              id="field-venue-address"
              type="text"
              value={venueAddress}
              onChange={(e) => setVenueAddress(e.target.value)}
              placeholder="e.g. 1805 Geary Blvd"
              className="w-full min-h-[42px] bg-[#090a0f] border border-zinc-800 hover:border-zinc-700 focus:border-[#8B5CF6] rounded-lg pl-9 pr-3 py-2 text-xs text-white focus:outline-none"
            />
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
          <div>
            <label
              htmlFor="field-city"
              className="block text-[10px] font-mono font-bold text-zinc-400 mb-1.5 uppercase tracking-wider"
            >
              City
            </label>
            <input
              id="field-city"
              type="text"
              value={city}
              onChange={(e) => setCity(e.target.value)}
              placeholder="Austin"
              className="w-full min-h-[42px] bg-[#090a0f] border border-zinc-800 hover:border-zinc-700 focus:border-[#8B5CF6] rounded-lg px-3 py-2 text-xs text-white font-mono focus:outline-none"
            />
          </div>

          <div>
            <label
              htmlFor="field-state"
              className="block text-[10px] font-mono font-bold text-zinc-400 mb-1.5 uppercase tracking-wider"
            >
              {regionOptions ? 'State / Province' : 'Region / State (Opt.)'}
            </label>
            {!regionOptions || customStateMode ? (
              <div className="relative">
                <input
                  id="field-state"
                  type="text"
                  value={stateProvince}
                  onChange={(e) => setStateProvince(e.target.value)}
                  placeholder={regionOptions ? 'State / Province' : 'e.g. Bavaria, Kanto, Greater London'}
                  className="w-full min-h-[42px] bg-[#090a0f] border border-zinc-800 focus:border-[#8B5CF6] rounded-lg pl-3 pr-14 py-2 text-xs text-white font-mono focus:outline-none"
                />
                {regionOptions && (
                  <button
                    type="button"
                    onClick={() => {
                      setCustomStateMode(false);
                      setStateProvince('');
                    }}
                    className="absolute right-1.5 top-1/2 -translate-y-1/2 text-[9px] font-mono text-emerald-400 hover:text-white bg-emerald-500/10 px-1.5 py-1 rounded uppercase cursor-pointer font-bold"
                  >
                    List
                  </button>
                )}
              </div>
            ) : (
              <select
                id="field-state"
                value={
                  regionOptions.some((s) => s.code.toUpperCase() === stateProvince.toUpperCase())
                    ? stateProvince.toUpperCase()
                    : ''
                }
                onChange={(e) => {
                  const val = e.target.value;
                  if (val === '__custom__') {
                    setCustomStateMode(true);
                    setStateProvince('');
                  } else {
                    setStateProvince(val);
                  }
                }}
                className="w-full min-h-[42px] bg-[#090a0f] border border-zinc-800 focus:border-[#8B5CF6] rounded-lg px-2.5 py-2 text-xs text-white font-mono [color-scheme:dark] focus:outline-none cursor-pointer"
              >
                <option value="">Select {normalizedCountry === 'CA' ? 'Province' : 'State'}...</option>
                <option value="__custom__">Custom / Other...</option>
                {regionOptions.map((state) => (
                  <option key={state.code} value={state.code}>
                    {state.code} - {state.name}
                  </option>
                ))}
              </select>
            )}
          </div>

          <div>
            <label
              htmlFor="field-country"
              className="block text-[10px] font-mono font-bold text-zinc-400 mb-1.5 uppercase tracking-wider"
            >
              Country
            </label>
            {customCountryMode ? (
              <div className="relative">
                <input
                  id="field-country"
                  type="text"
                  value={country}
                  onChange={(e) => setCountry(e.target.value)}
                  placeholder="e.g. DE, JP, Germany"
                  className="w-full min-h-[42px] bg-[#090a0f] border border-zinc-800 focus:border-[#8B5CF6] rounded-lg pl-3 pr-14 py-2 text-xs text-white font-mono focus:outline-none"
                />
                <button
                  type="button"
                  onClick={() => {
                    setCustomCountryMode(false);
                    setCountry('US');
                  }}
                  className="absolute right-1.5 top-1/2 -translate-y-1/2 text-[9px] font-mono text-emerald-400 hover:text-white bg-emerald-500/10 px-1.5 py-1 rounded uppercase cursor-pointer font-bold"
                >
                  List
                </button>
              </div>
            ) : (
              <select
                id="field-country"
                value={
                  COUNTRIES.some((c) => c.code === normalizedCountry)
                    ? normalizedCountry
                    : 'US'
                }
                onChange={(e) => {
                  const val = e.target.value;
                  if (val === '__custom__') {
                    setCustomCountryMode(true);
                    setCountry('');
                    setCustomStateMode(true);
                  } else {
                    setCountry(val);
                    const nextRegions = getRegionsForCountry(val);
                    setCustomStateMode(!nextRegions);
                    if (nextRegions && stateProvince && !nextRegions.some((r) => r.code === stateProvince.toUpperCase())) {
                      setStateProvince('');
                    }
                  }
                }}
                className="w-full min-h-[42px] bg-[#090a0f] border border-zinc-800 focus:border-[#8B5CF6] rounded-lg px-2.5 py-2 text-xs text-white font-mono [color-scheme:dark] focus:outline-none cursor-pointer"
              >
                {COUNTRIES.map((c) => (
                  <option key={c.code} value={c.code}>
                    {c.name} ({c.code})
                  </option>
                ))}
                <option value="__custom__">Custom / Other...</option>
              </select>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
