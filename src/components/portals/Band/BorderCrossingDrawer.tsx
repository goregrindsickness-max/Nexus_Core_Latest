import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowRight,
  CheckCircle2,
  ChevronRight,
  Circle,
  Download,
  Edit2,
  Globe,
  Package,
  Plus,
  ShieldCheck,
  Trash2,
  X,
} from 'lucide-react';
import { COUNTRIES } from '../../../constants/location';
import {
  formatCurrency,
  getCurrencySymbol,
  useLocalePreferences,
} from '../../../utils/localePreferences';
import {
  BorderCrossingLeg,
  DEFAULT_BORDER_CHECKLIST,
  GearManifestItem,
  exportGearManifestCsv,
  loadBorderChecklist,
  loadGearManifest,
  saveBorderChecklist,
  saveGearManifest,
} from '../../../utils/borderCrossingHelpers';

export interface BorderCrossingAlertPillProps {
  leg: BorderCrossingLeg;
  activeBandId?: string;
  onClick: (leg: BorderCrossingLeg) => void;
  compact?: boolean;
}

export function BorderCrossingAlertPill({
  leg,
  activeBandId,
  onClick,
  compact = false,
}: BorderCrossingAlertPillProps) {
  const checkedMap = useMemo(
    () => loadBorderChecklist(activeBandId, leg.id),
    [activeBandId, leg.id]
  );
  const completedCount = DEFAULT_BORDER_CHECKLIST.filter(
    (item) => checkedMap[item.id]
  ).length;
  const totalCount = DEFAULT_BORDER_CHECKLIST.length;
  const allReady = completedCount === totalCount;

  return (
    <div className={compact ? 'my-1.5' : 'flex items-center justify-center my-0.5'}>
      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          onClick(leg);
        }}
        className={`w-full flex items-center justify-between gap-2.5 rounded-xl border transition-all cursor-pointer text-left ${
          compact ? 'px-3 py-2 min-h-[40px]' : 'px-3.5 py-2.5 min-h-[42px]'
        } ${
          allReady
            ? 'bg-emerald-950/25 border-emerald-500/45 hover:border-emerald-400 text-emerald-100'
            : 'bg-gradient-to-r from-cyan-950/45 via-[#0b0d18] to-violet-950/45 border-cyan-500/45 hover:border-violet-400/80 text-cyan-100 shadow-[0_0_16px_rgba(34,211,238,0.12)]'
        }`}
      >
        <div className="flex items-center gap-2 min-w-0">
          <span
            className={`w-6 h-6 rounded-lg flex items-center justify-center shrink-0 border ${
              allReady
                ? 'bg-emerald-500/15 border-emerald-400/45 text-emerald-300'
                : 'bg-cyan-500/15 border-cyan-400/45 text-cyan-300'
            }`}
          >
            <Globe className="w-3.5 h-3.5" />
          </span>
          <span className="text-[10px] sm:text-[11px] font-mono font-bold uppercase tracking-wider truncate">
            {leg.pillText}
          </span>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <span
            className={`text-[10px] font-mono font-bold tabular-nums px-2 py-0.5 rounded-md border whitespace-nowrap ${
              allReady
                ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-300'
                : 'bg-violet-500/15 border-violet-400/40 text-violet-200'
            }`}
          >
            {completedCount}/{totalCount} Ready
          </span>
          <ChevronRight className="w-3.5 h-3.5 text-cyan-300 shrink-0" />
        </div>
      </button>
    </div>
  );
}

export interface BorderCrossingDrawerProps {
  leg: BorderCrossingLeg | null;
  activeBandId?: string;
  bandName?: string;
  preferredCurrency?: string;
  onClose: () => void;
  triggerNotification?: (msg: string) => void;
}

export default function BorderCrossingDrawer({
  leg,
  activeBandId,
  bandName = 'Artist',
  preferredCurrency,
  onClose,
  triggerNotification = () => {},
}: BorderCrossingDrawerProps) {
  const { preferences: localePrefs } = useLocalePreferences();
  const displayCurrency =
    preferredCurrency ||
    leg?.toShow?.settlement_currency ||
    leg?.toShow?.currency ||
    localePrefs.currency ||
    'USD';
  const currencySymbol = getCurrencySymbol(displayCurrency);

  const [checkedMap, setCheckedMap] = useState<Record<string, boolean>>({});
  const [gearItems, setGearItems] = useState<GearManifestItem[]>([]);

  // Gear add/edit form state
  const [editingItemId, setEditingItemId] = useState<string | null>(null);
  const [description, setDescription] = useState('');
  const [brandModel, setBrandModel] = useState('');
  const [serialNumber, setSerialNumber] = useState('');
  const [originCountry, setOriginCountry] = useState('US');
  const [declaredValue, setDeclaredValue] = useState('');
  const [quantity, setQuantity] = useState('1');

  useEffect(() => {
    if (!leg) return;
    setCheckedMap(loadBorderChecklist(activeBandId, leg.id));
    setGearItems(loadGearManifest(activeBandId));
    setOriginCountry(leg.fromCountry || 'US');
    setEditingItemId(null);
  }, [activeBandId, leg?.id]);

  useEffect(() => {
    if (!leg) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [leg, onClose]);

  const completedCount = useMemo(
    () => DEFAULT_BORDER_CHECKLIST.filter((i) => checkedMap[i.id]).length,
    [checkedMap]
  );
  const checklistPct = Math.round(
    (completedCount / DEFAULT_BORDER_CHECKLIST.length) * 100
  );

  const manifestTotals = useMemo(() => {
    let totalValue = 0;
    let totalQty = 0;
    gearItems.forEach((item) => {
      const qty = Math.max(1, Number(item.quantity) || 1);
      totalQty += qty;
      totalValue += (Number(item.declaredValue) || 0) * qty;
    });
    return { totalValue, totalQty };
  }, [gearItems]);

  if (!leg) return null;

  const handleToggleChecklist = (itemId: string) => {
    const next = { ...checkedMap, [itemId]: !checkedMap[itemId] };
    setCheckedMap(next);
    saveBorderChecklist(activeBandId, leg.id, next);
  };

  const resetForm = () => {
    setEditingItemId(null);
    setDescription('');
    setBrandModel('');
    setSerialNumber('');
    setOriginCountry(leg.fromCountry || 'US');
    setDeclaredValue('');
    setQuantity('1');
  };

  const handleSaveGearItem = (e: React.FormEvent) => {
    e.preventDefault();
    const cleanDesc = description.trim();
    const cleanBrand = brandModel.trim();
    if (!cleanDesc && !cleanBrand) {
      triggerNotification('Enter a gear description or brand/model.');
      return;
    }

    const parsedValue = Math.max(0, Number(declaredValue) || 0);
    const parsedQty = Math.max(1, Math.floor(Number(quantity) || 1));

    let nextList: GearManifestItem[];
    if (editingItemId) {
      nextList = gearItems.map((item) =>
        item.id === editingItemId
          ? {
              ...item,
              description: cleanDesc || cleanBrand,
              brandModel: cleanBrand,
              serialNumber: serialNumber.trim(),
              originCountry,
              declaredValue: parsedValue,
              quantity: parsedQty,
            }
          : item
      );
      triggerNotification('Updated gear manifest item.');
    } else {
      const newItem: GearManifestItem = {
        id: `gear_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
        description: cleanDesc || cleanBrand,
        brandModel: cleanBrand,
        serialNumber: serialNumber.trim(),
        originCountry,
        declaredValue: parsedValue,
        quantity: parsedQty,
      };
      nextList = [...gearItems, newItem];
      triggerNotification('Added item to Band Gear & Serial Manifest.');
    }

    setGearItems(nextList);
    saveGearManifest(activeBandId, nextList);
    resetForm();
  };

  const handleStartEditGear = (item: GearManifestItem) => {
    setEditingItemId(item.id);
    setDescription(item.description);
    setBrandModel(item.brandModel);
    setSerialNumber(item.serialNumber);
    setOriginCountry(item.originCountry || leg.fromCountry || 'US');
    setDeclaredValue(String(item.declaredValue ?? ''));
    setQuantity(String(item.quantity || 1));
  };

  const handleDeleteGearItem = (itemId: string) => {
    const nextList = gearItems.filter((item) => item.id !== itemId);
    setGearItems(nextList);
    saveGearManifest(activeBandId, nextList);
    if (editingItemId === itemId) resetForm();
    triggerNotification('Removed item from gear manifest.');
  };

  const handleExportCustomsCsv = () => {
    if (gearItems.length === 0) {
      triggerNotification('Add at least one gear item before exporting Customs CSV.');
      return;
    }
    const csv = exportGearManifestCsv({
      bandName,
      items: gearItems,
      currency: displayCurrency,
      leg,
    });
    try {
      const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
      const url = URL.createObjectURL(blob);
      const safeBand = bandName.replace(/[^a-zA-Z0-9_-]+/g, '_').toLowerCase();
      const filename = `${safeBand}_customs_manifest_${leg.fromCountry}_to_${leg.toCountry}.csv`;
      const link = document.createElement('a');
      link.href = url;
      link.setAttribute('download', filename);
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      triggerNotification(`Exported Customs CSV (${gearItems.length} gear items).`);
    } catch {
      triggerNotification('Could not trigger CSV download in this browser.');
    }
  };

  const selectableCountries = COUNTRIES.filter((c) => c.code !== 'OTHER');

  return (
    <div
      className="fixed inset-0 z-[10085] flex justify-end bg-black/75 backdrop-blur-sm"
      onClick={onClose}
    >
      <div
        className="w-full max-w-2xl bg-[#090a0f] border-l border-zinc-800 h-full flex flex-col shadow-2xl overflow-hidden text-zinc-100"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-5 py-4 border-b border-zinc-800 bg-[#0d0f17] flex items-start justify-between gap-3">
          <div className="min-w-0 space-y-1">
            <div className="flex items-center gap-2 text-cyan-300 text-[10px] font-mono font-bold uppercase tracking-widest">
              <Globe className="w-3.5 h-3.5 shrink-0" />
              <span>Cross-Border Advancing &amp; Customs Carnet</span>
            </div>
            <h2 className="text-base sm:text-lg font-display font-bold text-white flex flex-wrap items-center gap-2">
              <span>{leg.fromCountry}</span>
              <ArrowRight className="w-4 h-4 text-violet-400" />
              <span>{leg.toCountry}</span>
              <span className="text-xs font-mono font-normal text-zinc-400">
                ({leg.fromCountryName} → {leg.toCountryName})
              </span>
            </h2>
            <p className="text-[11px] font-mono text-zinc-400">
              {leg.fromShow.city || leg.fromShow.name} ({String(leg.fromShow.date).split('T')[0]}) →{' '}
              {leg.toShow.city || leg.toShow.name} ({String(leg.toShow.date).split('T')[0]}) ·{' '}
              <span className="tabular-nums text-cyan-300">
                {leg.gapDays} {leg.gapDays === 1 ? 'day' : 'days'} between dates
              </span>
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-lg text-zinc-400 hover:text-white hover:bg-zinc-800 transition-colors cursor-pointer shrink-0"
            aria-label="Close border crossing drawer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Scrollable Body */}
        <div className="flex-1 overflow-y-auto p-5 space-y-6">
          {/* 1. Interactive Border Checklist */}
          <section className="bg-[#0d0f17] border border-zinc-800/90 rounded-2xl p-4 space-y-3.5">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <ShieldCheck className="w-4 h-4 text-emerald-400 shrink-0" />
                <h3 className="text-xs font-display font-bold uppercase tracking-wider text-white">
                  Border Crossing Readiness Checklist
                </h3>
              </div>
              <span className="text-xs font-mono font-bold tabular-nums text-emerald-300">
                {completedCount} / {DEFAULT_BORDER_CHECKLIST.length} ({checklistPct}%)
              </span>
            </div>

            <div className="w-full h-1.5 rounded-full bg-zinc-900 overflow-hidden">
              <div
                className="h-full bg-gradient-to-r from-cyan-400 to-emerald-400 transition-all duration-300"
                style={{ width: `${checklistPct}%` }}
              />
            </div>

            <div className="space-y-2">
              {DEFAULT_BORDER_CHECKLIST.map((item) => {
                const isDone = Boolean(checkedMap[item.id]);
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => handleToggleChecklist(item.id)}
                    className={`w-full text-left p-3 rounded-xl border flex items-start gap-3 transition-colors cursor-pointer ${
                      isDone
                        ? 'bg-emerald-950/20 border-emerald-500/40 text-emerald-100'
                        : 'bg-[#090a0f] border-zinc-800 hover:border-cyan-500/45 text-zinc-200'
                    }`}
                  >
                    {isDone ? (
                      <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
                    ) : (
                      <Circle className="w-4 h-4 text-zinc-500 shrink-0 mt-0.5" />
                    )}
                    <div className="min-w-0">
                      <div
                        className={`text-xs font-mono font-bold leading-snug ${
                          isDone ? 'line-through text-emerald-200/80' : 'text-white'
                        }`}
                      >
                        {item.label}
                      </div>
                      <p className="text-[11px] text-zinc-400 mt-0.5 leading-snug">
                        {item.hint}
                      </p>
                    </div>
                  </button>
                );
              })}
            </div>
          </section>

          {/* 2. Band Gear & Serial Number Manifest (ATA Carnet Prep) */}
          <section className="bg-[#0d0f17] border border-zinc-800/90 rounded-2xl p-4 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <div className="flex items-center gap-2">
                  <Package className="w-4 h-4 text-violet-400 shrink-0" />
                  <h3 className="text-xs font-display font-bold uppercase tracking-wider text-white">
                    Band Gear &amp; Serial Manifest (ATA Carnet Prep)
                  </h3>
                </div>
                <p className="text-[11px] font-mono text-zinc-400 mt-0.5">
                  Band-wide inventory synced across all international crossings for {bandName}.
                </p>
              </div>
              <button
                type="button"
                onClick={handleExportCustomsCsv}
                disabled={gearItems.length === 0}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-cyan-500/15 hover:bg-cyan-500/25 border border-cyan-500/45 text-cyan-200 text-[10px] font-mono font-bold uppercase tracking-wider whitespace-nowrap disabled:opacity-40 transition-colors cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" />
                <span>Export Customs CSV</span>
              </button>
            </div>

            {/* Summary KPI Strip */}
            <div className="grid grid-cols-2 gap-3">
              <div className="bg-[#090a0f] border border-zinc-800 rounded-xl p-3">
                <span className="text-[10px] font-mono uppercase tracking-widest text-zinc-400 block">
                  Total Declared Value
                </span>
                <span className="text-lg font-display font-bold text-white tabular-nums mt-0.5 block">
                  {formatCurrency(manifestTotals.totalValue, displayCurrency)}
                </span>
              </div>
              <div className="bg-[#090a0f] border border-zinc-800 rounded-xl p-3">
                <span className="text-[10px] font-mono uppercase tracking-widest text-zinc-400 block">
                  Manifest Line Items / Units
                </span>
                <span className="text-lg font-display font-bold text-cyan-300 tabular-nums mt-0.5 block">
                  {gearItems.length} items · {manifestTotals.totalQty} units
                </span>
              </div>
            </div>

            {/* Add / Edit Gear Form */}
            <form
              onSubmit={handleSaveGearItem}
              className="bg-[#090a0f] border border-zinc-800 rounded-xl p-3 space-y-2.5"
            >
              <div className="flex items-center justify-between">
                <span className="text-[10px] font-mono font-bold uppercase tracking-widest text-violet-300">
                  {editingItemId ? 'Edit Manifest Item' : 'Add Gear to Serial Manifest'}
                </span>
                {editingItemId && (
                  <button
                    type="button"
                    onClick={resetForm}
                    className="text-[10px] font-mono text-zinc-400 hover:text-white cursor-pointer"
                  >
                    Cancel Edit
                  </button>
                )}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <div>
                  <label className="block text-[9px] font-mono uppercase tracking-wider text-zinc-400 mb-1">
                    Item / Gear Description
                  </label>
                  <input
                    type="text"
                    required
                    value={description}
                    onChange={(e) => setDescription(e.target.value)}
                    placeholder="e.g. Electric Guitar, Tube Amp Head"
                    className="w-full bg-[#0d0f17] border border-zinc-800 focus:border-violet-400 rounded-lg px-2.5 py-1.5 text-xs font-mono text-white placeholder:text-zinc-600 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-[9px] font-mono uppercase tracking-wider text-zinc-400 mb-1">
                    Brand &amp; Model
                  </label>
                  <input
                    type="text"
                    required
                    value={brandModel}
                    onChange={(e) => setBrandModel(e.target.value)}
                    placeholder="e.g. EVH 5150 III 100W"
                    className="w-full bg-[#0d0f17] border border-zinc-800 focus:border-violet-400 rounded-lg px-2.5 py-1.5 text-xs font-mono text-white placeholder:text-zinc-600 focus:outline-none"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                <div className="col-span-2 sm:col-span-1">
                  <label className="block text-[9px] font-mono uppercase tracking-wider text-zinc-400 mb-1">
                    Serial Number
                  </label>
                  <input
                    type="text"
                    value={serialNumber}
                    onChange={(e) => setSerialNumber(e.target.value)}
                    placeholder="SN-88412A"
                    className="w-full bg-[#0d0f17] border border-zinc-800 focus:border-violet-400 rounded-lg px-2.5 py-1.5 text-xs font-mono text-white placeholder:text-zinc-600 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-[9px] font-mono uppercase tracking-wider text-zinc-400 mb-1">
                    Origin Country
                  </label>
                  <select
                    value={originCountry}
                    onChange={(e) => setOriginCountry(e.target.value)}
                    className="w-full bg-[#0d0f17] border border-zinc-800 focus:border-violet-400 rounded-lg px-2 py-1.5 text-xs font-mono text-white focus:outline-none cursor-pointer"
                  >
                    {selectableCountries.map((c) => (
                      <option key={c.code} value={c.code}>
                        {c.code} — {c.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-[9px] font-mono uppercase tracking-wider text-zinc-400 mb-1">
                    Qty
                  </label>
                  <input
                    type="number"
                    min="1"
                    max="999"
                    value={quantity}
                    onChange={(e) => setQuantity(e.target.value)}
                    className="w-full bg-[#0d0f17] border border-zinc-800 focus:border-violet-400 rounded-lg px-2.5 py-1.5 text-xs font-mono tabular-nums text-white focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-[9px] font-mono uppercase tracking-wider text-zinc-400 mb-1">
                    Declared Value ({currencySymbol})
                  </label>
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    required
                    value={declaredValue}
                    onChange={(e) => setDeclaredValue(e.target.value)}
                    placeholder="1850"
                    className="w-full bg-[#0d0f17] border border-zinc-800 focus:border-violet-400 rounded-lg px-2.5 py-1.5 text-xs font-mono tabular-nums text-white placeholder:text-zinc-600 focus:outline-none"
                  />
                </div>
              </div>

              <button
                type="submit"
                className="w-full sm:w-auto inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-lg bg-violet-500 hover:bg-violet-400 text-white text-[11px] font-mono font-bold uppercase tracking-wider transition-colors cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>{editingItemId ? 'Save Changes' : 'Add to Manifest'}</span>
              </button>
            </form>

            {/* Gear Manifest Table */}
            <div className="overflow-x-auto -mx-1 px-1">
              <table className="w-full min-w-[520px] border-collapse text-left">
                <thead>
                  <tr className="border-b border-zinc-800 text-[10px] font-mono uppercase tracking-wider text-zinc-400">
                    <th className="py-2 pr-2">Item / Gear</th>
                    <th className="py-2 pr-2">Brand &amp; Model</th>
                    <th className="py-2 pr-2">Serial #</th>
                    <th className="py-2 pr-2">Origin</th>
                    <th className="py-2 pr-2 text-right">Declared Value</th>
                    <th className="py-2 text-right w-16">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-zinc-800/60 text-xs font-mono">
                  {gearItems.length === 0 ? (
                    <tr>
                      <td
                        colSpan={6}
                        className="py-6 text-center text-xs font-mono text-zinc-500"
                      >
                        No gear logged yet. Add instruments, amps, cymbals, and merch cases above to generate your ATA Carnet CSV.
                      </td>
                    </tr>
                  ) : (
                    gearItems.map((item) => {
                      const qty = Math.max(1, Number(item.quantity) || 1);
                      const lineVal = (Number(item.declaredValue) || 0) * qty;
                      return (
                        <tr key={item.id} className="hover:bg-zinc-900/40">
                          <td className="py-2 pr-2 text-white font-semibold">
                            {qty > 1 ? `${qty}× ` : ''}
                            {item.description}
                          </td>
                          <td className="py-2 pr-2 text-zinc-300">{item.brandModel || '—'}</td>
                          <td className="py-2 pr-2 text-cyan-300 tabular-nums">
                            {item.serialNumber || '—'}
                          </td>
                          <td className="py-2 pr-2 text-zinc-300">{item.originCountry || '—'}</td>
                          <td className="py-2 pr-2 text-right text-emerald-300 font-bold tabular-nums">
                            {formatCurrency(lineVal, displayCurrency)}
                          </td>
                          <td className="py-2 text-right">
                            <div className="inline-flex items-center gap-1">
                              <button
                                type="button"
                                onClick={() => handleStartEditGear(item)}
                                className="p-1 rounded text-zinc-400 hover:text-violet-300 hover:bg-violet-500/15 cursor-pointer"
                                title="Edit item"
                              >
                                <Edit2 className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => handleDeleteGearItem(item.id)}
                                className="p-1 rounded text-zinc-400 hover:text-rose-400 hover:bg-rose-500/15 cursor-pointer"
                                title="Remove item"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </section>
        </div>

        {/* Footer */}
        <div className="px-5 py-3.5 border-t border-zinc-800 bg-[#0d0f17] flex items-center justify-between gap-2">
          <span className="text-[10px] font-mono text-zinc-400">
            Progress auto-saved for {bandName}
          </span>
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 rounded-xl bg-zinc-800 hover:bg-zinc-700 text-white text-xs font-mono font-bold uppercase tracking-wider transition-colors cursor-pointer"
          >
            Done
          </button>
        </div>
      </div>
    </div>
  );
}
