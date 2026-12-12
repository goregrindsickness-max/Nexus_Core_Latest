import React from 'react';
import { Coffee, Globe, Plus, ShieldAlert, Trash2, Users, Wrench } from 'lucide-react';
import { GuestListItem } from '../../../../types';

interface ShowFormAdvancingTabProps {
  tablesProvided: boolean;
  setTablesProvided: (val: boolean) => void;
  hangingGridsProvided: boolean;
  setHangingGridsProvided: (val: boolean) => void;
  shorePower: boolean;
  setShorePower: (val: boolean) => void;
  audioProductionRequirements: string;
  setAudioProductionRequirements: (val: string) => void;
  stageBacklineRequirements: string;
  setStageBacklineRequirements: (val: string) => void;
  promoterContact: string;
  setPromoterContact: (val: string) => void;
  parkingArrangements: string;
  setParkingArrangements: (val: string) => void;
  ageRestriction: 'all' | '18' | '21';
  setAgeRestriction: (val: 'all' | '18' | '21') => void;
  wifiNetwork: string;
  setWifiNetwork: (val: string) => void;
  wifiPassword: string;
  setWifiPassword: (val: string) => void;
  dinnerArrangements: string;
  setDinnerArrangements: (val: string) => void;
  localFoodNotes: string;
  setLocalFoodNotes: (val: string) => void;
  emergencyMedicalInfo: string;
  setEmergencyMedicalInfo: (val: string) => void;
  localPharmacyInfo: string;
  setLocalPharmacyInfo: (val: string) => void;
  isHuntingHospitals: boolean;
  emergencyLookupNotice: string | null;
  onAutoSuggestEmergency: () => void;
  guestList: GuestListItem[];
  tempGuestName: string;
  setTempGuestName: (val: string) => void;
  tempAdditionalCount: number;
  setTempAdditionalCount: (val: number) => void;
  onAddGuest: () => void;
  onRemoveGuest: (id: string) => void;
  isCommunitySubmitted: boolean;
  setIsCommunitySubmitted: (val: boolean) => void;
  additionalNotes: string;
  setAdditionalNotes: (val: string) => void;
}

export default function ShowFormAdvancingTab({
  tablesProvided,
  setTablesProvided,
  hangingGridsProvided,
  setHangingGridsProvided,
  shorePower,
  setShorePower,
  audioProductionRequirements,
  setAudioProductionRequirements,
  stageBacklineRequirements,
  setStageBacklineRequirements,
  promoterContact,
  setPromoterContact,
  parkingArrangements,
  setParkingArrangements,
  ageRestriction,
  setAgeRestriction,
  wifiNetwork,
  setWifiNetwork,
  wifiPassword,
  setWifiPassword,
  dinnerArrangements,
  setDinnerArrangements,
  localFoodNotes,
  setLocalFoodNotes,
  emergencyMedicalInfo,
  setEmergencyMedicalInfo,
  localPharmacyInfo,
  setLocalPharmacyInfo,
  isHuntingHospitals,
  emergencyLookupNotice,
  onAutoSuggestEmergency,
  guestList,
  tempGuestName,
  setTempGuestName,
  tempAdditionalCount,
  setTempAdditionalCount,
  onAddGuest,
  onRemoveGuest,
  isCommunitySubmitted,
  setIsCommunitySubmitted,
  additionalNotes,
  setAdditionalNotes,
}: ShowFormAdvancingTabProps) {
  return (
    <div className="space-y-5">
      {/* Venue Provisions & Production Specs */}
      <div className="bg-[#0e1017] border border-zinc-800 rounded-xl p-3.5 space-y-3.5">
        <div className="flex items-center gap-2 border-b border-zinc-800/80 pb-2">
          <Wrench className="w-4 h-4 text-[#8B5CF6]" />
          <span className="text-[11px] font-mono font-bold uppercase tracking-wider text-white">
            Venue Provisions &amp; Production Specs
          </span>
        </div>

        <div>
          <span className="block text-[10px] font-mono font-bold text-zinc-400 mb-2 uppercase tracking-wider">
            Merch &amp; Stage Utilities Provided
          </span>
          <div className="grid grid-cols-3 gap-2">
            <button
              type="button"
              onClick={() => setTablesProvided(!tablesProvided)}
              className={`min-h-[42px] rounded-lg border text-[11px] font-mono font-bold uppercase transition-colors cursor-pointer whitespace-nowrap ${
                tablesProvided
                  ? 'border-emerald-500/60 text-emerald-300 bg-emerald-500/15'
                  : 'border-zinc-800 text-zinc-400 hover:text-white bg-[#090a0f]'
              }`}
            >
              {tablesProvided ? '✓ Tables' : 'Tables'}
            </button>
            <button
              type="button"
              onClick={() => setHangingGridsProvided(!hangingGridsProvided)}
              className={`min-h-[42px] rounded-lg border text-[11px] font-mono font-bold uppercase transition-colors cursor-pointer whitespace-nowrap ${
                hangingGridsProvided
                  ? 'border-emerald-500/60 text-emerald-300 bg-emerald-500/15'
                  : 'border-zinc-800 text-zinc-400 hover:text-white bg-[#090a0f]'
              }`}
            >
              {hangingGridsProvided ? '✓ Grid' : 'Grid'}
            </button>
            <button
              type="button"
              onClick={() => setShorePower(!shorePower)}
              className={`min-h-[42px] rounded-lg border text-[11px] font-mono font-bold uppercase transition-colors cursor-pointer whitespace-nowrap ${
                shorePower
                  ? 'border-emerald-500/60 text-emerald-300 bg-emerald-500/15'
                  : 'border-zinc-800 text-zinc-400 hover:text-white bg-[#090a0f]'
              }`}
            >
              {shorePower ? '✓ Power' : 'Power'}
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label
              htmlFor="field-audio-specs"
              className="block text-[10px] font-mono font-bold text-zinc-400 mb-1.5 uppercase tracking-wider"
            >
              Audio / Production Specs
            </label>
            <textarea
              id="field-audio-specs"
              value={audioProductionRequirements}
              onChange={(e) => setAudioProductionRequirements(e.target.value)}
              placeholder="FOH console, input lists, monitor wedges/IEMs..."
              rows={3}
              className="w-full bg-[#090a0f] border border-zinc-800 focus:border-[#8B5CF6] rounded-lg p-2.5 text-xs text-white font-mono focus:outline-none resize-none"
            />
          </div>
          <div>
            <label
              htmlFor="field-backline-specs"
              className="block text-[10px] font-mono font-bold text-zinc-400 mb-1.5 uppercase tracking-wider"
            >
              Stage Backline Specs
            </label>
            <textarea
              id="field-backline-specs"
              value={stageBacklineRequirements}
              onChange={(e) => setStageBacklineRequirements(e.target.value)}
              placeholder="Cabs, drum shells, local hires..."
              rows={3}
              className="w-full bg-[#090a0f] border border-zinc-800 focus:border-[#8B5CF6] rounded-lg p-2.5 text-xs text-white font-mono focus:outline-none resize-none"
            />
          </div>
        </div>
      </div>

      {/* Contacts, Access, Hospitality & WiFi */}
      <div className="bg-[#0e1017] border border-zinc-800 rounded-xl p-3.5 space-y-3.5">
        <div className="flex items-center gap-2 border-b border-zinc-800/80 pb-2">
          <Coffee className="w-4 h-4 text-emerald-400" />
          <span className="text-[11px] font-mono font-bold uppercase tracking-wider text-white">
            Advancing, Access &amp; Hospitality
          </span>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label
              htmlFor="field-promoter-contact"
              className="block text-[10px] font-mono font-bold text-zinc-400 mb-1.5 uppercase tracking-wider"
            >
              Promoter Contact
            </label>
            <input
              id="field-promoter-contact"
              type="text"
              value={promoterContact}
              onChange={(e) => setPromoterContact(e.target.value)}
              placeholder="Name / phone / email"
              className="w-full min-h-[42px] bg-[#090a0f] border border-zinc-800 focus:border-[#8B5CF6] rounded-lg px-3 py-2 text-xs text-white font-mono focus:outline-none"
            />
          </div>

          <div>
            <label
              htmlFor="field-parking"
              className="block text-[10px] font-mono font-bold text-zinc-400 mb-1.5 uppercase tracking-wider"
            >
              Parking / Load Dock
            </label>
            <input
              id="field-parking"
              type="text"
              value={parkingArrangements}
              onChange={(e) => setParkingArrangements(e.target.value)}
              placeholder="Alley dock, street pass, trailer lot..."
              className="w-full min-h-[42px] bg-[#090a0f] border border-zinc-800 focus:border-[#8B5CF6] rounded-lg px-3 py-2 text-xs text-white font-mono focus:outline-none"
            />
          </div>

          <div>
            <label
              htmlFor="field-wifi-network"
              className="block text-[10px] font-mono font-bold text-zinc-400 mb-1.5 uppercase tracking-wider"
            >
              WiFi SSID
            </label>
            <input
              id="field-wifi-network"
              type="text"
              value={wifiNetwork}
              onChange={(e) => setWifiNetwork(e.target.value)}
              placeholder="Venue / Green Room WiFi"
              className="w-full min-h-[42px] bg-[#090a0f] border border-zinc-800 focus:border-[#8B5CF6] rounded-lg px-3 py-2 text-xs text-white font-mono focus:outline-none"
            />
          </div>

          <div>
            <label
              htmlFor="field-wifi-password"
              className="block text-[10px] font-mono font-bold text-zinc-400 mb-1.5 uppercase tracking-wider"
            >
              WiFi Password
            </label>
            <input
              id="field-wifi-password"
              type="text"
              value={wifiPassword}
              onChange={(e) => setWifiPassword(e.target.value)}
              placeholder="Passcode"
              className="w-full min-h-[42px] bg-[#090a0f] border border-zinc-800 focus:border-[#8B5CF6] rounded-lg px-3 py-2 text-xs text-emerald-300 font-mono focus:outline-none"
            />
          </div>
        </div>

        <div>
          <span className="block text-[10px] font-mono font-bold text-zinc-400 mb-1.5 uppercase tracking-wider">
            Age Restriction
          </span>
          <div className="grid grid-cols-3 gap-2">
            {(['all', '18', '21'] as const).map((restriction) => (
              <button
                key={restriction}
                type="button"
                onClick={() => setAgeRestriction(restriction)}
                className={`min-h-[40px] text-[10px] font-mono font-black uppercase rounded-lg border transition-colors cursor-pointer ${
                  ageRestriction === restriction
                    ? 'bg-[#8B5CF6] text-white border-[#8B5CF6]'
                    : 'bg-[#090a0f] border-zinc-800 text-zinc-400 hover:text-white'
                }`}
              >
                {restriction === 'all' ? 'All Ages' : restriction === '18' ? '18+' : '21+'}
              </button>
            ))}
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label
              htmlFor="field-dinner"
              className="block text-[10px] font-mono font-bold text-zinc-400 mb-1.5 uppercase tracking-wider"
            >
              Dinner Arrangements
            </label>
            <input
              id="field-dinner"
              type="text"
              value={dinnerArrangements}
              onChange={(e) => setDinnerArrangements(e.target.value)}
              placeholder="$20 Buyout, Venue Catering..."
              className="w-full min-h-[42px] bg-[#090a0f] border border-zinc-800 focus:border-amber-400 rounded-lg px-3 py-2 text-xs text-white font-mono focus:outline-none"
            />
          </div>

          <div>
            <label
              htmlFor="field-local-food"
              className="block text-[10px] font-mono font-bold text-zinc-400 mb-1.5 uppercase tracking-wider"
            >
              Local Food &amp; Late-Night Notes
            </label>
            <textarea
              id="field-local-food"
              value={localFoodNotes}
              onChange={(e) => setLocalFoodNotes(e.target.value)}
              rows={2}
              placeholder="Nearby spots open after set..."
              className="w-full bg-[#090a0f] border border-zinc-800 focus:border-amber-400 rounded-lg p-2.5 text-xs text-white font-mono focus:outline-none resize-none"
            />
          </div>
        </div>
      </div>

      {/* Emergency Medical & Pharmacy Lookup */}
      <div className="bg-[#0e1017] border border-zinc-800 rounded-xl p-3.5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-zinc-800/80 pb-2">
          <div className="flex items-center gap-2">
            <ShieldAlert className="w-4 h-4 text-rose-400" />
            <span className="text-[11px] font-mono font-bold uppercase tracking-wider text-white">
              Local Medical &amp; Pharmacy Intel
            </span>
          </div>
          <button
            type="button"
            onClick={onAutoSuggestEmergency}
            disabled={isHuntingHospitals}
            className="min-h-[36px] px-3 py-1 rounded-lg bg-rose-500/15 hover:bg-rose-500/25 border border-rose-500/40 text-rose-300 text-[10px] font-mono font-bold uppercase tracking-wider cursor-pointer disabled:opacity-50"
          >
            {isHuntingHospitals ? 'Scanning Maps...' : 'Auto-Fill Nearby ER'}
          </button>
        </div>

        {emergencyLookupNotice && (
          <div className="px-3 py-2 rounded-lg bg-amber-950/35 border border-amber-500/40 text-[11px] font-mono text-amber-200">
            {emergencyLookupNotice}
          </div>
        )}

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label
              htmlFor="field-er-info"
              className="block text-[10px] font-mono font-bold text-zinc-400 mb-1.5 uppercase tracking-wider"
            >
              Nearest Emergency Room
            </label>
            <textarea
              id="field-er-info"
              value={emergencyMedicalInfo}
              onChange={(e) => setEmergencyMedicalInfo(e.target.value)}
              rows={3}
              placeholder="Hospital name, address, phone..."
              className="w-full bg-[#090a0f] border border-zinc-800 focus:border-rose-400 rounded-lg p-2.5 text-xs text-white font-mono focus:outline-none resize-none"
            />
          </div>
          <div>
            <label
              htmlFor="field-pharmacy-info"
              className="block text-[10px] font-mono font-bold text-zinc-400 mb-1.5 uppercase tracking-wider"
            >
              Local Pharmacy
            </label>
            <textarea
              id="field-pharmacy-info"
              value={localPharmacyInfo}
              onChange={(e) => setLocalPharmacyInfo(e.target.value)}
              rows={3}
              placeholder="24h pharmacy name & street..."
              className="w-full bg-[#090a0f] border border-zinc-800 focus:border-rose-400 rounded-lg p-2.5 text-xs text-white font-mono focus:outline-none resize-none"
            />
          </div>
        </div>
      </div>

      {/* Guest List */}
      <div className="bg-[#0e1017] border border-zinc-800 rounded-xl p-3.5 space-y-3">
        <div className="flex items-center gap-2 border-b border-zinc-800/80 pb-2">
          <Users className="w-4 h-4 text-emerald-400" />
          <span className="text-[11px] font-mono font-bold uppercase tracking-wider text-white">
            Guest List Allocation ({guestList.length})
          </span>
        </div>

        {guestList.length > 0 && (
          <div className="border border-zinc-800 rounded-lg bg-[#090a0f] max-h-32 overflow-y-auto p-1.5 space-y-1">
            {guestList.map((g, gIdx) => (
              <div
                key={`${g.id}-${gIdx}`}
                className="flex justify-between items-center bg-[#0e1017] px-2.5 py-1.5 rounded border border-zinc-800/80 text-xs font-mono"
              >
                <span className="text-zinc-200 truncate">
                  {g.name} {g.additional_count > 0 ? `(+${g.additional_count})` : ''}
                </span>
                <button
                  type="button"
                  onClick={() => onRemoveGuest(g.id)}
                  aria-label={`Remove ${g.name}`}
                  className="p-1.5 text-zinc-500 hover:text-rose-400 rounded transition-colors cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            ))}
          </div>
        )}

        <div className="grid grid-cols-1 sm:grid-cols-12 gap-2 items-end">
          <div className="sm:col-span-5">
            <label
              htmlFor="field-guest-name"
              className="block text-[9px] font-mono text-zinc-400 mb-1 uppercase tracking-wider"
            >
              Guest Name
            </label>
            <input
              id="field-guest-name"
              type="text"
              value={tempGuestName}
              onChange={(e) => setTempGuestName(e.target.value)}
              placeholder="Enter VIP / guest name"
              className="w-full min-h-[40px] bg-[#090a0f] border border-zinc-800 focus:border-emerald-400 rounded-lg px-2.5 py-1.5 text-xs text-white font-mono focus:outline-none"
            />
          </div>
          <div className="sm:col-span-5">
            <span className="block text-[9px] font-mono text-zinc-400 mb-1 uppercase tracking-wider">
              Plus Ones
            </span>
            <div className="grid grid-cols-5 gap-1">
              {([0, 1, 2, 3, 4] as const).map((count) => (
                <button
                  key={count}
                  type="button"
                  onClick={() => setTempAdditionalCount(count)}
                  className={`min-h-[40px] text-[10px] font-mono rounded-lg border transition-colors cursor-pointer ${
                    tempAdditionalCount === count
                      ? 'bg-emerald-500/20 border-emerald-400 text-emerald-300 font-bold'
                      : 'bg-[#090a0f] border-zinc-800 text-zinc-400 hover:text-white'
                  }`}
                >
                  {count === 0 ? 'None' : `+${count}`}
                </button>
              ))}
            </div>
          </div>
          <div className="sm:col-span-2">
            <button
              type="button"
              onClick={onAddGuest}
              disabled={!tempGuestName.trim()}
              className="w-full min-h-[40px] flex items-center justify-center gap-1 bg-emerald-500/15 hover:bg-emerald-500/25 disabled:opacity-40 text-emerald-300 font-mono font-bold text-[10px] uppercase border border-emerald-500/40 rounded-lg cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              Add
            </button>
          </div>
        </div>
      </div>

      {/* Community Crowdsourced & Additional Notes */}
      <div className="bg-[#0e1017] border border-zinc-800 rounded-xl p-3.5 space-y-3">
        <label className="flex items-start gap-2.5 cursor-pointer select-none">
          <input
            type="checkbox"
            checked={isCommunitySubmitted}
            onChange={(e) => setIsCommunitySubmitted(e.target.checked)}
            className="mt-0.5 w-4 h-4 rounded border-zinc-700 bg-[#090a0f] accent-emerald-400 cursor-pointer"
          />
          <div>
            <span className="text-xs font-bold text-white flex items-center gap-1.5">
              <Globe className="w-3.5 h-3.5 text-emerald-400" />
              Submit as Community Crowdsourced Show
            </span>
            <p className="text-[10px] text-zinc-400 font-mono mt-0.5 leading-relaxed">
              Shares this stop to the public community directory while keeping it active in your
              band workspace.
            </p>
          </div>
        </label>

        <div>
          <label
            htmlFor="field-additional-notes"
            className="block text-[10px] font-mono font-bold text-zinc-400 mb-1.5 uppercase tracking-wider"
          >
            Additional Notes
          </label>
          <textarea
            id="field-additional-notes"
            value={additionalNotes}
            onChange={(e) => setAdditionalNotes(e.target.value)}
            placeholder="Merch cut details, loading dock notes, door codes..."
            rows={3}
            className="w-full bg-[#090a0f] border border-zinc-800 focus:border-[#8B5CF6] rounded-lg p-2.5 text-xs text-white font-mono focus:outline-none resize-none"
          />
        </div>
      </div>
    </div>
  );
}
