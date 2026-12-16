import React from 'react';
import { motion, AnimatePresence } from 'motion/react';
import {
  X,
  DollarSign,
  Package,
  Calendar,
  FileText,
  Plane,
  CheckSquare,
  Disc,
  Upload,
  Layers,
  TrendingUp,
  Share2,
  Download,
  RefreshCw,
  ShoppingCart,
} from 'lucide-react';
import { buildCsvString, triggerSafeFileDownload } from '../../utils/financeExport';
import { Band, Sale, Show } from '../../types';

export type QuickActionContextKey = 'home' | 'events' | 'sales' | 'finance' | 'studio';

export interface QuickActionDefinition {
  id: string;
  label: string;
  subtitle: string;
  accentClass: string;
  iconName:
    | 'pos'
    | 'show'
    | 'expense'
    | 'studio-session'
    | 'flight'
    | 'share-daysheet'
    | 'merch-item'
    | 'restock'
    | 'settlement'
    | 'export-ledger'
    | 'upload-stem'
    | 'upload-master';
}

export const QUICK_ACTION_CONTEXT_LABELS: Record<
  QuickActionContextKey,
  { title: string; badge: string }
> = {
  home: { title: 'Home Command', badge: 'Overview' },
  events: { title: 'Events & Routing', badge: 'Shows & Travel' },
  sales: { title: 'Sales & Merch', badge: 'POS & Stock' },
  finance: { title: 'Tour Finance', badge: 'Ledger & Settlements' },
  studio: { title: 'Song Studio', badge: 'Sessions & Masters' },
};

export function resolveQuickActionContext(
  activeTab?: string,
  dashboardV2ActiveNav?: string
): QuickActionContextKey {
  const tab = String(activeTab || '').toLowerCase();
  const subNav = String(dashboardV2ActiveNav || '').toUpperCase();

  if (tab === 'studio' || (tab === 'home-v2' && subNav === 'STUDIO')) {
    return 'studio';
  }
  if (tab === 'finance' || tab === 'reports' || (tab === 'home-v2' && subNav === 'FINANCE')) {
    return 'finance';
  }
  if (
    ['sales', 'new-sale', 'inventory', 'add-item', 'merchandise-printers'].includes(tab) ||
    (tab === 'home-v2' && (subNav === 'SALES' || subNav === 'MERCH'))
  ) {
    return 'sales';
  }
  if (['shows', 'flights', 'setlists', 'guestlist'].includes(tab)) {
    return 'events';
  }
  return 'home';
}

export function getQuickActionsForContext(ctx: QuickActionContextKey): QuickActionDefinition[] {
  switch (ctx) {
    case 'events':
      return [
        {
          id: 'add-show',
          label: 'Add Show',
          subtitle: 'Schedule venue & load-in times',
          accentClass: 'bg-emerald-500/15 text-emerald-400 border-emerald-500/30',
          iconName: 'show',
        },
        {
          id: 'add-flight',
          label: 'Add Flight / Travel',
          subtitle: 'Log crew flight or van leg',
          accentClass: 'bg-violet-500/15 text-violet-300 border-violet-500/30',
          iconName: 'flight',
        },
        {
          id: 'share-daysheet',
          label: 'Share Day Sheet',
          subtitle: 'Copy or share next show itinerary',
          accentClass: 'bg-cyan-500/15 text-cyan-300 border-cyan-500/30',
          iconName: 'share-daysheet',
        },
      ];

    case 'sales':
      return [
        {
          id: 'open-pos',
          label: 'Open Quick POS',
          subtitle: 'Ring up live merch or tickets',
          accentClass: 'bg-emerald-500/15 text-emerald-400 border-emerald-500/30',
          iconName: 'pos',
        },
        {
          id: 'log-merch-item',
          label: 'Log Merch Item',
          subtitle: 'Add new SKU to cargo inventory',
          accentClass: 'bg-violet-500/15 text-violet-300 border-violet-500/30',
          iconName: 'merch-item',
        },
        {
          id: 'restock-inventory',
          label: 'Restock Inventory',
          subtitle: 'Move stock from van to table',
          accentClass: 'bg-amber-500/15 text-amber-300 border-amber-500/30',
          iconName: 'restock',
        },
      ];

    case 'finance':
      return [
        {
          id: 'record-settlement',
          label: 'Record Settlement',
          subtitle: 'Log venue guarantee & merch cut',
          accentClass: 'bg-emerald-500/15 text-emerald-400 border-emerald-500/30',
          iconName: 'settlement',
        },
        {
          id: 'log-expense',
          label: 'Log Expense',
          subtitle: 'Add fuel, lodging, or crew payout',
          accentClass: 'bg-violet-500/15 text-violet-300 border-violet-500/30',
          iconName: 'expense',
        },
        {
          id: 'export-ledger',
          label: 'Export Ledger',
          subtitle: 'Download CSV of sales & expenses',
          accentClass: 'bg-cyan-500/15 text-cyan-300 border-cyan-500/30',
          iconName: 'export-ledger',
        },
      ];

    case 'studio':
      return [
        {
          id: 'new-studio-session',
          label: 'New Song Session',
          subtitle: 'Start multi-track stem workspace',
          accentClass: 'bg-emerald-500/15 text-emerald-400 border-emerald-500/30',
          iconName: 'studio-session',
        },
        {
          id: 'upload-stem',
          label: 'Upload Stem',
          subtitle: 'Add guitar, drum, or vocal track',
          accentClass: 'bg-violet-500/15 text-violet-300 border-violet-500/30',
          iconName: 'upload-stem',
        },
        {
          id: 'upload-master',
          label: 'Upload Master',
          subtitle: 'Archive WAV/MP3 bounce to vault',
          accentClass: 'bg-cyan-500/15 text-cyan-300 border-cyan-500/30',
          iconName: 'upload-master',
        },
      ];

    case 'home':
    default:
      return [
        {
          id: 'quick-merch-sale',
          label: 'Quick Merch Sale',
          subtitle: 'Open POS register immediately',
          accentClass: 'bg-emerald-500/15 text-emerald-400 border-emerald-500/30',
          iconName: 'pos',
        },
        {
          id: 'add-show',
          label: 'Add Show',
          subtitle: 'Book or log upcoming date',
          accentClass: 'bg-violet-500/15 text-violet-300 border-violet-500/30',
          iconName: 'show',
        },
        {
          id: 'log-expense',
          label: 'Log Expense',
          subtitle: 'Record tour cost in Finance',
          accentClass: 'bg-amber-500/15 text-amber-300 border-amber-500/30',
          iconName: 'expense',
        },
        {
          id: 'new-studio-session',
          label: 'New Studio Session',
          subtitle: 'Launch song stems & mix notes',
          accentClass: 'bg-cyan-500/15 text-cyan-300 border-cyan-500/30',
          iconName: 'studio-session',
        },
      ];
  }
}

export function getQuickActionIdsForContext(ctx: QuickActionContextKey): string[] {
  return getQuickActionsForContext(ctx).map((a) => a.id);
}

interface QuickShortcutsModalProps {
  isOpen: boolean;
  onClose: () => void;
  activeTab?: string;
  dashboardV2ActiveNav?: string;
  setDashboardV2ActiveNav?: (nav: any) => void;
  activeBand?: Band | null;
  shows?: Show[];
  sales?: Sale[];
  expenses?: any[];
  setActiveTab: (tab: string) => void;
  setEditingItem: (item: any) => void;
  setPendingOpenShowsForm: (val: boolean) => void;
  setModalType: (type: string) => void;
  setIsModalOpen: (open: boolean) => void;
  setPendingFlightIsAdding: (val: boolean) => void;
  setAutoOpenSettlementShowId?: (id: string | null) => void;
  triggerNotification: (msg: string) => void;
}

function renderActionIcon(iconName: QuickActionDefinition['iconName']) {
  const cls = 'w-4 h-4';
  switch (iconName) {
    case 'pos':
      return <ShoppingCart className={cls} />;
    case 'show':
      return <Calendar className={cls} />;
    case 'expense':
      return <DollarSign className={cls} />;
    case 'studio-session':
      return <Disc className={cls} />;
    case 'flight':
      return <Plane className={cls} />;
    case 'share-daysheet':
      return <Share2 className={cls} />;
    case 'merch-item':
      return <Package className={cls} />;
    case 'restock':
      return <RefreshCw className={cls} />;
    case 'settlement':
      return <TrendingUp className={cls} />;
    case 'export-ledger':
      return <Download className={cls} />;
    case 'upload-stem':
      return <Layers className={cls} />;
    case 'upload-master':
      return <Upload className={cls} />;
  }
}

export const QuickShortcutsModal: React.FC<QuickShortcutsModalProps> = ({
  isOpen,
  onClose,
  activeTab,
  dashboardV2ActiveNav,
  setDashboardV2ActiveNav,
  activeBand,
  shows = [],
  sales = [],
  expenses = [],
  setActiveTab,
  setEditingItem,
  setPendingOpenShowsForm,
  setModalType,
  setIsModalOpen,
  setPendingFlightIsAdding,
  setAutoOpenSettlementShowId,
  triggerNotification,
}) => {
  const contextKey = resolveQuickActionContext(activeTab, dashboardV2ActiveNav);
  const contextMeta = QUICK_ACTION_CONTEXT_LABELS[contextKey];
  const actions = getQuickActionsForContext(contextKey);

  const dispatchStudioQuickAction = (action: 'new-song' | 'upload-stem' | 'upload-master') => {
    const alreadyInStudio =
      activeTab === 'studio' ||
      (activeTab === 'home-v2' && dashboardV2ActiveNav === 'STUDIO');

    setActiveTab('studio');
    if (alreadyInStudio) {
      window.dispatchEvent(new CustomEvent('nexus_studio_quick_action', { detail: { action } }));
    } else {
      setTimeout(() => {
        window.dispatchEvent(
          new CustomEvent('nexus_studio_quick_action', { detail: { action } })
        );
      }, 120);
    }
  };

  const handleShareDaySheet = async () => {
    const sorted = [...shows].sort((a, b) =>
      String(a.show_date || a.date || '').localeCompare(String(b.show_date || b.date || ''))
    );
    const nowIso = new Date().toISOString().slice(0, 10);
    const targetShow =
      sorted.find((s) => String(s.show_date || s.date || '') >= nowIso) || sorted[0];

    if (!targetShow) {
      setPendingOpenShowsForm(true);
      setActiveTab('shows');
      triggerNotification('No scheduled shows yet — add a show to share its day sheet.');
      return;
    }

    const venue = targetShow.venue || targetShow.venue_name || 'Venue TBA';
    const city = targetShow.city || '';
    const date = targetShow.show_date || targetShow.date || 'Date TBA';
    const loadIn = (targetShow as any).load_in_time || (targetShow as any).load_in || 'TBA';
    const doors = (targetShow as any).doors_time || (targetShow as any).doors || 'TBA';
    const setTime = (targetShow as any).set_time || 'TBA';

    const summary = [
      `${activeBand?.name || 'Band'} — Day Sheet`,
      `Date: ${date}`,
      `Venue: ${venue}${city ? ` (${city})` : ''}`,
      `Load-In: ${loadIn} · Doors: ${doors} · Set: ${setTime}`,
    ].join('\n');

    if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
      try {
        await navigator.share({
          title: `${activeBand?.name || 'Band'} Day Sheet · ${date}`,
          text: summary,
        });
        triggerNotification(`Shared day sheet for ${venue}.`);
        return;
      } catch {
        // Fall through to clipboard copy
      }
    }

    if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
      try {
        await navigator.clipboard.writeText(summary);
        triggerNotification(`Copied day sheet for ${venue} to clipboard.`);
        return;
      } catch {}
    }

    setActiveTab('shows');
    triggerNotification(`Opened ${venue} schedule.`);
  };

  const handleExportLedger = async () => {
    const headers = ['Type', 'Date', 'Description', 'Category', 'Amount'];
    const rows: unknown[][] = [
      ...sales.map((s) => [
        'Sale',
        s.created_at || (s as any).date || '',
        s.item_name || 'Merch Sale',
        s.payment_method || 'POS',
        Number((s as any).total_amount ?? (s as any).total ?? 0),
      ]),
      ...expenses.map((ex) => [
        'Expense',
        ex.date || ex.created_at || '',
        ex.description || ex.title || 'Tour Expense',
        ex.category || 'General',
        -Math.abs(Number(ex.amount || 0)),
      ]),
    ];

    if (rows.length === 0) {
      triggerNotification('No sales or expense records found for this band yet.');
      return;
    }

    const csv = buildCsvString(headers, rows);
    const safeBand = String(activeBand?.name || 'band')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-');
    const filename = `${safeBand}-ledger-${new Date().toISOString().slice(0, 10)}.csv`;

    await triggerSafeFileDownload({
      content: csv,
      filename,
      mimeType: 'text/csv;charset=utf-8;',
      plainTextFallback: csv,
      triggerNotification,
    });
  };

  const handleActionClick = async (actionId: string) => {
    switch (actionId) {
      case 'quick-merch-sale':
      case 'open-pos':
        setActiveTab('new-sale');
        onClose();
        break;
      case 'add-show':
        setPendingOpenShowsForm(true);
        setActiveTab('shows');
        onClose();
        break;
      case 'add-flight':
        setPendingFlightIsAdding(true);
        setActiveTab('flights');
        onClose();
        break;
      case 'share-daysheet':
        onClose();
        await handleShareDaySheet();
        break;
      case 'log-merch-item':
        setEditingItem(null);
        setActiveTab('add-item');
        onClose();
        break;
      case 'restock-inventory':
        onClose();
        window.dispatchEvent(new CustomEvent('nexus_open_transfer', { detail: {} }));
        break;
      case 'record-settlement': {
        const unsettled = shows.find((s: any) => !s.is_settled && !s.settled) || shows[0];
        if (unsettled?.id) {
          setAutoOpenSettlementShowId?.(String(unsettled.id));
        } else {
          triggerNotification('Add a show first to record a settlement.');
        }
        setActiveTab('shows');
        onClose();
        break;
      }
      case 'log-expense':
        setActiveTab('home-v2');
        setDashboardV2ActiveNav?.('FINANCE');
        onClose();
        break;
      case 'export-ledger':
        onClose();
        await handleExportLedger();
        break;
      case 'new-studio-session':
        onClose();
        dispatchStudioQuickAction('new-song');
        break;
      case 'upload-stem':
        onClose();
        dispatchStudioQuickAction('upload-stem');
        break;
      case 'upload-master':
        onClose();
        dispatchStudioQuickAction('upload-master');
        break;
      default:
        onClose();
    }
  };

  return (
    <AnimatePresence>
      {isOpen && (
        <motion.div
          key="quick-action-backdrop"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          onClick={onClose}
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-3 sm:p-4 bg-black/85 backdrop-blur-md"
        >
          <motion.div
            key="quick-action-body"
            initial={{ scale: 0.96, opacity: 0, y: 20 }}
            animate={{ scale: 1, opacity: 1, y: 0 }}
            exit={{ scale: 0.96, opacity: 0, y: 20 }}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md bg-[#090a0f] border border-emerald-400/25 rounded-3xl p-5 shadow-[0_24px_60px_rgba(0,0,0,0.9)] flex flex-col space-y-4 relative overflow-hidden"
          >
            <div className="absolute top-0 left-0 right-0 h-[2px] bg-gradient-to-r from-emerald-400/50 via-violet-400/50 to-emerald-400/50" />

            {/* Header */}
            <div className="flex items-start justify-between gap-3 pb-3 border-b border-zinc-800/80">
              <div className="space-y-1 min-w-0">
                <div className="flex items-center gap-2 flex-wrap">
                  <h3 className="font-display font-black text-sm uppercase tracking-wider text-white">
                    {contextMeta.title}
                  </h3>
                  <span className="px-2 py-0.5 rounded-full bg-emerald-400/15 border border-emerald-400/30 text-[10px] font-mono font-bold uppercase text-emerald-300">
                    {contextMeta.badge}
                  </span>
                </div>
                <p className="text-xs text-zinc-400 truncate">
                  {activeBand?.name ? `${activeBand.name} · Quick Actions` : 'Quick Actions'}
                </p>
              </div>
              <button
                type="button"
                onClick={onClose}
                aria-label="Close quick actions"
                className="w-10 h-10 rounded-xl bg-zinc-900 border border-zinc-800 text-zinc-400 hover:text-white cursor-pointer flex items-center justify-center shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Context-Aware Primary Actions */}
            <div className="space-y-2.5">
              {actions.map((action) => (
                <button
                  key={action.id}
                  type="button"
                  onClick={() => void handleActionClick(action.id)}
                  className="w-full min-h-[54px] group flex items-center gap-3.5 p-3 rounded-2xl bg-[#10121a] border border-zinc-800/90 hover:border-emerald-400/40 hover:bg-emerald-400/5 text-left transition-all cursor-pointer"
                >
                  <div
                    className={`w-10 h-10 rounded-xl border flex items-center justify-center shrink-0 ${action.accentClass}`}
                  >
                    {renderActionIcon(action.iconName)}
                  </div>
                  <div className="min-w-0 flex-1">
                    <h4 className="font-sans font-bold text-sm text-zinc-100 group-hover:text-white transition-colors truncate">
                      {action.label}
                    </h4>
                    <p className="text-xs text-zinc-400 truncate mt-0.5">{action.subtitle}</p>
                  </div>
                </button>
              ))}
            </div>

            {/* Compact Secondary Utilities */}
            <div className="pt-2 border-t border-zinc-800/80 grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => {
                  setModalType('note');
                  setIsModalOpen(true);
                  onClose();
                }}
                className="min-h-[44px] px-3 py-2 rounded-xl bg-[#0d0f17] border border-zinc-800 hover:border-violet-400/40 text-xs font-semibold text-zinc-300 hover:text-white flex items-center justify-center gap-2 cursor-pointer transition-colors whitespace-nowrap"
              >
                <FileText className="w-3.5 h-3.5 text-violet-400 shrink-0" />
                <span>Tour Note</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setActiveTab('checklist');
                  onClose();
                }}
                className="min-h-[44px] px-3 py-2 rounded-xl bg-[#0d0f17] border border-zinc-800 hover:border-emerald-400/40 text-xs font-semibold text-zinc-300 hover:text-white flex items-center justify-center gap-2 cursor-pointer transition-colors whitespace-nowrap"
              >
                <CheckSquare className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                <span>Checklist</span>
              </button>
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
};

export default QuickShortcutsModal;
