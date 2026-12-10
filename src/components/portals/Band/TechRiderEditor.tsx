import React from 'react';
import { Plus, Trash2, Sliders, Speaker, ShoppingBag, Coffee, Sparkles } from 'lucide-react';
import { TechRiderInputChannel, TechRiderSpecs } from '../../../types';

export const EMPTY_TECH_RIDER_SPECS: TechRiderSpecs = {
  stagePlotNotes: '',
  inputList: [],
  backlineRequirements: '',
  merchTableNeeds: '',
  hospitalityLodgingSpecs: '',
};

export function normalizeTechRiderSpecs(raw: any): TechRiderSpecs {
  if (!raw || typeof raw !== 'object') {
    return { ...EMPTY_TECH_RIDER_SPECS, inputList: [] };
  }
  let parsed = raw;
  if (typeof raw === 'string') {
    try {
      parsed = JSON.parse(raw);
    } catch {
      return { ...EMPTY_TECH_RIDER_SPECS, inputList: [] };
    }
  }
  const inputList: TechRiderInputChannel[] = Array.isArray(parsed.inputList)
    ? parsed.inputList.map((ch: any, idx: number) => ({
        channel: String(ch?.channel ?? `CH ${String(idx + 1).padStart(2, '0')}`),
        instrument: String(ch?.instrument ?? ''),
        micOrDi: String(ch?.micOrDi ?? ''),
        standOrNotes: String(ch?.standOrNotes ?? ''),
      }))
    : [];

  return {
    stagePlotNotes: String(parsed.stagePlotNotes || ''),
    inputList,
    backlineRequirements: String(parsed.backlineRequirements || ''),
    merchTableNeeds: String(parsed.merchTableNeeds || ''),
    hospitalityLodgingSpecs: String(parsed.hospitalityLodgingSpecs || ''),
    updatedAt: parsed.updatedAt ? String(parsed.updatedAt) : undefined,
  };
}

const STANDARD_4_PIECE_INPUTS: TechRiderInputChannel[] = [
  { channel: 'CH 01', instrument: 'Kick Drum', micOrDi: 'Beta 52A / D112', standOrNotes: 'Short Boom + Gate' },
  { channel: 'CH 02', instrument: 'Snare Top', micOrDi: 'SM57', standOrNotes: 'Rim Clip / Short Boom' },
  { channel: 'CH 03', instrument: 'Rack / Floor Toms', micOrDi: 'e604 / MD421', standOrNotes: 'Drum Clips' },
  { channel: 'CH 04', instrument: 'Overheads (L/R)', micOrDi: 'SM81 Pair', standOrNotes: '48V Phantom • Tall Booms' },
  { channel: 'CH 05', instrument: 'Bass Guitar', micOrDi: 'Active DI + Beta 52', standOrNotes: '48V Phantom • Pre-EQ Post' },
  { channel: 'CH 06', instrument: 'Guitar Amp L', micOrDi: 'SM57 + e906', standOrNotes: 'Stage Left Cab' },
  { channel: 'CH 07', instrument: 'Guitar Amp R', micOrDi: 'SM57 + e906', standOrNotes: 'Stage Right Cab' },
  { channel: 'CH 08', instrument: 'Lead Vocal', micOrDi: 'SM58 / Beta 58A', standOrNotes: 'Straight Stand + Monitor Mix 1' },
  { channel: 'CH 09', instrument: 'Backing Vocal', micOrDi: 'SM58', standOrNotes: 'Boom Stand + Monitor Mix 2' },
];

interface TechRiderEditorProps {
  value: TechRiderSpecs | null | undefined;
  onChange: (next: TechRiderSpecs) => void;
}

export const TechRiderEditor: React.FC<TechRiderEditorProps> = ({ value, onChange }) => {
  const specs = React.useMemo(() => normalizeTechRiderSpecs(value), [value]);

  const updateSpecs = (patch: Partial<TechRiderSpecs>) => {
    onChange({
      ...specs,
      ...patch,
      updatedAt: new Date().toISOString(),
    });
  };

  const handleAddChannel = () => {
    const nextNum = specs.inputList.length + 1;
    const nextChannel: TechRiderInputChannel = {
      channel: `CH ${String(nextNum).padStart(2, '0')}`,
      instrument: '',
      micOrDi: '',
      standOrNotes: '',
    };
    updateSpecs({ inputList: [...specs.inputList, nextChannel] });
  };

  const handleUpdateChannel = (
    idx: number,
    field: keyof TechRiderInputChannel,
    val: string
  ) => {
    const nextList = specs.inputList.map((row, i) =>
      i === idx ? { ...row, [field]: val } : row
    );
    updateSpecs({ inputList: nextList });
  };

  const handleRemoveChannel = (idx: number) => {
    updateSpecs({
      inputList: specs.inputList.filter((_, i) => i !== idx),
    });
  };

  const handleSeedTemplate = () => {
    updateSpecs({
      inputList: STANDARD_4_PIECE_INPUTS,
      stagePlotNotes:
        specs.stagePlotNotes ||
        'Drums center on riser if available. Guitar cabs Stage Left & Stage Right. Bass rig Stage Left next to drums. 3x Monitor wedges across downstage edge (or stereo IEM split at FOH).',
      backlineRequirements:
        specs.backlineRequirements ||
        '4-piece drum kit shell pack (22" kick, 12" rack, 16" floor, hardware stands) if fly-in date; 4x12 guitar cabs (16 ohm) + 8x10 or 4x10 bass cab.',
      merchTableNeeds:
        specs.merchTableNeeds ||
        '1x 8ft merch table near main room traffic with dedicated 15A power drop and ambient overhead light.',
      hospitalityLodgingSpecs:
        specs.hospitalityLodgingSpecs ||
        'Hot meal or $20/person buyout for 4 band + 1 crew, 12x bottled water on stage, clean towels, green room load-in access.',
    });
  };

  return (
    <div className="bg-[#09090b] border border-zinc-800 rounded-2xl p-4 sm:p-5 space-y-4 text-left">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-zinc-800/90 pb-3">
        <div>
          <h4 className="text-xs font-mono font-bold uppercase tracking-widest text-white flex items-center gap-2">
            <Sliders className="w-4 h-4 text-[#A855F7]" />
            <span>Structured Tech &amp; Hospitality Rider</span>
          </h4>
          <p className="text-[10.5px] text-zinc-400 font-sans mt-0.5">
            Automatically embedded into your 1-click EPK PDF and Promoter Advance Packets.
          </p>
        </div>

        <button
          type="button"
          onClick={handleSeedTemplate}
          className="px-3 py-1.5 rounded-lg bg-[#A855F7]/15 hover:bg-[#A855F7]/25 border border-[#A855F7]/40 text-[#A855F7] text-[10px] font-mono font-bold uppercase tracking-wider flex items-center gap-1.5 cursor-pointer transition-colors shrink-0"
        >
          <Sparkles className="w-3.5 h-3.5" />
          <span>Load Standard 4-Piece Patch</span>
        </button>
      </div>

      {/* Stage Plot & Backline */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
        <div className="space-y-1.5">
          <label className="text-[10px] font-mono text-zinc-400 uppercase tracking-widest font-bold flex items-center gap-1.5">
            <Sliders className="w-3 h-3 text-[#00ffcc]" />
            <span>Stage Plot &amp; Riser Notes</span>
          </label>
          <textarea
            rows={3}
            value={specs.stagePlotNotes}
            onChange={(e) => updateSpecs({ stagePlotNotes: e.target.value })}
            placeholder="Stage dimensions, drum riser placement, amp positions, monitor wedge / IEM split notes..."
            className="w-full bg-[#121216] border border-zinc-800 focus:border-[#00ffcc]/50 rounded-xl px-3 py-2 text-xs text-zinc-100 placeholder-zinc-600 focus:outline-none resize-y font-sans"
          />
        </div>

        <div className="space-y-1.5">
          <label className="text-[10px] font-mono text-zinc-400 uppercase tracking-widest font-bold flex items-center gap-1.5">
            <Speaker className="w-3 h-3 text-[#A855F7]" />
            <span>Backline &amp; Monitor Requirements</span>
          </label>
          <textarea
            rows={3}
            value={specs.backlineRequirements}
            onChange={(e) => updateSpecs({ backlineRequirements: e.target.value })}
            placeholder="Shared kit specs, cabs/ohms, snare/cymbal breakables, wedge mixes or wireless IEM frequencies..."
            className="w-full bg-[#121216] border border-zinc-800 focus:border-[#A855F7]/50 rounded-xl px-3 py-2 text-xs text-zinc-100 placeholder-zinc-600 focus:outline-none resize-y font-sans"
          />
        </div>
      </div>

      {/* Dynamic Input List */}
      <div className="bg-[#121216] border border-zinc-800/90 rounded-xl p-3.5 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <div className="text-[10px] font-mono font-bold uppercase tracking-widest text-zinc-300">
            Stage Input Patch List ({specs.inputList.length} Channels)
          </div>
          <button
            type="button"
            onClick={handleAddChannel}
            className="px-2.5 py-1 rounded-lg bg-[#00ffcc]/15 hover:bg-[#00ffcc]/25 border border-[#00ffcc]/40 text-[#00ffcc] text-[9.5px] font-mono font-bold uppercase tracking-wider flex items-center gap-1 cursor-pointer transition-colors"
          >
            <Plus className="w-3 h-3" />
            <span>Add Channel</span>
          </button>
        </div>

        {specs.inputList.length === 0 ? (
          <div className="text-[11px] font-mono text-zinc-500 border border-dashed border-zinc-800 rounded-lg py-4 px-3 text-center">
            No input channels defined yet. Add channels manually or click &ldquo;Load Standard 4-Piece Patch&rdquo;.
          </div>
        ) : (
          <div className="space-y-2">
            <div className="hidden sm:grid sm:grid-cols-12 gap-2 px-1 text-[9px] font-mono uppercase tracking-wider text-zinc-500 font-bold">
              <div className="col-span-2">Channel</div>
              <div className="col-span-3">Instrument / Source</div>
              <div className="col-span-3">Mic / DI</div>
              <div className="col-span-3">Stand / Notes</div>
              <div className="col-span-1 text-right">Del</div>
            </div>
            {specs.inputList.map((row, idx) => (
              <div
                key={`rider-ch-${idx}`}
                className="grid grid-cols-1 sm:grid-cols-12 gap-2 bg-[#18181b] border border-zinc-800/80 rounded-lg p-2 items-center"
              >
                <input
                  type="text"
                  value={row.channel}
                  onChange={(e) => handleUpdateChannel(idx, 'channel', e.target.value)}
                  placeholder="CH 01"
                  className="sm:col-span-2 bg-[#09090b] border border-zinc-800 focus:border-[#00ffcc]/50 rounded-md px-2 py-1.5 text-[11px] font-mono text-[#00ffcc] font-bold focus:outline-none"
                />
                <input
                  type="text"
                  value={row.instrument}
                  onChange={(e) => handleUpdateChannel(idx, 'instrument', e.target.value)}
                  placeholder="Kick / Vocal / DI"
                  className="sm:col-span-3 bg-[#09090b] border border-zinc-800 focus:border-[#00ffcc]/50 rounded-md px-2 py-1.5 text-[11px] font-sans text-zinc-100 focus:outline-none"
                />
                <input
                  type="text"
                  value={row.micOrDi}
                  onChange={(e) => handleUpdateChannel(idx, 'micOrDi', e.target.value)}
                  placeholder="SM57 / Active DI"
                  className="sm:col-span-3 bg-[#09090b] border border-zinc-800 focus:border-[#00ffcc]/50 rounded-md px-2 py-1.5 text-[11px] font-mono text-zinc-200 focus:outline-none"
                />
                <input
                  type="text"
                  value={row.standOrNotes || ''}
                  onChange={(e) => handleUpdateChannel(idx, 'standOrNotes', e.target.value)}
                  placeholder="Short Boom / 48V"
                  className="sm:col-span-3 bg-[#09090b] border border-zinc-800 focus:border-[#00ffcc]/50 rounded-md px-2 py-1.5 text-[11px] font-sans text-zinc-300 focus:outline-none"
                />
                <div className="sm:col-span-1 flex justify-end">
                  <button
                    type="button"
                    onClick={() => handleRemoveChannel(idx)}
                    className="p-1.5 rounded-md text-zinc-500 hover:text-[#E11D48] hover:bg-[#E11D48]/10 cursor-pointer transition-colors"
                    title="Remove channel"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Merch Table & Hospitality */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
        <div className="space-y-1.5">
          <label className="text-[10px] font-mono text-zinc-400 uppercase tracking-widest font-bold flex items-center gap-1.5">
            <ShoppingBag className="w-3 h-3 text-[#00ffcc]" />
            <span>Merch Table Needs</span>
          </label>
          <textarea
            rows={2}
            value={specs.merchTableNeeds}
            onChange={(e) => updateSpecs({ merchTableNeeds: e.target.value })}
            placeholder="Table size (e.g. 8ft), shore power, wall banner grid, seller pass..."
            className="w-full bg-[#121216] border border-zinc-800 focus:border-[#00ffcc]/50 rounded-xl px-3 py-2 text-xs text-zinc-100 placeholder-zinc-600 focus:outline-none resize-y font-sans"
          />
        </div>

        <div className="space-y-1.5">
          <label className="text-[10px] font-mono text-zinc-400 uppercase tracking-widest font-bold flex items-center gap-1.5">
            <Coffee className="w-3 h-3 text-[#E11D48]" />
            <span>Hospitality &amp; Lodging Specs</span>
          </label>
          <textarea
            rows={2}
            value={specs.hospitalityLodgingSpecs}
            onChange={(e) => updateSpecs({ hospitalityLodgingSpecs: e.target.value })}
            placeholder="Hot meals / buyouts, dietary restrictions, green room towels, water, hotel/lodging needs..."
            className="w-full bg-[#121216] border border-zinc-800 focus:border-[#E11D48]/50 rounded-xl px-3 py-2 text-xs text-zinc-100 placeholder-zinc-600 focus:outline-none resize-y font-sans"
          />
        </div>
      </div>
    </div>
  );
};

export default TechRiderEditor;
