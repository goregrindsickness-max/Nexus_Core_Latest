import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  Copy,
  Disc3,
  Guitar,
  Headphones,
  Layers,
  Mic,
  Mic2,
  Music2,
  Piano,
  Plus,
  Printer,
  Radio,
  Sliders,
  Sparkles,
  Trash2,
  Volume2,
  X,
  Zap,
} from 'lucide-react';
import { Show } from '../../../types';
import {
  STAGE_PLOT_PRESETS,
  STAGE_STAND_OPTIONS,
  STAGE_TOKEN_PALETTE,
  StageInputChannel,
  StagePlotData,
  StagePlotPresetKey,
  StageStandType,
  StageToken,
  StageTokenKind,
  autoPopulateInputsFromStagePlot,
  clampStageCoord,
  clearShowStagePlotOverride,
  createStagePlotPreset,
  createStageToken,
  formatFohSpecSheet,
  getTokenPaletteMeta,
  hasShowStagePlotOverride,
  loadStagePlot,
  saveStagePlot,
} from '../../../utils/stagePlotHelpers';

export interface StagePlotBuilderProps {
  activeBandId?: string;
  bandName?: string;
  show?: Show | null;
  triggerNotification?: (msg: string) => void;
  addLog?: (msg: string) => void;
  compactModal?: boolean;
  onClose?: () => void;
}

function renderTokenIcon(kind: StageTokenKind, className = 'w-4 h-4') {
  switch (kind) {
    case 'drum_kit':
      return <Disc3 className={className} />;
    case 'guitar_amp_l':
    case 'guitar_amp_r':
      return <Guitar className={className} />;
    case 'bass_rig':
      return <Volume2 className={className} />;
    case 'synth_sampler':
      return <Piano className={className} />;
    case 'drop_power':
      return <Zap className={className} />;
    case 'lead_vox':
      return <Mic className={className} />;
    case 'backing_vox':
      return <Mic2 className={className} />;
    case 'monitor_wedge':
      return <Radio className={className} />;
    case 'iem_rack':
      return <Headphones className={className} />;
    default:
      return <Music2 className={className} />;
  }
}

function getTokenAccentClasses(
  accent: 'violet' | 'cyan' | 'emerald' | 'amber' | 'rose',
  isSelected: boolean
): string {
  if (isSelected) {
    return 'bg-violet-600/35 border-violet-300 text-white shadow-[0_0_20px_rgba(139,92,246,0.55)] ring-2 ring-violet-400/60';
  }
  switch (accent) {
    case 'violet':
      return 'bg-[#131122]/95 border-violet-500/55 text-violet-100 hover:border-violet-300';
    case 'cyan':
      return 'bg-[#0b171d]/95 border-cyan-500/55 text-cyan-100 hover:border-cyan-300';
    case 'emerald':
      return 'bg-[#0a1a15]/95 border-emerald-500/55 text-emerald-100 hover:border-emerald-300';
    case 'amber':
      return 'bg-[#1c1509]/95 border-amber-500/55 text-amber-100 hover:border-amber-300';
    case 'rose':
      return 'bg-[#1c0e15]/95 border-rose-500/55 text-rose-100 hover:border-rose-300';
  }
}

export default function StagePlotBuilder({
  activeBandId,
  bandName = 'Artist',
  show = null,
  triggerNotification = () => {},
  addLog,
  compactModal = false,
  onClose,
}: StagePlotBuilderProps) {
  const showId = show?.id;
  const [useShowOverride, setUseShowOverride] = useState<boolean>(() =>
    hasShowStagePlotOverride(activeBandId, showId)
  );
  const [plot, setPlot] = useState<StagePlotData>(() =>
    loadStagePlot(activeBandId, useShowOverride ? showId : undefined)
  );
  const [selectedTokenId, setSelectedTokenId] = useState<string | null>(null);
  const [draggingTokenId, setDraggingTokenId] = useState<string | null>(null);
  const [justCopied, setJustCopied] = useState(false);
  const [printPreviewOpen, setPrintPreviewOpen] = useState(false);
  const [paperSize, setPaperSize] = useState<'letter' | 'a4'>('letter');

  const stageRef = useRef<HTMLDivElement | null>(null);
  const dragPointerOffsetRef = useRef<{ dx: number; dy: number }>({ dx: 0, dy: 0 });

  // Reload whenever activeBandId or showId changes so there is zero cross-band bleed
  useEffect(() => {
    const hasOverride = hasShowStagePlotOverride(activeBandId, showId);
    setUseShowOverride(hasOverride);
    const loaded = loadStagePlot(activeBandId, hasOverride ? showId : undefined);
    setPlot(loaded);
    setSelectedTokenId(null);
  }, [activeBandId, showId]);

  // Persist on plot changes
  const persistPlot = (next: StagePlotData, overrideFlag = useShowOverride) => {
    setPlot(next);
    saveStagePlot(activeBandId, next, overrideFlag && showId ? showId : undefined);
  };

  useEffect(() => {
    if (!compactModal || !onClose) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (printPreviewOpen) {
          setPrintPreviewOpen(false);
        } else {
          onClose();
        }
      }
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [compactModal, onClose, printPreviewOpen]);

  const selectedToken = useMemo(
    () => plot.tokens.find((t) => t.id === selectedTokenId) || null,
    [plot.tokens, selectedTokenId]
  );

  const showLabel = useMemo(() => {
    if (!show) return undefined;
    const parts = [show.festival_name || show.name, show.city, show.date].filter(Boolean);
    return parts.join(' • ');
  }, [show]);

  const backlinePalette = useMemo(
    () => STAGE_TOKEN_PALETTE.filter((p) => p.group === 'backline'),
    []
  );
  const vocalsMonitoringPalette = useMemo(
    () => STAGE_TOKEN_PALETTE.filter((p) => p.group === 'vocals_monitoring'),
    []
  );

  const handleToggleShowOverride = () => {
    if (!showId) return;
    if (useShowOverride) {
      clearShowStagePlotOverride(activeBandId, showId);
      setUseShowOverride(false);
      setPlot(loadStagePlot(activeBandId));
      setSelectedTokenId(null);
      triggerNotification('Reverted to Band Master Stage Plot.');
    } else {
      setUseShowOverride(true);
      saveStagePlot(activeBandId, plot, showId);
      triggerNotification(`Created show-specific Stage Plot for ${show?.name || 'this show'}.`);
    }
  };

  const handleApplyPreset = (presetKey: StagePlotPresetKey) => {
    const next = createStagePlotPreset(presetKey);
    persistPlot(next);
    setSelectedTokenId(null);
    const meta = STAGE_PLOT_PRESETS.find((p) => p.key === presetKey);
    triggerNotification(`Loaded preset: ${meta?.label || presetKey}`);
    addLog?.(`Applied stage plot preset (${meta?.label || presetKey})`);
  };

  const handleAddToken = (kind: StageTokenKind) => {
    const meta = getTokenPaletteMeta(kind);
    const sameKindCount = plot.tokens.filter((t) => t.kind === kind).length;
    const offsetX = sameKindCount > 0 ? ((sameKindCount % 3) - 1) * 9 : 0;
    const offsetY = sameKindCount > 0 ? Math.floor(sameKindCount / 3) * 8 : 0;
    const token = createStageToken(kind, {
      x: clampStageCoord(meta.defaultX + offsetX, 'x'),
      y: clampStageCoord(meta.defaultY + offsetY, 'y'),
      label: sameKindCount > 0 ? `${meta.defaultLabel} ${sameKindCount + 1}` : meta.defaultLabel,
    });
    const next: StagePlotData = {
      ...plot,
      tokens: [...plot.tokens, token],
      presetApplied: 'custom',
    };
    persistPlot(next);
    setSelectedTokenId(token.id);
  };

  const handleUpdateSelectedToken = (patch: Partial<StageToken>) => {
    if (!selectedTokenId) return;
    const next: StagePlotData = {
      ...plot,
      tokens: plot.tokens.map((t) =>
        t.id === selectedTokenId ? { ...t, ...patch } : t
      ),
      presetApplied: 'custom',
    };
    persistPlot(next);
  };

  const handleRemoveToken = (tokenId: string) => {
    const next: StagePlotData = {
      ...plot,
      tokens: plot.tokens.filter((t) => t.id !== tokenId),
      presetApplied: 'custom',
    };
    persistPlot(next);
    if (selectedTokenId === tokenId) setSelectedTokenId(null);
  };

  // Pointer drag handlers for desktop mouse & mobile touch
  const handleTokenPointerDown = (
    e: React.PointerEvent<HTMLButtonElement>,
    token: StageToken
  ) => {
    e.stopPropagation();
    setSelectedTokenId(token.id);
    const rect = stageRef.current?.getBoundingClientRect();
    if (!rect) return;
    const pointerX = ((e.clientX - rect.left) / rect.width) * 100;
    const pointerY = ((e.clientY - rect.top) / rect.height) * 100;
    dragPointerOffsetRef.current = {
      dx: token.x - pointerX,
      dy: token.y - pointerY,
    };
    setDraggingTokenId(token.id);
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // ignore if synthetic event
    }
  };

  const handleTokenPointerMove = (
    e: React.PointerEvent<HTMLButtonElement>,
    tokenId: string
  ) => {
    if (draggingTokenId !== tokenId) return;
    const rect = stageRef.current?.getBoundingClientRect();
    if (!rect || rect.width <= 0 || rect.height <= 0) return;
    const pointerX = ((e.clientX - rect.left) / rect.width) * 100;
    const pointerY = ((e.clientY - rect.top) / rect.height) * 100;
    const nextX = clampStageCoord(pointerX + dragPointerOffsetRef.current.dx, 'x');
    const nextY = clampStageCoord(pointerY + dragPointerOffsetRef.current.dy, 'y');

    setPlot((prev) => ({
      ...prev,
      tokens: prev.tokens.map((t) =>
        t.id === tokenId ? { ...t, x: nextX, y: nextY } : t
      ),
      presetApplied: 'custom',
    }));
  };

  const handleTokenPointerUp = (
    e: React.PointerEvent<HTMLButtonElement>,
    tokenId: string
  ) => {
    if (draggingTokenId !== tokenId) return;
    setDraggingTokenId(null);
    try {
      e.currentTarget.releasePointerCapture(e.pointerId);
    } catch {
      // ignore
    }
    saveStagePlot(activeBandId, plot, useShowOverride && showId ? showId : undefined);
  };

  // Input patch list handlers
  const handleAutoPopulateInputs = () => {
    const generated = autoPopulateInputsFromStagePlot(plot.tokens);
    const next: StagePlotData = { ...plot, inputs: generated };
    persistPlot(next);
    triggerNotification(`Auto-populated ${generated.length} input channels from Stage Plot.`);
    addLog?.(`Auto-populated ${generated.length} FOH input channels`);
  };

  const handleAddInputRow = () => {
    if (plot.inputs.length >= 24) {
      triggerNotification('Input patch list supports up to 24 channels.');
      return;
    }
    const nextChannel = plot.inputs.length + 1;
    const row: StageInputChannel = {
      id: `ch_${Date.now().toString(36)}_${nextChannel}`,
      channel: nextChannel,
      source: '',
      micOrDi: 'SM57',
      stand: 'Short Boom',
      phantom48v: false,
    };
    persistPlot({ ...plot, inputs: [...plot.inputs, row] });
  };

  const handleUpdateInputRow = (
    rowId: string,
    patch: Partial<StageInputChannel>
  ) => {
    const updated = plot.inputs.map((row) =>
      row.id === rowId ? { ...row, ...patch } : row
    );
    persistPlot({ ...plot, inputs: updated });
  };

  const handleDeleteInputRow = (rowId: string) => {
    const filtered = plot.inputs
      .filter((row) => row.id !== rowId)
      .map((row, idx) => ({ ...row, channel: idx + 1 }));
    persistPlot({ ...plot, inputs: filtered });
  };

  const handleCopyFohSpec = async () => {
    const text = formatFohSpecSheet({ bandName, showLabel, plot });
    try {
      await navigator.clipboard.writeText(text);
      setJustCopied(true);
      triggerNotification('Copied FOH Spec Sheet to clipboard.');
      setTimeout(() => setJustCopied(false), 2200);
    } catch {
      triggerNotification('Could not access clipboard.');
    }
  };

  const handleTriggerPrint = () => {
    try {
      window.print();
    } catch {
      triggerNotification('Print dialog unavailable in this browser.');
    }
  };

  const phantomChannelCount = useMemo(
    () => plot.inputs.filter((ch) => ch.phantom48v).length,
    [plot.inputs]
  );

  const builderContent = (
    <div className="space-y-4 text-zinc-100">
      {/* Header & Show Override Strip */}
      <div className="bg-[#090a0f] border border-zinc-800/80 rounded-2xl p-3.5 sm:p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <Layers className="w-4 h-4 text-violet-400 shrink-0" />
              <h3 className="text-sm font-display font-bold uppercase tracking-wider text-white truncate">
                Stage Plot &amp; Input Patch
              </h3>
            </div>
            <p className="text-[11px] font-mono text-zinc-400 mt-0.5 truncate">
              {showLabel
                ? useShowOverride
                  ? `Show Override · ${showLabel}`
                  : `Band Master Plot · Viewing for ${showLabel}`
                : `${bandName} · Band Master Technical Advancing Plot`}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {showId && (
              <button
                type="button"
                onClick={handleToggleShowOverride}
                className={`px-2.5 py-1.5 rounded-lg border text-[10px] font-mono font-bold uppercase tracking-wider whitespace-nowrap transition-colors cursor-pointer ${
                  useShowOverride
                    ? 'bg-violet-500/20 border-violet-400/60 text-violet-200 hover:bg-violet-500/30'
                    : 'bg-zinc-900 border-zinc-700 text-zinc-300 hover:border-violet-400/50 hover:text-white'
                }`}
              >
                {useShowOverride ? 'Reset to Master' : 'Customize for Show'}
              </button>
            )}
            <button
              type="button"
              onClick={handleCopyFohSpec}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/45 text-emerald-300 text-[10px] font-mono font-bold uppercase tracking-wider whitespace-nowrap transition-colors cursor-pointer"
            >
              {justCopied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
              <span>{justCopied ? 'Copied FOH Spec' : 'Copy FOH Spec Sheet'}</span>
            </button>
            <button
              type="button"
              onClick={() => setPrintPreviewOpen(true)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-cyan-500/15 hover:bg-cyan-500/25 border border-cyan-500/45 text-cyan-200 text-[10px] font-mono font-bold uppercase tracking-wider whitespace-nowrap transition-colors cursor-pointer"
            >
              <Printer className="w-3.5 h-3.5" />
              <span>Print / Export Stage Plot</span>
            </button>
          </div>
        </div>

        {/* 1-Tap Genre Quick-Presets */}
        <div className="pt-2 border-t border-zinc-800/80 flex flex-wrap items-center gap-2">
          <span className="text-[10px] font-mono uppercase tracking-widest text-zinc-400 mr-1">
            Quick Presets:
          </span>
          {STAGE_PLOT_PRESETS.map((preset) => {
            const isActive = plot.presetApplied === preset.key;
            return (
              <button
                key={preset.key}
                type="button"
                onClick={() => handleApplyPreset(preset.key)}
                title={preset.subtitle}
                className={`px-2.5 py-1.5 rounded-lg border text-[10px] font-mono font-bold uppercase tracking-wider whitespace-nowrap transition-colors cursor-pointer ${
                  isActive
                    ? 'bg-violet-500/25 border-violet-400 text-violet-100'
                    : 'bg-[#10121b] border-zinc-800 text-zinc-300 hover:border-violet-500/50 hover:text-white'
                }`}
              >
                {preset.label}
              </button>
            );
          })}
        </div>
      </div>

      {/* Interactive Stage Canvas + Token Palette & Inspector */}
      <div className="bg-[#090a0f] border border-zinc-800/80 rounded-2xl p-3.5 sm:p-4 space-y-3.5">
        {/* Stage Canvas */}
        <div
          ref={stageRef}
          onClick={() => setSelectedTokenId(null)}
          className="relative w-full aspect-[16/10] sm:aspect-[16/9] min-h-[260px] rounded-xl bg-[#090a0f] border border-zinc-800 overflow-hidden select-none"
          style={{
            backgroundImage:
              'linear-gradient(to right, rgba(148,163,184,0.08) 1px, transparent 1px), linear-gradient(to bottom, rgba(148,163,184,0.08) 1px, transparent 1px)',
            backgroundSize: '10% 10%',
          }}
          aria-label="Interactive stage floor grid"
        >
          {/* Upstage / Backline Edge */}
          <div className="absolute top-0 inset-x-0 px-3 py-1.5 bg-zinc-950/90 border-b border-zinc-800/80 flex items-center justify-between text-[9px] font-mono uppercase tracking-widest text-zinc-400 pointer-events-none z-10">
            <span>Stage Right / House L</span>
            <span className="text-violet-300 font-bold">Upstage / Backline</span>
            <span>Stage Left / House R</span>
          </div>

          {/* Centerline vertical guide */}
          <div className="absolute top-7 bottom-7 left-1/2 -translate-x-1/2 w-px border-l border-dashed border-zinc-800/90 pointer-events-none" />

          {/* Placed Stage Tokens */}
          {plot.tokens.map((token) => {
            const meta = getTokenPaletteMeta(token.kind);
            const isSelected = selectedTokenId === token.id;
            return (
              <button
                key={token.id}
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  setSelectedTokenId(token.id);
                }}
                onPointerDown={(e) => handleTokenPointerDown(e, token)}
                onPointerMove={(e) => handleTokenPointerMove(e, token.id)}
                onPointerUp={(e) => handleTokenPointerUp(e, token.id)}
                style={{
                  left: `${token.x}%`,
                  top: `${token.y}%`,
                }}
                className={`absolute -translate-x-1/2 -translate-y-1/2 touch-none px-2.5 py-1.5 rounded-lg border flex flex-col items-center gap-0.5 min-w-[68px] max-w-[136px] transition-shadow cursor-grab active:cursor-grabbing ${
                  draggingTokenId === token.id ? 'z-30 scale-105' : isSelected ? 'z-20' : 'z-10'
                } ${getTokenAccentClasses(meta.accent, isSelected)}`}
                title={`${token.label} — Drag to reposition or tap to inspect`}
              >
                <div className="flex items-center gap-1">
                  {renderTokenIcon(token.kind, 'w-3.5 h-3.5 shrink-0')}
                  {token.phantomPower && (
                    <span className="text-[8px] font-mono font-bold px-1 rounded bg-amber-500/25 border border-amber-400/50 text-amber-200 leading-tight">
                      +48V
                    </span>
                  )}
                </div>
                <span className="text-[9px] font-mono font-bold leading-tight text-center truncate w-full">
                  {token.label}
                </span>
              </button>
            );
          })}

          {plot.tokens.length === 0 && (
            <div className="absolute inset-0 flex items-center justify-center pointer-events-none px-6 text-center">
              <span className="text-xs font-mono text-zinc-500">
                Tap an element below or choose a genre preset to populate your stage plot.
              </span>
            </div>
          )}

          {/* Front of Stage / Audience Edge */}
          <div className="absolute bottom-0 inset-x-0 px-3 py-1.5 bg-emerald-950/50 border-t border-emerald-500/40 flex items-center justify-center text-[9px] font-mono font-bold uppercase tracking-[0.2em] text-emerald-300 pointer-events-none z-10">
            Front of Stage / Audience
          </div>
        </div>

        {/* Selected Element Compact Inspector */}
        {selectedToken ? (
          <div className="bg-[#10121c] border border-violet-500/45 rounded-xl p-3 flex flex-col sm:flex-row sm:items-center gap-2.5">
            <div className="flex items-center gap-2 flex-1 min-w-0">
              <div className="w-8 h-8 rounded-lg bg-violet-500/20 border border-violet-400/40 flex items-center justify-center text-violet-200 shrink-0">
                {renderTokenIcon(selectedToken.kind, 'w-4 h-4')}
              </div>
              <div className="flex-1 min-w-0">
                <label className="block text-[9px] font-mono uppercase tracking-widest text-zinc-400 mb-0.5">
                  Element Label (e.g. 5150 III + 4x12)
                </label>
                <input
                  type="text"
                  value={selectedToken.label}
                  onChange={(e) => handleUpdateSelectedToken({ label: e.target.value })}
                  placeholder="Enter gear or vocal label..."
                  className="w-full bg-[#090a0f] border border-zinc-700 focus:border-violet-400 rounded-lg px-2.5 py-1.5 text-xs font-mono text-white focus:outline-none"
                />
              </div>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              <span className="text-[10px] font-mono tabular-nums text-zinc-400 hidden md:inline">
                X:{Math.round(selectedToken.x)}% Y:{Math.round(selectedToken.y)}%
              </span>
              <button
                type="button"
                onClick={() =>
                  handleUpdateSelectedToken({ phantomPower: !selectedToken.phantomPower })
                }
                className={`px-2.5 py-1.5 rounded-lg border text-[10px] font-mono font-bold uppercase whitespace-nowrap transition-colors cursor-pointer ${
                  selectedToken.phantomPower
                    ? 'bg-amber-500/20 border-amber-400/70 text-amber-200'
                    : 'bg-[#090a0f] border-zinc-700 text-zinc-400 hover:text-zinc-200'
                }`}
              >
                +48V {selectedToken.phantomPower ? 'ON' : 'OFF'}
              </button>
              <button
                type="button"
                onClick={() => handleRemoveToken(selectedToken.id)}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-rose-500/15 hover:bg-rose-500/25 border border-rose-500/45 text-rose-300 text-[10px] font-mono font-bold uppercase whitespace-nowrap transition-colors cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>Remove</span>
              </button>
            </div>
          </div>
        ) : (
          <div className="text-[11px] font-mono text-zinc-400 flex items-center justify-between gap-2 px-1">
            <span>Drag any placed token to reposition. Tap a token to rename, toggle +48V, or remove.</span>
            <span className="tabular-nums text-zinc-500 shrink-0">{plot.tokens.length} placed</span>
          </div>
        )}

        {/* 1-Tap Addable Token Palette */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-3 pt-1">
          <div className="bg-[#0d0f17] border border-zinc-800/80 rounded-xl p-2.5 space-y-2">
            <span className="text-[10px] font-mono font-bold uppercase tracking-widest text-zinc-400 block">
              Backline &amp; Riser
            </span>
            <div className="flex flex-wrap gap-1.5">
              {backlinePalette.map((item) => (
                <button
                  key={item.kind}
                  type="button"
                  onClick={() => handleAddToken(item.kind)}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-[#090a0f] hover:bg-zinc-900 border border-zinc-800 hover:border-violet-500/50 text-[11px] font-mono text-zinc-200 whitespace-nowrap transition-colors cursor-pointer"
                >
                  {renderTokenIcon(item.kind, 'w-3.5 h-3.5 text-violet-300')}
                  <span>{item.defaultLabel}</span>
                  <Plus className="w-3 h-3 text-zinc-500" />
                </button>
              ))}
            </div>
          </div>

          <div className="bg-[#0d0f17] border border-zinc-800/80 rounded-xl p-2.5 space-y-2">
            <span className="text-[10px] font-mono font-bold uppercase tracking-widest text-zinc-400 block">
              Vocals &amp; Monitoring
            </span>
            <div className="flex flex-wrap gap-1.5">
              {vocalsMonitoringPalette.map((item) => (
                <button
                  key={item.kind}
                  type="button"
                  onClick={() => handleAddToken(item.kind)}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-[#090a0f] hover:bg-zinc-900 border border-zinc-800 hover:border-emerald-500/50 text-[11px] font-mono text-zinc-200 whitespace-nowrap transition-colors cursor-pointer"
                >
                  {renderTokenIcon(item.kind, 'w-3.5 h-3.5 text-emerald-300')}
                  <span>{item.defaultLabel}</span>
                  <Plus className="w-3 h-3 text-zinc-500" />
                </button>
              ))}
            </div>
          </div>
        </div>
      </div>

      {/* Paired Channel / Input Patch List (Ch 01–Ch 24) */}
      <div className="bg-[#090a0f] border border-zinc-800/80 rounded-2xl p-3.5 sm:p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <div className="flex items-center gap-2">
              <Sliders className="w-4 h-4 text-cyan-400 shrink-0" />
              <h4 className="text-xs font-display font-bold uppercase tracking-wider text-white">
                Channel / Input Patch List
              </h4>
              <span className="text-[10px] font-mono tabular-nums text-zinc-400">
                {plot.inputs.length} / 24 Ch · {phantomChannelCount} × +48V
              </span>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleAutoPopulateInputs}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-violet-500/20 hover:bg-violet-500/30 border border-violet-400/50 text-violet-100 text-[10px] font-mono font-bold uppercase tracking-wider whitespace-nowrap transition-colors cursor-pointer"
            >
              <Sparkles className="w-3.5 h-3.5 text-violet-300" />
              <span>Auto-Populate from Stage Plot</span>
            </button>
            <button
              type="button"
              disabled={plot.inputs.length >= 24}
              onClick={handleAddInputRow}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/45 text-emerald-300 text-[10px] font-mono font-bold uppercase tracking-wider whitespace-nowrap disabled:opacity-40 transition-colors cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Add Channel</span>
            </button>
          </div>
        </div>

        <div className="overflow-x-auto -mx-1 px-1">
          <table className="w-full min-w-[540px] border-collapse text-left">
            <thead>
              <tr className="border-b border-zinc-800 text-[10px] font-mono uppercase tracking-wider text-zinc-400">
                <th className="py-2 pr-2 w-14">Ch #</th>
                <th className="py-2 pr-2">Instrument / Source</th>
                <th className="py-2 pr-2">Mic / DI Type</th>
                <th className="py-2 pr-2 w-32">Stand</th>
                <th className="py-2 pr-2 w-16 text-center">+48V</th>
                <th className="py-2 w-9 text-right" aria-label="Remove" />
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-800/60">
              {plot.inputs.length === 0 ? (
                <tr>
                  <td
                    colSpan={6}
                    className="py-6 text-center text-xs font-mono text-zinc-500"
                  >
                    No input channels yet. Click &ldquo;Auto-Populate from Stage Plot&rdquo; or &ldquo;Add Channel&rdquo;.
                  </td>
                </tr>
              ) : (
                plot.inputs.map((row, idx) => (
                  <tr key={row.id} className="group hover:bg-zinc-900/40">
                    <td className="py-1.5 pr-2 font-mono text-xs font-bold tabular-nums text-cyan-300">
                      Ch {String(idx + 1).padStart(2, '0')}
                    </td>
                    <td className="py-1.5 pr-2">
                      <input
                        type="text"
                        value={row.source}
                        onChange={(e) =>
                          handleUpdateInputRow(row.id, { source: e.target.value })
                        }
                        placeholder="e.g. Kick In, Bass DI, Lead Vox"
                        className="w-full bg-[#0d0f17] border border-zinc-800 focus:border-cyan-400 rounded-md px-2 py-1 text-xs font-mono text-white placeholder:text-zinc-600 focus:outline-none"
                      />
                    </td>
                    <td className="py-1.5 pr-2">
                      <input
                        type="text"
                        value={row.micOrDi}
                        onChange={(e) =>
                          handleUpdateInputRow(row.id, { micOrDi: e.target.value })
                        }
                        placeholder="e.g. SM57, Beta 52, Active DI"
                        className="w-full bg-[#0d0f17] border border-zinc-800 focus:border-cyan-400 rounded-md px-2 py-1 text-xs font-mono text-zinc-200 placeholder:text-zinc-600 focus:outline-none"
                      />
                    </td>
                    <td className="py-1.5 pr-2">
                      <select
                        value={row.stand}
                        onChange={(e) =>
                          handleUpdateInputRow(row.id, {
                            stand: e.target.value as StageStandType,
                          })
                        }
                        className="w-full bg-[#0d0f17] border border-zinc-800 focus:border-cyan-400 rounded-md px-2 py-1 text-xs font-mono text-zinc-200 focus:outline-none cursor-pointer"
                      >
                        {STAGE_STAND_OPTIONS.map((opt) => (
                          <option key={opt} value={opt}>
                            {opt}
                          </option>
                        ))}
                      </select>
                    </td>
                    <td className="py-1.5 pr-2 text-center">
                      <button
                        type="button"
                        onClick={() =>
                          handleUpdateInputRow(row.id, { phantom48v: !row.phantom48v })
                        }
                        className={`px-2 py-1 rounded-md border text-[10px] font-mono font-bold tabular-nums transition-colors cursor-pointer ${
                          row.phantom48v
                            ? 'bg-amber-500/20 border-amber-400/70 text-amber-200'
                            : 'bg-[#0d0f17] border-zinc-800 text-zinc-500 hover:text-zinc-300'
                        }`}
                        aria-pressed={row.phantom48v}
                      >
                        48V
                      </button>
                    </td>
                    <td className="py-1.5 text-right">
                      <button
                        type="button"
                        onClick={() => handleDeleteInputRow(row.id)}
                        className="p-1 rounded-md text-zinc-500 hover:text-rose-400 hover:bg-rose-500/10 transition-colors cursor-pointer"
                        title="Remove channel"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        {/* Stage & Changeover Notes */}
        <div className="pt-2 border-t border-zinc-800/80">
          <label className="block text-[10px] font-mono uppercase tracking-widest text-zinc-400 mb-1">
            FOH / Monitor / Changeover Notes
          </label>
          <textarea
            rows={2}
            value={plot.stageNotes}
            onChange={(e) => persistPlot({ ...plot, stageNotes: e.target.value })}
            placeholder="Drum riser preferences, IEM split notes, shared backline or changeover details..."
            className="w-full bg-[#0d0f17] border border-zinc-800 focus:border-violet-400 rounded-xl px-3 py-2 text-xs font-mono text-zinc-200 placeholder:text-zinc-600 focus:outline-none resize-y"
          />
        </div>
      </div>

      {/* Print / Export Preview Modal (A4 & US Letter — uses window.print(), never window.open) */}
      {printPreviewOpen && (
        <div
          className="fixed inset-0 z-[10120] bg-black/85 backdrop-blur-sm flex items-center justify-center p-3 sm:p-6 overflow-y-auto"
          onClick={() => setPrintPreviewOpen(false)}
        >
          <div
            className="w-full max-w-3xl bg-[#090a0f] border border-zinc-700 rounded-2xl overflow-hidden shadow-2xl my-auto"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Non-printable toolbar */}
            <div className="print:hidden px-4 py-3 bg-[#0e1018] border-b border-zinc-800 flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Printer className="w-4 h-4 text-cyan-400" />
                <span className="text-xs font-display font-bold uppercase tracking-wider text-white">
                  Print Stage Plot &amp; Patch Sheet
                </span>
              </div>
              <div className="flex items-center gap-2">
                <div className="inline-flex rounded-lg bg-[#090a0f] border border-zinc-800 p-0.5 text-[10px] font-mono">
                  <button
                    type="button"
                    onClick={() => setPaperSize('letter')}
                    className={`px-2.5 py-1 rounded-md cursor-pointer ${
                      paperSize === 'letter'
                        ? 'bg-cyan-500/20 text-cyan-200 font-bold'
                        : 'text-zinc-400 hover:text-white'
                    }`}
                  >
                    US Letter
                  </button>
                  <button
                    type="button"
                    onClick={() => setPaperSize('a4')}
                    className={`px-2.5 py-1 rounded-md cursor-pointer ${
                      paperSize === 'a4'
                        ? 'bg-cyan-500/20 text-cyan-200 font-bold'
                        : 'text-zinc-400 hover:text-white'
                    }`}
                  >
                    A4
                  </button>
                </div>
                <button
                  type="button"
                  onClick={handleTriggerPrint}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-black text-[10px] font-mono font-bold uppercase tracking-wider cursor-pointer"
                >
                  <Printer className="w-3.5 h-3.5" />
                  <span>Print Now</span>
                </button>
                <button
                  type="button"
                  onClick={() => setPrintPreviewOpen(false)}
                  className="p-1.5 rounded-lg text-zinc-400 hover:text-white hover:bg-zinc-800 cursor-pointer"
                  aria-label="Close print preview"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            {/* Printable Sheet Surface */}
            <div
              className={`nexus-stage-plot-print-root bg-white text-zinc-950 p-5 sm:p-7 max-h-[78vh] overflow-y-auto ${
                paperSize === 'a4' ? 'nexus-paper-a4' : 'nexus-paper-letter'
              }`}
            >
              <div className="flex items-start justify-between border-b-2 border-zinc-900 pb-3 mb-4">
                <div>
                  <div className="text-[10px] font-mono uppercase tracking-widest text-zinc-500">
                    Technical Advancing Spec · {paperSize === 'a4' ? 'A4' : 'US Letter'}
                  </div>
                  <h2 className="text-xl font-display font-bold uppercase tracking-wide text-zinc-950">
                    {bandName} — Stage Plot &amp; Input List
                  </h2>
                  {showLabel && (
                    <div className="text-xs font-mono text-zinc-700 mt-0.5">{showLabel}</div>
                  )}
                </div>
                <div className="text-right text-[10px] font-mono text-zinc-600 tabular-nums">
                  <div>{plot.inputs.length} Channels</div>
                  <div>{phantomChannelCount} × +48V Phantom</div>
                </div>
              </div>

              {/* Clean High-Contrast Printable Stage Grid */}
              <div className="relative w-full aspect-[16/9] border-2 border-zinc-900 rounded-lg mb-5 overflow-hidden bg-zinc-50">
                <div className="absolute top-0 inset-x-0 px-3 py-1 bg-zinc-900 text-white text-[9px] font-mono uppercase tracking-widest flex justify-between">
                  <span>House Left / Stage R</span>
                  <span>Upstage / Backline</span>
                  <span>House Right / Stage L</span>
                </div>
                {plot.tokens.map((token) => (
                  <div
                    key={token.id}
                    style={{ left: `${token.x}%`, top: `${token.y}%` }}
                    className="absolute -translate-x-1/2 -translate-y-1/2 px-2 py-1 rounded border-2 border-zinc-900 bg-white text-zinc-950 text-[9px] font-mono font-bold text-center max-w-[125px]"
                  >
                    <div className="truncate">{token.label}</div>
                    {token.phantomPower && (
                      <div className="text-[8px] text-zinc-700 font-bold">+48V</div>
                    )}
                  </div>
                ))}
                <div className="absolute bottom-0 inset-x-0 px-3 py-1 bg-zinc-200 border-t border-zinc-900 text-zinc-900 text-[9px] font-mono font-bold uppercase tracking-widest text-center">
                  Front of Stage / Audience
                </div>
              </div>

              {/* Printable Input Patch Table */}
              <table className="w-full border-collapse text-left text-[11px] font-mono mb-4">
                <thead>
                  <tr className="border-b-2 border-zinc-900 uppercase text-[10px]">
                    <th className="py-1.5 pr-2 w-12">Ch</th>
                    <th className="py-1.5 pr-2">Instrument / Source</th>
                    <th className="py-1.5 pr-2">Mic / DI</th>
                    <th className="py-1.5 pr-2">Stand</th>
                    <th className="py-1.5 text-center w-12">+48V</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-zinc-300">
                  {plot.inputs.map((row, idx) => (
                    <tr key={row.id}>
                      <td className="py-1 pr-2 font-bold tabular-nums">
                        {String(idx + 1).padStart(2, '0')}
                      </td>
                      <td className="py-1 pr-2 font-semibold">{row.source || '—'}</td>
                      <td className="py-1 pr-2">{row.micOrDi || '—'}</td>
                      <td className="py-1 pr-2">{row.stand}</td>
                      <td className="py-1 text-center font-bold">
                        {row.phantom48v ? 'YES' : '—'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>

              {plot.stageNotes?.trim() && (
                <div className="border border-zinc-400 rounded p-2.5 text-[11px] font-mono">
                  <div className="font-bold uppercase text-[9px] text-zinc-600 mb-0.5">
                    Production &amp; Changeover Notes
                  </div>
                  <p className="whitespace-pre-wrap text-zinc-900">{plot.stageNotes}</p>
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );

  if (compactModal) {
    return (
      <div
        className="fixed inset-0 z-[10090] bg-black/80 backdrop-blur-sm flex items-center justify-center p-2.5 sm:p-5 overflow-y-auto"
        onClick={onClose}
      >
        <div
          className="w-full max-w-4xl max-h-[92vh] overflow-y-auto bg-[#06070b] border border-violet-500/40 rounded-2xl p-3.5 sm:p-5 shadow-2xl relative"
          onClick={(e) => e.stopPropagation()}
        >
          <div className="flex items-center justify-between gap-2 pb-3 mb-3 border-b border-zinc-800/80">
            <div className="flex items-center gap-2 min-w-0">
              <Layers className="w-4 h-4 text-violet-400 shrink-0" />
              <span className="text-xs font-mono font-bold uppercase tracking-widest text-violet-300 truncate">
                {bandName} · Technical Stage Plot
              </span>
            </div>
            {onClose && (
              <button
                type="button"
                onClick={onClose}
                className="p-1.5 rounded-lg text-zinc-400 hover:text-white hover:bg-zinc-800 transition-colors cursor-pointer"
                aria-label="Close Stage Plot"
              >
                <X className="w-4 h-4" />
              </button>
            )}
          </div>
          {builderContent}
        </div>
      </div>
    );
  }

  return builderContent;
}
