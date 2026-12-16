import React, { useState, useMemo, useEffect } from 'react';
import { 
  ArrowLeft, Download, TrendingUp, TrendingDown, DollarSign, 
  Package, AlertTriangle, AlertCircle, ChevronDown, ChevronUp, 
  Info, Plus, Trash2, PieChart, Users, BarChart2, Globe, Star, Check,
  Settings, Sliders, ChevronLeft, Compass
} from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';
import { ResponsiveContainer, ComposedChart, Bar, Line, XAxis, YAxis, Tooltip } from 'recharts';
import { BandExpense, Sale, Show, InventoryItem, ShowSettlementRecord } from '../../../types';
import ExportReportsSetup from './ExportReportsSetup';
import BookingAdvisorAnalytics from './BookingAdvisorAnalytics';
import InfoTip from '../../InfoTip';
import { V2ExpandableCard } from '../../V2ExpandableCard';
import {
  useLocalePreferences,
  formatCurrency,
  getCurrencySymbol,
  groupAmountsByCurrency,
  formatMultiCurrencyTotals,
  isZeroDecimalCurrency,
} from '../../../utils/localePreferences';
import {
  convertCurrencyAmount,
  computeConvertedTotal,
  getLiveTodayDate,
  filterRecordsByTimeframe,
  filterExpensesForBand,
  filterRecordsForBand,
  deriveTeamSplitMembers,
  getTeamSplitsStorageKey,
  computeLocationYieldFromShows,
  computePromoterSplitsVarianceFromSettlements,
  computeStockVelocityRunway,
  safeFiniteNumber,
  safeDivide,
  safePercentage,
  clampSplitRate,
} from '../../../utils/financeHelpers';
import {
  readCachedBandExpenses,
  writeCachedBandExpenses,
  upsertBandExpense,
  deleteBandExpense,
} from '../../../services/financeService';
import { buildCsvString, triggerSafeFileDownload } from '../../../utils/financeExport';

interface Expense {
  id: string;
  band_id?: string;
  category: string;
  description: string;
  amount: number;
  date: string;
  currency?: string;
}

interface TeamMember {
  id: string;
  name: string;
  role: string;
  commissionRate: number;
  isFund?: boolean;
}

interface ReportsViewProps {
  sales: Sale[];
  shows: Show[];
  setShows?: React.Dispatch<React.SetStateAction<Show[]>>;
  inventory: InventoryItem[];
  expenses?: { id: string; band_id?: string; description: string; category?: string; amount: number; date?: string; currency?: string }[];
  setExpenses?: React.Dispatch<React.SetStateAction<any[]>>;
  activeBandId?: string;
  bandLineup?: any[];
  crewMembers?: any[];
  settlements?: ShowSettlementRecord[];
  handleAddExpenseProp?: (description: string, amount: number, category?: string) => void;
  handleDeleteExpenseProp?: (id: string, name?: string) => void;
  isOnline?: boolean;
  onBack: () => void;
  triggerNotification: (msg: string) => void;
  addLog: (msg: string) => void;
  bandName: string;
  isEmbeddedInline?: boolean;
  bandViewMode?: 'simple' | 'full';
  isWriteLocked?: boolean;
  guardBandWriteAction?: (actionLabel: string) => boolean;
}

export default function ReportsView({
  sales = [],
  shows = [],
  setShows,
  inventory = [],
  expenses: expensesProp,
  setExpenses: setExpensesProp,
  activeBandId,
  bandLineup = [],
  crewMembers = [],
  settlements = [],
  handleAddExpenseProp,
  handleDeleteExpenseProp,
  isOnline = true,
  onBack,
  triggerNotification,
  addLog,
  bandName,
  isEmbeddedInline = false,
  bandViewMode = 'full',
  isWriteLocked = false,
  guardBandWriteAction,
}: ReportsViewProps) {
  const { preferences: localePrefs } = useLocalePreferences();
  const activeCurrency = localePrefs.currency;
  const currencySymbol = getCurrencySymbol(activeCurrency);
  const resolvedBandKey = activeBandId || bandName;

  // Defensive active-band isolation so cross-band records never leak into KPIs or accordions
  const scopedSales = useMemo(
    () => filterRecordsForBand(sales, activeBandId),
    [sales, activeBandId]
  );
  const activeSales = useMemo(
    () => scopedSales.filter((s: any) => s && s.status !== 'refunded' && !s.refunded),
    [scopedSales]
  );
  const scopedShows = useMemo(
    () => filterRecordsForBand(shows, activeBandId),
    [shows, activeBandId]
  );
  const scopedInventory = useMemo(
    () => filterRecordsForBand(inventory, activeBandId),
    [inventory, activeBandId]
  );
  const scopedSettlements = useMemo(
    () => filterRecordsForBand(settlements, activeBandId),
    [settlements, activeBandId]
  );

  const checkWriteAllowed = (actionLabel: string): boolean => {
    if (guardBandWriteAction) return guardBandWriteAction(actionLabel);
    if (isWriteLocked) {
      triggerNotification(`Upgrade your Band Workspace plan to ${actionLabel}. Viewing and exporting financial records remains unlocked.`);
      return false;
    }
    return true;
  };

  // Timeline Selection Filter State
  const [timeframe, setTimeframe] = useState<'7days' | '30days' | 'full'>('full');

  // View state toggling between Dashboard Analytics and the Export configuration screen
  const [viewMode, setViewMode] = useState<'analytics' | 'export'>('analytics');

  // Two-tap confirm delete guard for expenses
  const [confirmDeleteExpenseId, setConfirmDeleteExpenseId] = useState<string | null>(null);

  useEffect(() => {
    window.scrollTo({ top: 0, behavior: 'instant' });
    const scrollableDivs = document.querySelectorAll('.overflow-y-auto, .overflow-auto');
    scrollableDivs.forEach(div => {
      div.scrollTop = 0;
    });
  }, [viewMode]);

  // Collapsible sections toggle states
  const [collapsed, setCollapsed] = useState({
    highlights: true,
    topSellers: true,
    category: true,
    team: true,
    stock: true,
    expenses: true, 
    payments: true,
    showsList: true,
    salesTrend: true,
    bookingAdvisor: true,
    netProximity: true,
    promoterSplit: true,
    velocityForecasting: true,
  });

  const toggleCollapsedSection = (sectionKey: keyof typeof collapsed) => {
    setCollapsed(prev => {
      const isAlreadyCollapsed = prev[sectionKey];
      const nextState = {
        highlights: true,
        topSellers: true,
        category: true,
        team: true,
        stock: true,
        expenses: true, 
        payments: true,
        showsList: true,
        salesTrend: true,
        bookingAdvisor: true,
        netProximity: true,
        promoterSplit: true,
        velocityForecasting: true,
      };
      nextState[sectionKey] = !isAlreadyCollapsed;
      return nextState;
    });
  };

  // Band-scoped local road expenses fallback (clean empty array when none exist)
  const [localExpenses, setLocalExpenses] = useState<Expense[]>(() =>
    filterExpensesForBand(readCachedBandExpenses(resolvedBandKey), activeBandId).map((e) => ({
      id: e.id,
      band_id: e.band_id,
      category: e.category || 'Gas/Travel',
      description: e.description || e.category || 'Expense',
      amount: safeFiniteNumber(e.amount, 0),
      date: e.date || new Date().toISOString().split('T')[0],
      currency: e.currency || activeCurrency,
    }))
  );

  useEffect(() => {
    if (expensesProp !== undefined) return;
    setLocalExpenses(
      filterExpensesForBand(readCachedBandExpenses(resolvedBandKey), activeBandId).map((e) => ({
        id: e.id,
        band_id: e.band_id,
        category: e.category || 'Gas/Travel',
        description: e.description || e.category || 'Expense',
        amount: safeFiniteNumber(e.amount, 0),
        date: e.date || new Date().toISOString().split('T')[0],
        currency: e.currency || activeCurrency,
      }))
    );
  }, [resolvedBandKey, activeBandId, expensesProp, activeCurrency]);

  const hasCentralExpenses = expensesProp !== undefined && setExpensesProp !== undefined;

  const expenses: Expense[] = useMemo(() => {
    if (hasCentralExpenses) {
      const scopedExpenses = filterExpensesForBand((expensesProp || []) as BandExpense[], activeBandId);
      return scopedExpenses.map(e => ({
        id: e.id,
        band_id: e.band_id,
        category: e.category || 'Gas/Travel',
        description: e.description || e.category || 'Expense',
        amount: safeFiniteNumber(e.amount, 0),
        date: e.date || new Date().toISOString().split('T')[0],
        currency: e.currency || activeCurrency,
      }));
    }
    return localExpenses;
  }, [hasCentralExpenses, expensesProp, localExpenses, activeBandId, activeCurrency]);

  const setExpenses = (updater: any) => {
    if (hasCentralExpenses && setExpensesProp) {
      setExpensesProp((prev: any[]) => {
        const next = typeof updater === 'function' ? updater(prev) : updater;
        writeCachedBandExpenses(resolvedBandKey, next as BandExpense[]);
        return next;
      });
    } else {
      setLocalExpenses((prev: any[]) => {
        const next = typeof updater === 'function' ? updater(prev) : updater;
        writeCachedBandExpenses(resolvedBandKey, next as BandExpense[]);
        return next;
      });
    }
  };

  // Preset default selected standard category
  const [newExpenseCategory, setNewExpenseCategory] = useState('Gas/Travel'); 
  const [newExpenseDesc, setNewExpenseDesc] = useState('');
  const [newExpenseAmount, setNewExpenseAmount] = useState('');
  const [showAddExpense, setShowAddExpense] = useState(false);

  // Filter & Search states for Expenses Ledger
  const [selectedFilterCategory, setSelectedFilterCategory] = useState<string>('All');
  const [expenseSearchQuery, setExpenseSearchQuery] = useState<string>('');
  const [expenseSortKey, setExpenseSortKey] = useState<'date_desc' | 'date_asc' | 'amount_desc' | 'amount_asc'>('date_desc');

  const handleAddExpense = (e: React.FormEvent) => {
    e.preventDefault();
    if (!checkWriteAllowed('log road expenses')) return;
    const parsedAmount = parseFloat(newExpenseAmount);
    const label = newExpenseDesc.trim();
    if (!label || !Number.isFinite(parsedAmount) || parsedAmount <= 0) {
      triggerNotification('Please enter a valid expense description and positive amount.');
      return;
    }
    if (handleAddExpenseProp) {
      handleAddExpenseProp(label, parsedAmount, newExpenseCategory);
    } else {
      const newExp: BandExpense = {
        id: `exp-${Date.now()}`,
        band_id: activeBandId,
        category: newExpenseCategory,
        description: label,
        amount: parsedAmount,
        date: new Date().toISOString().split('T')[0],
        currency: activeCurrency,
      };
      setExpenses((prev: any[]) => [newExp, ...prev]);
      if (activeBandId) {
        upsertBandExpense(newExp, isOnline).catch(() => {});
      }
      addLog(`Recorded road expense: "${label}" (${newExpenseCategory}) for -${formatCurrency(parsedAmount, activeCurrency)}`);
      triggerNotification(`Added expense: ${label}`);
    }
    setNewExpenseDesc('');
    setNewExpenseAmount('');
    setShowAddExpense(false);
  };

  const handleDeleteExpense = (id: string, name: string) => {
    if (!checkWriteAllowed('delete road expenses')) return;
    if (confirmDeleteExpenseId !== id) {
      setConfirmDeleteExpenseId(id);
      return;
    }
    setConfirmDeleteExpenseId(null);
    if (handleDeleteExpenseProp) {
      handleDeleteExpenseProp(id, name);
      return;
    }
    setExpenses((prev: any[]) => prev.filter((e: any) => e.id !== id));
    if (activeBandId) {
      deleteBandExpense(id, activeBandId, isOnline).catch(() => {});
    }
    addLog(`Removed road expense: ${name}`);
    triggerNotification(`Removed expense: ${name}`);
  };

  // Compute filtered & sorted road expenses dynamically
  const filteredAndSortedExpenses = useMemo(() => {
    let list = [...expenses];
    
    // 1. Filter by Search query
    if (expenseSearchQuery.trim()) {
      const q = expenseSearchQuery.toLowerCase();
      list = list.filter(e => 
        (e.description || '').toLowerCase().includes(q) || 
        (e.category || '').toLowerCase().includes(q)
      );
    }
    
    // 2. Filter by Category Preset selection
    if (selectedFilterCategory !== 'All') {
      list = list.filter(e => e.category === selectedFilterCategory);
    }
    
    // 3. Apply sorting logic
    list.sort((a, b) => {
      if (expenseSortKey === 'amount_desc') return b.amount - a.amount;
      if (expenseSortKey === 'amount_asc') return a.amount - b.amount;
      
      const dateA = a.date || '';
      const dateB = b.date || '';
      if (expenseSortKey === 'date_asc') return dateA.localeCompare(dateB);
      // Default: newest first (date_desc)
      return dateB.localeCompare(dateA);
    });
    
    return list;
  }, [expenses, selectedFilterCategory, expenseSearchQuery, expenseSortKey]);

  // Real Band-Scoped Team Members State for Split commissions
  const [teamMembers, setTeamMembers] = useState<TeamMember[]>(() =>
    deriveTeamSplitMembers({
      bandId: resolvedBandKey,
      bandName,
      bandLineup,
      crewMembers,
    })
  );

  useEffect(() => {
    setTeamMembers(
      deriveTeamSplitMembers({
        bandId: resolvedBandKey,
        bandName,
        bandLineup,
        crewMembers,
      })
    );
  }, [resolvedBandKey, bandName, bandLineup, crewMembers]);

  // State to edit commissions
  const [editingTeamId, setEditingTeamId] = useState<string | null>(null);
  const [editRateVal, setEditRateVal] = useState<string>('');

  // Clear transient band-specific drafts/filters whenever switching bands
  useEffect(() => {
    setConfirmDeleteExpenseId(null);
    setEditingTeamId(null);
    setEditRateVal('');
    setShowAddExpense(false);
    setNewExpenseDesc('');
    setNewExpenseAmount('');
    setSelectedFilterCategory('All');
    setExpenseSearchQuery('');
    setViewMode('analytics');
  }, [resolvedBandKey]);

  const totalTeamSplitRate = useMemo(
    () =>
      Number(
        teamMembers
          .reduce((sum, m) => sum + clampSplitRate(m.commissionRate), 0)
          .toFixed(2)
      ),
    [teamMembers]
  );

  const handleUpdateCommission = (id: string) => {
    if (!checkWriteAllowed('save team commission splits')) return;
    const rawRate = parseFloat(editRateVal);
    if (!Number.isFinite(rawRate) || rawRate < 0 || rawRate > 100) {
      triggerNotification('Rate must be a percentage between 0 and 100');
      return;
    }
    const rate = clampSplitRate(rawRate);
    let projectedTotal = 0;
    setTeamMembers(prev => {
      const updated = prev.map(m => m.id === id ? { ...m, commissionRate: rate } : m);
      projectedTotal = updated.reduce((sum, m) => sum + clampSplitRate(m.commissionRate), 0);
      try {
        localStorage.setItem(
          getTeamSplitsStorageKey(resolvedBandKey),
          JSON.stringify(updated.map(m => ({ id: m.id, commissionRate: m.commissionRate })))
        );
      } catch {
        // ignore storage quota errors
      }
      return updated;
    });
    setEditingTeamId(null);
    if (projectedTotal > 100) {
      triggerNotification(`Split updated (${rate}%). Note: total splits equal ${projectedTotal.toFixed(1)}% (> 100%).`);
    } else {
      triggerNotification('Commission rate updated');
    }
    addLog(`Updated team split for member. New rate setting: ${rate}%`);
  };

  // Live clock anchor
  const TODAY = useMemo(() => getLiveTodayDate(), []);

  // Filter lists based on timeframe
  const filteredSales = useMemo(
    () => filterRecordsByTimeframe(activeSales, (s) => s.created_at, timeframe, TODAY),
    [activeSales, timeframe, TODAY]
  );

  const filteredShows = useMemo(
    () => filterRecordsByTimeframe(scopedShows, (s) => s.date || s.show_date || s.created_at, timeframe, TODAY),
    [scopedShows, timeframe, TODAY]
  );

  // Compute stats for current period (FX-normalized to activeCurrency while preserving native buckets)
  const totalItemsSold = useMemo(() => {
    return filteredSales.reduce((sum, s) => sum + safeFiniteNumber(s.quantity, 1), 0);
  }, [filteredSales]);

  const revenueSummary = useMemo(
    () =>
      computeConvertedTotal(
        filteredSales.map((s) => ({
          amount: safeFiniteNumber(s.amount, 0) * safeFiniteNumber(s.quantity, 1),
          currency: s.currency || activeCurrency,
        })),
        activeCurrency
      ),
    [filteredSales, activeCurrency]
  );

  const totalRevenue = safeFiniteNumber(revenueSummary.convertedTotal, 0);
  const revenueByCurrency = revenueSummary.buckets;
  const primaryReportCurrency =
    revenueByCurrency.length === 1 ? revenueByCurrency[0].currency : activeCurrency;

  const averageTransactionValue = useMemo(() => {
    return safeDivide(totalRevenue, filteredSales.length, 0);
  }, [filteredSales.length, totalRevenue]);

  // Compare to previous period stats
  const previousPeriodSales = useMemo(() => {
    if (timeframe === 'full') {
      const thirtyDaysAgo = new Date(TODAY.getTime() - 30 * 24 * 60 * 60 * 1000);
      return activeSales.filter(s => {
        const ts = Date.parse(s.created_at || '');
        return Number.isFinite(ts) && ts < thirtyDaysAgo.getTime();
      });
    }
    const daysLimit = timeframe === '7days' ? 7 : 30;
    const startOfPrevPeriod = TODAY.getTime() - 2 * daysLimit * 24 * 60 * 60 * 1000;
    const endOfPrevPeriod = TODAY.getTime() - daysLimit * 24 * 60 * 60 * 1000;
    return activeSales.filter(s => {
      const ts = Date.parse(s.created_at || '');
      return Number.isFinite(ts) && ts >= startOfPrevPeriod && ts < endOfPrevPeriod;
    });
  }, [activeSales, timeframe, TODAY]);

  const prevRevenue = useMemo(
    () =>
      safeFiniteNumber(
        computeConvertedTotal(
          previousPeriodSales.map((s) => ({
            amount: safeFiniteNumber(s.amount, 0) * safeFiniteNumber(s.quantity, 1),
            currency: s.currency || activeCurrency,
          })),
          activeCurrency
        ).convertedTotal,
        0
      ),
    [previousPeriodSales, activeCurrency]
  );

  const prevItemsSold = useMemo(() => {
    return previousPeriodSales.reduce((sum, s) => sum + safeFiniteNumber(s.quantity, 1), 0);
  }, [previousPeriodSales]);

  const prevAvgValue = useMemo(() => {
    return safeDivide(prevRevenue, previousPeriodSales.length, 0);
  }, [previousPeriodSales.length, prevRevenue]);

  const revenueGrowthPercent = useMemo<number | null>(() => {
    if (prevRevenue <= 0 || totalRevenue <= 0) return null;
    return safeDivide((totalRevenue - prevRevenue) * 100, prevRevenue, 0);
  }, [totalRevenue, prevRevenue]);

  const itemsGrowthPercent = useMemo<number | null>(() => {
    if (prevItemsSold <= 0 || totalItemsSold <= 0) return null;
    return safeDivide((totalItemsSold - prevItemsSold) * 100, prevItemsSold, 0);
  }, [totalItemsSold, prevItemsSold]);

  const avgGrowthPercent = useMemo<number | null>(() => {
    if (prevAvgValue <= 0 || averageTransactionValue <= 0) return null;
    return safeDivide((averageTransactionValue - prevAvgValue) * 100, prevAvgValue, 0);
  }, [averageTransactionValue, prevAvgValue]);

  // Road expenses totals (converted + grouped by currency)
  const expenseSummary = useMemo(
    () =>
      computeConvertedTotal(
        expenses.map((e) => ({
          amount: safeFiniteNumber(e.amount, 0),
          currency: e.currency || activeCurrency,
        })),
        activeCurrency
      ),
    [expenses, activeCurrency]
  );

  const totalExpensesAmount = safeFiniteNumber(expenseSummary.convertedTotal, 0);
  const expensesByCurrency = expenseSummary.buckets;

  const netProfitByCurrency = useMemo(() => {
    const map = new Map<string, { currency: string; total: number; count: number }>();
    revenueByCurrency.forEach(b => {
      map.set(b.currency, { currency: b.currency, total: safeFiniteNumber(b.total, 0), count: b.count });
    });
    expensesByCurrency.forEach(b => {
      const existing = map.get(b.currency);
      if (existing) {
        existing.total -= safeFiniteNumber(b.total, 0);
        existing.count += b.count;
      } else {
        map.set(b.currency, { currency: b.currency, total: -safeFiniteNumber(b.total, 0), count: b.count });
      }
    });
    return Array.from(map.values()).sort((a, b) => Math.abs(b.total) - Math.abs(a.total));
  }, [revenueByCurrency, expensesByCurrency]);

  const netProfitAmount = useMemo(() => {
    return safeFiniteNumber(totalRevenue - totalExpensesAmount, 0);
  }, [totalRevenue, totalExpensesAmount]);

  const netProfitGrowthPercent = useMemo<number | null>(() => {
    if (prevRevenue <= 0) return null;
    return safeDivide((netProfitAmount - prevRevenue) * 100, Math.abs(prevRevenue), 0);
  }, [netProfitAmount, prevRevenue]);

  const profitMarginPercent = useMemo<number | null>(() => {
    if (totalRevenue <= 0) return null;
    return safePercentage(netProfitAmount, totalRevenue);
  }, [totalRevenue, netProfitAmount]);

  // Payment method breakouts
  const paymentBreakdown = useMemo(() => {
    const count = filteredSales.length;
    if (count === 0) {
      return { cardPct: 0, cashPct: 0, otherPct: 0, count: 0 };
    }
    const card = filteredSales.filter(s => s.payment_method === 'CARD').length;
    const cash = filteredSales.filter(s => s.payment_method === 'CASH').length;
    const other = filteredSales.filter(s => s.payment_method === 'QR' || s.payment_method === 'PAYPAL').length;

    return {
      cardPct: Math.round(safePercentage(card, count) ?? 0),
      cashPct: Math.round(safePercentage(cash, count) ?? 0),
      otherPct: Math.round(safePercentage(other, count) ?? 0),
      count: count
    };
  }, [filteredSales]);

  // Category Breakdown using safe types
  const categorySummary = useMemo(() => {
    const categories: Record<string, { amount: number; quantity: number }> = {
      'Apparel': { amount: 0, quantity: 0 },
      'Music/CDs': { amount: 0, quantity: 0 },
      'Accessories': { amount: 0, quantity: 0 },
      'Stickers': { amount: 0, quantity: 0 },
    };

    let classifiedAmount = 0;

    filteredSales.forEach(sale => {
      // Find matching asset product category
      const matchedItem = scopedInventory.find(inv => inv.name === sale.item_name);
      let cat = 'Accessories'; // fallback type

      if (matchedItem) {
        const type = String(matchedItem.item_type || '').toLowerCase();
        if (type.includes('shirt') || type.includes('hoodie') || type.includes('hat') || type.includes('apparel') || type.includes('size')) {
          cat = 'Apparel';
        } else if (type.includes('cd') || type.includes('vinyl') || type.includes('music') || type.includes('cassette')) {
          cat = 'Music/CDs';
        } else if (type.includes('sticker') || type.includes('patch')) {
          cat = 'Stickers';
        }
      } else {
        // Fallback checks on string
        const nameLower = String(sale.item_name || '').toLowerCase();
        if (nameLower.includes('hat') || nameLower.includes('shirt') || nameLower.includes('apparel') || nameLower.includes('tee')) {
          cat = 'Apparel';
        } else if (nameLower.includes('cd') || nameLower.includes('vinyl')) {
          cat = 'Music/CDs';
        } else if (nameLower.includes('sticker')) {
          cat = 'Stickers';
        }
      }

      if (!categories[cat]) {
        categories[cat] = { amount: 0, quantity: 0 };
      }
      const qty = safeFiniteNumber(sale.quantity, 1);
      const itemPrice = convertCurrencyAmount(
        safeFiniteNumber(sale.amount, 0) * qty,
        sale.currency || activeCurrency,
        activeCurrency
      );
      categories[cat].amount += itemPrice;
      categories[cat].quantity += qty;
      classifiedAmount += itemPrice;
    });

    const result = Object.entries(categories)
      .map(([name, stat]) => ({
        name,
        amount: parseFloat(safeFiniteNumber(stat.amount, 0).toFixed(2)),
        percent: Math.round(safePercentage(stat.amount, classifiedAmount) ?? 0),
        color: name === 'Apparel' ? '#a855f7' : name === 'Music/CDs' ? '#00d195' : name === 'Stickers' ? '#fb923c' : '#38bdf8'
      }))
      .filter(item => item.amount > 0)
      .sort((a, b) => b.amount - a.amount);

    return result;
  }, [filteredSales, scopedInventory, activeCurrency]);

  // Group Sales by Show Stop Date mapping using timestamps
  const showStats = useMemo(() => {
    return filteredShows.map(show => {
      const showCurrency = show.settlement_currency || show.currency || activeCurrency;
      const salesOnDate = activeSales.filter(s => {
        if (s.show_id && s.show_id === show.id) return true;
        const sDate = (s.created_at || '').split('T')[0];
        return Boolean(show.date) && sDate === show.date;
      });

      const merchRevenue = salesOnDate.reduce(
        (sum, s) =>
          sum +
          convertCurrencyAmount(
            safeFiniteNumber(s.amount, 0) * safeFiniteNumber(s.quantity, 1),
            s.currency || activeCurrency,
            showCurrency
          ),
        0
      );
      const itemsSold = salesOnDate.reduce((sum, s) => sum + safeFiniteNumber(s.quantity, 1), 0);

      const guaranteeOrRev = safeFiniteNumber(show.guarantee_amount ?? show.revenue, 0);
      const computedTotal = Math.max(safeFiniteNumber(merchRevenue, 0), guaranteeOrRev);

      return {
        ...show,
        showCurrency,
        merchRevenue: parseFloat(safeFiniteNumber(merchRevenue, 0).toFixed(2)),
        itemsSold,
        computedTotal: parseFloat(safeFiniteNumber(computedTotal, 0).toFixed(2))
      };
    });
  }, [filteredShows, activeSales, activeCurrency]);

  // Top performers ranked
  const topPerformers = useMemo(() => {
    const list = [...showStats].sort((a, b) => b.computedTotal - a.computedTotal);
    return list.slice(0, 3);
  }, [showStats]);

  // Top Sellers item-wise calculation
  const topSellersList = useMemo(() => {
    const productsSales: Record<string, { qty: number; revenue: number; item_type: string }> = {};

    filteredSales.forEach(sale => {
      const itemName = sale.item_name || 'Merch Item';
      if (!productsSales[itemName]) {
        productsSales[itemName] = {
          qty: 0,
          revenue: 0,
          item_type: sale.item_type || 'Merch',
        };
      }
      const qty = safeFiniteNumber(sale.quantity, 1);
      productsSales[itemName].qty += qty;
      productsSales[itemName].revenue += convertCurrencyAmount(
        safeFiniteNumber(sale.amount, 0) * qty,
        sale.currency || activeCurrency,
        activeCurrency
      );
    });

    const totalSoldQty = Object.values(productsSales).reduce((sum, p) => sum + p.qty, 0);

    return Object.entries(productsSales)
      .map(([name, stats]) => ({
        name,
        type: stats.item_type || 'Merch',
        sold: stats.qty,
        revenue: parseFloat(safeFiniteNumber(stats.revenue, 0).toFixed(2)),
        currency: activeCurrency,
        percent: Math.round(safePercentage(stats.qty, totalSoldQty) ?? 0),
        color: String(stats.item_type || '').toLowerCase().includes('cd') ? '#00d195' : '#a855f7'
      }))
      .sort((a, b) => b.sold - a.sold);
  }, [filteredSales, activeCurrency]);

  // Live Location Yield Matrix, Promoter Splits Audit, and Stock Velocity Runway
  const locationYieldNodes = useMemo(
    () => computeLocationYieldFromShows(filteredShows, filteredSales, activeCurrency),
    [filteredShows, filteredSales, activeCurrency]
  );

  const promoterSplitAudit = useMemo(
    () => computePromoterSplitsVarianceFromSettlements(filteredShows, scopedSettlements, activeCurrency),
    [filteredShows, scopedSettlements, activeCurrency]
  );

  const stockVelocityItems = useMemo(
    () => computeStockVelocityRunway(scopedInventory, filteredSales, timeframe),
    [scopedInventory, filteredSales, timeframe]
  );

  // Stock inventory depletion rate alert helper
  const stockDepletionRates = useMemo(() => {
    return scopedInventory.map(item => {
      const soldCount = filteredSales
        .filter(s => s.item_name === item?.name)
        .reduce((sum, s) => sum + safeFiniteNumber(s.quantity, 1), 0);

      const days = timeframe === '7days' ? 7 : timeframe === '30days' ? 30 : 60;
      const dailyVelocity = safeDivide(soldCount, days, 0);
      const tableStock = safeFiniteNumber(item.table_stock, 0);
      const vanStock = safeFiniteNumber(item.van_stock, 0);

      let warningBadge = 'Healthy';
      if (tableStock <= 10) warningBadge = 'Critical';
      else if (tableStock <= 25) warningBadge = 'Warning';

      return {
        ...item,
        table_stock: tableStock,
        van_stock: vanStock,
        soldCount,
        dailyVelocity: parseFloat(dailyVelocity.toFixed(2)),
        warningBadge
      };
    })
    .sort((a, b) => b.soldCount - a.soldCount);
  }, [scopedInventory, filteredSales, timeframe]);

  // Dynamic SVG sparkline coordinates builder (NaN-safe for invalid timestamps)
  const sparklineD = useMemo(() => {
    const datedSales = filteredSales
      .map(s => ({ sale: s, ts: Date.parse(s.created_at || '') }))
      .filter(entry => Number.isFinite(entry.ts));

    if (datedSales.length < 3) {
      return "M 10 32 L 35 25 L 60 41 L 85 15 L 110 22 L 135 11 L 160 18";
    }

    const steps = 7;
    const points: number[] = new Array(steps).fill(0);
    const minTime = Math.min(...datedSales.map(d => d.ts));
    const maxTime = Math.max(...datedSales.map(d => d.ts));
    const span = maxTime - minTime;
    const interval = span > 0 ? span / (steps - 1) : 1;

    datedSales.forEach(({ sale, ts }) => {
      const rawIdx = span > 0 ? Math.floor((ts - minTime) / interval) : steps - 1;
      const idx = Math.max(0, Math.min(steps - 1, rawIdx));
      points[idx] += convertCurrencyAmount(
        safeFiniteNumber(sale.amount, 0) * safeFiniteNumber(sale.quantity, 1),
        sale.currency || activeCurrency,
        activeCurrency
      );
    });

    const maxVal = Math.max(...points, 20);
    const height = 40;
    const width = 160;

    const coords = points.map((p, i) => {
      const x = safeDivide(i * width, steps - 1, 0);
      const y = height - safeDivide(p, maxVal, 0) * (height - 8) - 4;
      return `${x.toFixed(0)} ${y.toFixed(0)}`;
    });

    return `M ${coords.join(' L ')}`;
  }, [filteredSales, activeCurrency]);

  // Sales Trend Data (FX-normalized to activeCurrency)
  const salesTrendData = useMemo(() => {
    const salesSrc = timeframe === 'full' ? activeSales : filteredSales;
    const rawEntries: { dateStr: string; dateObj: Date; _label: string; revenue: number }[] = [];

    salesSrc.forEach(s => {
      const ts = Date.parse(s.created_at || '');
      if (!Number.isFinite(ts)) return;
      const ptDate = new Date(ts);
      const shortDate = ptDate.toLocaleDateString(undefined, { month: 'short', day: '2-digit' });

      let entry = rawEntries.find(e => e._label === shortDate);
      if (!entry) {
        entry = { dateStr: (s.created_at || '').split('T')[0], dateObj: ptDate, _label: shortDate, revenue: 0 };
        rawEntries.push(entry);
      }
      entry.revenue += convertCurrencyAmount(
        safeFiniteNumber(s.amount, 0) * safeFiniteNumber(s.quantity, 1),
        s.currency || activeCurrency,
        activeCurrency
      );
    });

    if (rawEntries.length === 0) {
      return [];
    }

    rawEntries.sort((a, b) => a.dateObj.getTime() - b.dateObj.getTime());

    return rawEntries.map(e => ({
      date: e._label,
      revenue: parseFloat(safeFiniteNumber(e.revenue, 0).toFixed(2))
    }));
  }, [timeframe, activeSales, filteredSales, activeCurrency]);

  const exportSalesTrend = () => {
    const headers = ['Date', 'Revenue', 'Currency'];
    const rows = salesTrendData.map(s => [s.date, s.revenue, activeCurrency]);
    triggerCsvDownload('sales_trend_history.csv', headers, rows);
  };

  // Safe Blob CSV downloader (with Web Share / Clipboard fallback for mobile WebViews)
  const triggerCsvDownload = (filename: string, headers: string[], rows: any[][]) => {
    const csvContent = buildCsvString(headers, rows);
    void triggerSafeFileDownload({
      content: csvContent,
      filename,
      mimeType: 'text/csv;charset=utf-8;',
      plainTextFallback: csvContent,
      triggerNotification,
    });
    addLog(`User exported financial reports spreadsheet layout package: ${filename}`);
  };

  const exportFullReportsCSV = () => {
    const headers = ['Type', 'Identifier', 'Date/Category', 'Metric/Value', 'Currency', 'Details'];
    const rows: any[][] = [
      ...(revenueByCurrency.length > 0
        ? revenueByCurrency.map(b => ['METRIC', `Total Revenue (${b.currency})`, 'Filtered Period', b.total.toFixed(2), b.currency, `${b.count} transactions`])
        : [['METRIC', 'Total Revenue', 'Filtered Period', '0.00', activeCurrency, '0 transactions']]),
      ...(expensesByCurrency.length > 0
        ? expensesByCurrency.map(b => ['METRIC', `Total Expenses (${b.currency})`, 'Road Total', b.total.toFixed(2), b.currency, `${b.count} entries`])
        : [['METRIC', 'Total Expenses', 'Road Total', '0.00', activeCurrency, '0 entries']]),
      ['METRIC', 'Net Profit', 'Balance', netProfitAmount.toFixed(2), activeCurrency, profitMarginPercent !== null ? `${profitMarginPercent.toFixed(1)}% margins` : 'N/A'],
      ['METRIC', 'Items Sold', 'Merchandise Volume', totalItemsSold, '', 'units sold during interval'],
      ['METRIC', 'Avg Transaction Value', 'Volume Size', averageTransactionValue.toFixed(2), activeCurrency, 'per checkout'],
    ];

    expenses.forEach(e => {
      rows.push(['EXPENSE', e.category, 'Road Ledger', e.amount.toString(), e.currency || activeCurrency, e.description || 'On-the-road travel expense']);
    });

    topSellersList.forEach(item => {
      rows.push(['MERCH_SELLER', item?.name, item.type, item.revenue.toString(), item.currency || activeCurrency, `${item.sold} units (representing ${item.percent}%)`]);
    });

    showStats.forEach(show => {
      rows.push(['SHOW_STOP', show.name, show.date, show.computedTotal.toString(), show.showCurrency, `${show.itemsSold} items sold. Place: ${show.city || 'Location TBA'}`]);
    });

    triggerCsvDownload(`${bandName.replace(/\s+/g, '_')}_Tour_Financial_Report.csv`, headers, rows);
  };

  const exportPerformanceHighlights = () => {
    const headers = ['Show Venue Name', 'Date', 'City Coordinate', 'Merch Revenue', 'Currency', 'Units Sold'];
    const rows = showStats.map(s => [s.name, s.date, s.city || 'Location TBA', s.merchRevenue, s.showCurrency, s.itemsSold]);
    triggerCsvDownload('performance_highlights_split.csv', headers, rows);
  };

  const exportTopSellers = () => {
    const headers = ['Merchandise Item Name', 'Type/Size', 'Units Sold', 'Revenue', 'Currency', 'Percent Area'];
    const rows = topSellersList.map(s => [s.name, s.type, s.sold, s.revenue, s.currency || activeCurrency, `${s.percent}%`]);
    triggerCsvDownload('top_sellers_depletion_velocity.csv', headers, rows);
  };

  const exportExpensesOnly = () => {
    const headers = ['Expense Category', 'Description', 'Amount', 'Currency', 'Percentage contribution'];
    const rows = expenses.map(e => {
      const converted = convertCurrencyAmount(safeFiniteNumber(e.amount, 0), e.currency || activeCurrency, activeCurrency);
      return [
        e.category,
        e.description,
        safeFiniteNumber(e.amount, 0),
        e.currency || activeCurrency,
        `${(safePercentage(converted, totalExpensesAmount) ?? 0).toFixed(1)}%`,
      ];
    });
    triggerCsvDownload('custom_expenses_records.csv', headers, rows);
  };

  const exportShowsBreakdown = () => {
    const headers = ['Show Stop Name', 'Show Type', 'Date Scheduled', 'Active Merch', 'Guarantee/Estimated Revenue', 'Total Value Stop', 'Currency'];
    const rows = showStats.map(s => [s.name, s.show_type || 'tour stop', s.date, s.merchRevenue, safeFiniteNumber(s.guarantee_amount ?? s.revenue, 0), s.computedTotal, s.showCurrency]);
    triggerCsvDownload('sales_by_show_ledger.csv', headers, rows);
  };

  if (viewMode === 'export') {
    return (
      <ExportReportsSetup
        sales={scopedSales}
        shows={scopedShows}
        inventory={scopedInventory}
        expenses={expenses}
        activeBandId={resolvedBandKey}
        isWriteLocked={isWriteLocked}
        guardBandWriteAction={guardBandWriteAction}
        onBack={() => setViewMode('analytics')}
        triggerNotification={triggerNotification}
        addLog={addLog}
        bandName={bandName}
      />
    );
  }

  return (
    <div className={isEmbeddedInline ? "bg-[#090a0f] py-0 pb-8 flex flex-col font-sans select-none text-white relative w-full" : "min-h-screen bg-[#090a0f] overflow-y-auto pb-28 flex flex-col font-sans select-none text-white relative"}>
      
      {/* HEADER BAR */}
      {!isEmbeddedInline && (
        <div className="relative border-b border-[#1c1f26] pb-3 pt-3 flex flex-col items-center justify-center text-center bg-[#080a0e] sticky top-0 z-40 gap-2">
          
          {/* Centered Title Lockup */}
          <div className="flex flex-col items-center text-center max-w-2xl mx-auto gap-2">
            <motion.div
              initial={{ opacity: 0, y: -10 }}
              animate={{ opacity: 1, y: 0 }}
              className="flex items-center gap-2 justify-center"
            >
              <h1 
                className="text-3xl md:text-5xl font-display font-medium tracking-tight text-white uppercase text-center select-text leading-none"
                style={{
                  textShadow: '0 0 12px rgba(16, 185, 129, 0.4), 0 0 25px rgba(5, 150, 105, 0.35), 0 0 50px rgba(52, 211, 153, 0.2)',
                  letterSpacing: '0.1em',
                  fontWeight: 950,
                  fontSize: '26px',
                  marginLeft: '0px',
                  marginTop: '0px'
                }}
              >
                Tour Reports
              </h1>
              <InfoTip 
                title="TOUR ANALYTICS PROTOCOL"
                bullets={[
                  "ANALYZE LIVE PRODUCT SALES PERFORMANCE ACROSS DATES & CITIES.",
                  "INPUT DETAILED WEATHER CONDITIONS, PRICING, & PROMO TACTICS TO PREDICT ATTENDANCE.",
                  "AUDIT INDIVIDUAL STOPS FOR COMBINED REVENUES (MERCH + GATE TICKETS).",
                  "EXPORT INSTANT SPREADSHEETS FOR FINANCIALS & GROUP COMMISSION SPLITS."
                ]}
                accentColor="#00ffcc"
                position="bottom-left"
              />
            </motion.div>
            <p 
              className="text-xs md:text-sm text-zinc-400 font-mono tracking-wide max-w-xl leading-relaxed text-center"
              style={{ marginTop: '-4px', fontSize: '10px', width: '310px' }}
            >
              Analyze merchandise sale distributions, project touring financials, print custom spreadsheets, and review automated profit share matrices.
            </p>
          </div>
        </div>
      )}

      {/* FILTER BUTTONS & EXPORT ROW CONSOLIDATED */}
      <div className="px-5 py-3 flex gap-2 w-full">
        {/* Compact Timeframe Filters */}
        <div className="flex bg-[#111319] border border-zinc-800/80 rounded-xl overflow-hidden shadow-inner flex-shrink-0">
          <button
            onClick={() => { setTimeframe('7days'); triggerNotification('Interval filtered: Last 7 days'); }}
            className={`py-1.5 px-2.5 text-[9px] font-mono font-black uppercase tracking-wider transition-all text-center ${
              timeframe === '7days' 
                ? 'bg-[#00ffcc] text-black shadow-lg shadow-[#00ffcc]/10' 
                : 'text-zinc-400 hover:text-white'
            }`}
          >
            7D
          </button>
          <div className="w-[1px] bg-zinc-800/80"></div>
          <button
            onClick={() => { setTimeframe('30days'); triggerNotification('Interval filtered: Last 30 days'); }}
            className={`py-1.5 px-2.5 text-[9px] font-mono font-black uppercase tracking-wider transition-all text-center ${
              timeframe === '30days' 
                ? 'bg-[#00ffcc] text-black shadow-lg shadow-[#00ffcc]/10' 
                : 'text-zinc-400 hover:text-white'
            }`}
          >
            30D
          </button>
          <div className="w-[1px] bg-zinc-800/80"></div>
          <button
            onClick={() => { setTimeframe('full'); triggerNotification('Interval filtered: Complete tour'); }}
            className={`py-1.5 px-2.5 text-[9px] font-mono font-black uppercase tracking-wider transition-all text-center ${
              timeframe === 'full' 
                ? 'bg-[#00ffcc] text-black shadow-lg shadow-[#00ffcc]/10' 
                : 'text-zinc-400 hover:text-white'
            }`}
          >
            ALL
          </button>
        </div>
        
        {/* Primary Export Actions (always unlocked, including post-trial read-only mode) */}
        {bandViewMode === 'full' ? (
          <>
            <button
              type="button"
              onClick={() => setViewMode('export')}
              className="flex-1 py-1.5 bg-[#00ffcc] uppercase tracking-widest text-[10px] font-mono font-black text-black rounded-xl hover:bg-[#0fe5b8] active:scale-98 transition-all flex items-center justify-center gap-1.5 shadow-xl shadow-[#00ffcc]/5 cursor-pointer"
            >
              <Sliders className="w-3.5 h-3.5 text-black stroke-[2.5]" />
              Configure & Export
            </button>
            <button
              type="button"
              onClick={exportFullReportsCSV}
              className="px-3 py-1.5 bg-[#111319] border border-[#00ffcc]/30 hover:border-[#00ffcc]/70 text-[#00ffcc] uppercase tracking-wider text-[10px] font-mono font-black rounded-xl transition-all flex items-center justify-center gap-1.5 shrink-0 cursor-pointer"
              title="Quick export full tour report CSV"
            >
              <Download className="w-3.5 h-3.5" />
              CSV
            </button>
          </>
        ) : (
          <button
            type="button"
            onClick={exportFullReportsCSV}
            className="flex-1 py-1.5 bg-[#00ffcc] uppercase tracking-widest text-[10px] font-mono font-black text-black rounded-xl hover:bg-[#0fe5b8] active:scale-98 transition-all flex items-center justify-center gap-1.5 shadow-xl shadow-[#00ffcc]/5 cursor-pointer"
          >
            <Download className="w-3.5 h-3.5 text-black stroke-[2.5]" />
            Export Ledger CSV
          </button>
        )}
      </div>

      {/* DYNAMIC METRIC CARDS LIST CONTAINER */}
      <div className="px-5 py-4 space-y-3">
        
        {/* TOTAL REVENUE */}
        <div className="p-4 bg-[#111319]/85 border border-[#00d195]/30 rounded-2xl flex items-center justify-between shadow-xl relative overflow-hidden group hover:border-[#00d195]/60 transition-all">
          <div className="space-y-1 z-10">
            <span className="text-[10px] font-mono text-[#00ffcc] font-bold uppercase tracking-widest">
              Total Revenue
            </span>
            <div className="flex items-baseline gap-1 flex-wrap">
              <span className="text-3xl font-bold font-display text-white leading-none">
                {revenueByCurrency.length > 1
                  ? formatMultiCurrencyTotals(revenueByCurrency, activeCurrency)
                  : formatCurrency(totalRevenue, primaryReportCurrency)}
              </span>
              {revenueGrowthPercent !== null && (
                <span className={`text-[10px] font-mono flex items-center shrink-0 ${revenueGrowthPercent >= 0 ? 'text-emerald-400' : 'text-rose-400'}`}>
                  {revenueGrowthPercent >= 0 ? <TrendingUp className="w-3 h-3 text-emerald-400 inline mr-0.5" /> : <TrendingDown className="w-3 h-3 text-rose-400 inline mr-0.5" />}
                  {revenueGrowthPercent >= 0 ? '+' : ''}{revenueGrowthPercent.toFixed(1)}%
                </span>
              )}
            </div>
            {revenueByCurrency.length > 1 && (
              <span className="text-[9px] text-zinc-400 font-mono block">
                FX Est. ({activeCurrency}): {formatCurrency(totalRevenue, activeCurrency)}
              </span>
            )}
            {prevRevenue > 0 && (
              <span className="text-[9px] text-zinc-500 font-mono block">
                vs {formatCurrency(prevRevenue, activeCurrency)} last period
              </span>
            )}
          </div>
          
          {/* Svg Trend Sparkline Sparking (only when real sales exist) */}
          {totalRevenue > 0 && filteredSales.length > 0 && (
            <div className="opacity-80 shrink-0">
              <svg width="110" height="42" viewBox="0 0 170 42" className="overflow-visible">
                <path 
                  d={sparklineD} 
                  fill="none" 
                  stroke="#00ffcc" 
                  strokeWidth="2.5" 
                  strokeLinecap="round" 
                  strokeLinejoin="round" 
                />
                <circle cx="160" cy="18" r="3" fill="#00ffcc" className="animate-pulse" />
              </svg>
            </div>
          )}
        </div>

        {/* TWO TILES GRID */}
        <div className="grid grid-cols-2 gap-3">
          
          {/* NET PROFIT */}
          <div className="p-3 bg-[#111319]/85 border border-zinc-800 rounded-2xl flex flex-col justify-between shadow-lg relative min-w-[130px]">
            <div>
              <span className="text-[9px] font-mono text-zinc-400 font-bold uppercase tracking-widest flex items-center gap-1">
                Net Profit
              </span>
              <div className="flex items-baseline gap-1 mt-1 flex-wrap">
                <span className={`text-lg font-bold font-display ${netProfitAmount >= 0 ? 'text-[#00ffcc]' : 'text-rose-400'}`}>
                  {netProfitByCurrency.length > 1
                    ? formatMultiCurrencyTotals(netProfitByCurrency, activeCurrency)
                    : formatCurrency(netProfitAmount, netProfitByCurrency[0]?.currency || activeCurrency)}
                </span>
                {netProfitGrowthPercent !== null && (
                  <span className={`text-[8px] font-mono font-semibold leading-none whitespace-nowrap ${netProfitGrowthPercent >= 0 ? 'text-emerald-400' : 'text-rose-400'}`}>
                    {netProfitGrowthPercent >= 0 ? '+' : ''}{netProfitGrowthPercent.toFixed(0)}%
                  </span>
                )}
              </div>
              {netProfitByCurrency.length > 1 && (
                <span className="text-[8.5px] font-mono text-zinc-500 block mt-0.5">
                  Est. {formatCurrency(netProfitAmount, activeCurrency)}
                </span>
              )}
            </div>
            {profitMarginPercent !== null && (
              <span className={`text-[9px] font-mono block mt-2 px-1.5 py-0.5 rounded-md whitespace-nowrap self-start ${netProfitAmount >= 0 ? 'text-[#00ffcc] bg-[#00ffcc]/10' : 'text-rose-400 bg-rose-500/10'}`}>
                {profitMarginPercent.toFixed(1)}% margin
              </span>
            )}
          </div>

          {/* ITEMS SOLD */}
          <div className="p-3 bg-[#111319]/85 border border-zinc-800 rounded-2xl flex flex-col justify-between shadow-lg relative min-w-[130px]">
            <div>
              <span className="text-[9px] font-mono text-zinc-400 font-bold uppercase tracking-widest flex items-center gap-1">
                Items Sold
              </span>
              <div className="flex items-baseline gap-1 mt-1">
                <span className="text-lg font-bold font-display text-white">
                  {totalItemsSold}
                </span>
                {itemsGrowthPercent !== null && (
                  <span className="text-[8px] font-mono text-purple-400 font-semibold leading-none">
                    {itemsGrowthPercent >= 0 ? '+' : ''}{itemsGrowthPercent.toFixed(0)}%
                  </span>
                )}
              </div>
            </div>
            {itemsGrowthPercent !== null && (
              <span className="text-[9px] text-zinc-500 font-mono block mt-2 whitespace-nowrap">
                {itemsGrowthPercent >= 0 ? '+' : ''}{itemsGrowthPercent.toFixed(0)}% volume
              </span>
            )}
          </div>

        </div>

        {/* AVG TRANSACTION VALUE */}
        <div className="p-4 bg-[#111319]/85 border border-zinc-800 rounded-2xl flex items-center justify-between shadow-lg relative overflow-hidden group hover:border-[#a855f7]/30 transition-all">
          <div className="space-y-1">
            <span className="text-[10px] font-mono text-purple-400 font-bold uppercase tracking-widest">
              Avg Transaction Value
            </span>
            <div className="flex items-baseline gap-1">
              <span className="text-xl font-bold font-display text-white leading-none">
                {formatCurrency(averageTransactionValue, activeCurrency)}
              </span>
              {avgGrowthPercent !== null && (
                <span className={`text-[10px] font-mono inline ${avgGrowthPercent >= 0 ? 'text-emerald-400' : 'text-rose-400'}`}>
                  {avgGrowthPercent >= 0 ? '+' : ''}{avgGrowthPercent.toFixed(1)}%
                </span>
              )}
            </div>
          </div>
          
          {averageTransactionValue > 0 && filteredSales.length > 0 && (
            <div className="opacity-40 shrink-0">
              <svg width="80" height="24" viewBox="0 0 85 24" className="overflow-visible">
                <path 
                  d="M 5 18 L 24 16 L 43 19 L 62 8 L 81 12" 
                  fill="none" 
                  stroke="#a855f7" 
                  strokeWidth="2" 
                  strokeLinecap="round" 
                />
              </svg>
            </div>
          )}
        </div>

      </div>

      {/* COLLAPSIBLE ACCORDION BODY SECTIONS */}
      <div className="w-full flex flex-col pb-0">
        
        {/* ==================== CLUSTER I: SALES HISTORY & METRICS (Full Command) ==================== */}
        {bandViewMode === 'full' && (
          <>
            <div className="px-5 py-3 bg-[#0e1117] border-y border-zinc-800/80 mt-4 mb-1 flex items-center justify-between select-none">
              <h3 className="text-xs font-display font-black text-emerald-400 uppercase tracking-widest">Sales History &amp; Metrics</h3>
              <span className="text-[9px] font-mono text-zinc-500 uppercase">{activeCurrency} Normalized</span>
            </div>
            <div className="flex flex-col">
              <V2ExpandableCard
                theme="green"
                title="Sales Trend & Projections"
                isExpanded={!collapsed.salesTrend}
                onToggle={() => toggleCollapsedSection('salesTrend')}
                headerActions={<button 
                  onClick={exportSalesTrend}
                  className="p-1.5 hover:bg-zinc-800 rounded-lg text-[#00ffcc] hover:text-[#00ffd0] transition-colors cursor-pointer"
                  title="Download CSV"
                >
                  <Download className="w-4 h-4" />
                </button>}
              >
                <div className="pt-8 pb-4 px-2 h-[220px]">
                      {salesTrendData.length === 0 ? (
                        <div className="h-full flex items-center justify-center text-zinc-500 font-mono text-xs">
                          No sales recorded for this period.
                        </div>
                      ) : (
                        <ResponsiveContainer width="100%" height="100%">
                          <ComposedChart data={salesTrendData} margin={{ top: 20, right: 10, bottom: 0, left: 10 }}>
                            <XAxis 
                              dataKey="date" 
                              axisLine={false}
                              tickLine={false}
                              tick={{ fill: '#00ffcc', fontSize: 10, fontWeight: 600, dy: 10 }}
                            />
                            <YAxis hide domain={['dataMin - 10', 'dataMax + 20']} />
                            <Tooltip
                              cursor={{ fill: 'transparent' }}
                              contentStyle={{ backgroundColor: '#111319', border: '1px solid #1c1f26', borderRadius: '8px', color: '#00ffcc', fontSize: '12px', fontWeight: 'bold' }}
                              itemStyle={{ color: '#00ffcc' }}
                              formatter={(value: any) => [formatCurrency(Number(value) || 0, activeCurrency), 'Revenue']}
                              labelStyle={{ display: 'none' }}
                            />
                            <Bar dataKey="revenue" fill="#00c8a0" radius={[8, 8, 0, 0]} maxBarSize={40} />
                            <Line 
                              type="linear" 
                              dataKey="revenue" 
                              stroke="#00ffcc" 
                              strokeWidth={1.5} 
                              dot={(props: any) => {
                                const { cx, cy, index } = props;
                                return <circle key={`sales-trend-dot-${index}`} cx={cx} cy={cy} r={index === salesTrendData.length - 1 ? 2.5 : 0} fill="#00ffcc" />;
                              }}
                              label={{
                                position: "top",
                                fill: "#00ffcc",
                                fontSize: 11,
                                fontWeight: 'bold',
                                formatter: (value: number) => formatCurrency(value, activeCurrency),
                                dy: -8
                              }}
                            />
                          </ComposedChart>
                        </ResponsiveContainer>
                      )}
                    </div>
              </V2ExpandableCard>

              <V2ExpandableCard
                theme="green"
                title="Top-Selling Merch"
                isExpanded={!collapsed.topSellers}
                onToggle={() => toggleCollapsedSection('topSellers')}
                headerActions={
                  <button
                    type="button"
                    onClick={exportTopSellers}
                    className="p-1.5 hover:bg-zinc-800 rounded-lg text-[#00ffcc] hover:text-[#00ffd0] transition-colors cursor-pointer"
                    title="Download Top Sellers CSV"
                  >
                    <Download className="w-4 h-4" />
                  </button>
                }
              >
                <div className="p-4 space-y-3.5">
                      {topSellersList.length > 0 ? (
                        topSellersList.map((item, idx) => (
                          <div key={`report-sec-${idx}`} className="space-y-1.5">
                            <div className="flex justify-between items-center text-xs">
                              <div>
                                <span className="font-bold text-white block">
                                  {item?.name}
                                </span>
                                <span className="text-[9px] font-mono text-zinc-500">
                                  {item.type} • {item.sold} units sold
                                </span>
                              </div>
                              <span className="font-mono font-bold text-purple-400">
                                {formatCurrency(item.revenue, item.currency || primaryReportCurrency)}
                              </span>
                            </div>
                            
                            <div className="w-full h-1.5 bg-zinc-900 rounded-full overflow-hidden">
                              <div 
                                className="h-full bg-purple-500 rounded-full"
                                style={{ width: `${item.percent}%` }}
                              />
                            </div>
                          </div>
                        ))
                      ) : (
                        <div className="text-center text-zinc-500 font-mono text-[9px] py-4">
                          No top sellers found for this period.
                        </div>
                      )}
                    </div>
              </V2ExpandableCard>

              <V2ExpandableCard
                theme="green"
                title="Product Categories"
                isExpanded={!collapsed.category}
                onToggle={() => toggleCollapsedSection('category')}
              >
                <div className="p-4 flex flex-col items-center">
                      <div className="relative w-40 h-40 flex items-center justify-center my-2">
                        <svg className="w-full h-full transform -rotate-90" viewBox="0 0 100 100">
                          <circle 
                            cx="50" cy="50" r="40" 
                            fill="transparent" 
                            stroke="#1c1f26" 
                            strokeWidth="10" 
                          />
                          {(() => {
                            let accumulatedPercent = 0;
                            return categorySummary.map((item, idx) => {
                              const strokeDasharray = `${item.percent} ${100 - item.percent}`;
                              const strokeDashoffset = `${100 - accumulatedPercent}`;
                              accumulatedPercent += item.percent;

                              return (
                                <circle 
                                  key={`report-row-${idx}`}
                                  cx="50" cy="50" r="40" 
                                  fill="transparent" 
                                  stroke={item.color} 
                                  strokeWidth="10" 
                                  strokeDasharray={strokeDasharray}
                                  strokeDashoffset={strokeDashoffset}
                                  pathLength="100"
                                  strokeLinecap="round"
                                />
                              );
                            });
                          })()}
                        </svg>

                        <div className="absolute inset-0 flex flex-col items-center justify-center">
                          <span className="text-[10px] font-mono font-bold text-zinc-500 uppercase tracking-widest leading-none">
                            Total
                          </span>
                          <span className="text-base font-extrabold text-[#00ffcc] tracking-tight mt-1 font-display text-center px-2">
                            {formatCurrency(totalRevenue, activeCurrency)}
                          </span>
                        </div>
                      </div>

                      <div className="w-full mt-4 grid grid-cols-2 gap-2 text-xs">
                        {categorySummary.length > 0 ? (
                          categorySummary.map((item, idx) => (
                            <div key={`report-entry-${idx}`} className="flex items-center gap-2 bg-zinc-950/40 p-2 rounded-xl border border-zinc-900/60">
                              <div 
                                className="w-2.5 h-2.5 rounded-full shrink-0" 
                                style={{ backgroundColor: item.color }}
                              />
                              <div className="truncate">
                                <span className="font-bold text-white block truncate">
                                  {item?.name}
                                </span>
                                <span className="text-[9px] font-mono text-zinc-500">
                                  {item.percent}% • {formatCurrency(item.amount, activeCurrency)}
                                </span>
                              </div>
                            </div>
                          ))
                        ) : (
                          <div className="col-span-2 text-center text-zinc-500 font-mono text-[9px] py-4">
                            No category data available for this period.
                          </div>
                        )}
                      </div>
                    </div>
              </V2ExpandableCard>
            </div>
          </>
        )}

        
        {/* ==================== CLUSTER II: LEDGER & EXPENSE AUDITING ==================== */}
        <div className="px-5 py-3 bg-[#0e1117] border-y border-zinc-800/80 mt-4 mb-1 flex items-center justify-between select-none">
          <h3 className="text-xs font-display font-black text-zinc-300 uppercase tracking-widest">Ledger &amp; Expense Auditing</h3>
          <span className="text-[9px] font-mono text-zinc-500 uppercase">Band Scoped</span>
        </div>
        <div className="flex flex-col">
          <V2ExpandableCard
            theme="darkgrey"
            title={<span className="flex items-center gap-2">
              <DollarSign className="w-4 h-4 text-red-400" />
              Expenses Ledger
              <span className="text-[9px] bg-red-950/40 text-red-400 border border-red-900/30 px-1.5 py-0.5 rounded font-mono lowercase normal-case">detailed manager</span>
            </span>}
            isExpanded={!collapsed.expenses}
            onToggle={() => toggleCollapsedSection('expenses')}
            headerActions={<button 
              onClick={exportExpensesOnly}
              className="p-1.5 hover:bg-zinc-800 rounded-lg text-zinc-400 hover:text-white transition-colors cursor-pointer"
              title="Download CSV Ledger"
            >
              <Download className="w-3.5 h-3.5" />
            </button>}
          >
            <div className="p-4 space-y-5">
                  
                  {/* Detailed Statistics Header Row */}
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                    <div className="bg-[#1e1012] border border-red-500/10 rounded-xl p-3">
                      <span className="text-[9px] font-mono text-zinc-500 block uppercase font-bold tracking-wider leading-none">Total Road Cost</span>
                      <span className="text-base sm:text-lg font-bold font-display text-red-400 block mt-1.5">
                        {expensesByCurrency.length > 1
                          ? formatMultiCurrencyTotals(expensesByCurrency, activeCurrency)
                          : formatCurrency(totalExpensesAmount, expensesByCurrency[0]?.currency || activeCurrency)}
                      </span>
                    </div>

                    <div className={`${netProfitAmount >= 0 ? 'bg-[#0b1b13] border-[#00d195]/10' : 'bg-red-950/10 border-red-900/10'} border rounded-xl p-3`}>
                      <span className="text-[9px] font-mono text-zinc-500 block uppercase font-bold tracking-wider leading-none">Net Tour Profit</span>
                      <span className={`text-base sm:text-lg font-bold font-display ${netProfitAmount >= 0 ? 'text-[#00ffcc]' : 'text-red-400'} block mt-1.5`}>
                        {netProfitByCurrency.length > 1
                          ? formatMultiCurrencyTotals(netProfitByCurrency, activeCurrency)
                          : formatCurrency(netProfitAmount, netProfitByCurrency[0]?.currency || activeCurrency)}
                      </span>
                    </div>

                    <div className="bg-zinc-900/40 border border-zinc-850 rounded-xl p-3">
                      <span className="text-[9px] font-mono text-zinc-500 block uppercase font-bold tracking-wider leading-none">Avg Record Cost</span>
                      <span className="text-base sm:text-lg font-bold font-display text-zinc-300 block mt-1.5">
                        {formatCurrency(safeDivide(totalExpensesAmount, expenses.length, 0), expensesByCurrency[0]?.currency || activeCurrency)}
                      </span>
                    </div>

                    <div className="bg-zinc-900/40 border border-zinc-850 rounded-xl p-3">
                      <span className="text-[9px] font-mono text-zinc-500 block uppercase font-bold tracking-wider leading-none">Ledger Entries</span>
                      <span className="text-base sm:text-lg font-bold font-display text-zinc-300 block mt-1.5">{expenses.length} txns</span>
                    </div>
                  </div>

                  {/* Visual Category Contribution Stacked Bar */}
                  {totalExpensesAmount > 0 && (
                    <div className="bg-zinc-950/40 p-3.5 rounded-xl border border-zinc-850/60 text-left space-y-2">
                      <div className="flex justify-between items-center text-[10px] font-mono">
                        <span className="text-zinc-400 uppercase tracking-wider font-bold">Category Distribution Factor</span>
                        <span className="text-zinc-500 text-[9px]">based on total spend</span>
                      </div>
                      
                      {/* Categorized stacked gauge bar visual representation */}
                      <div className="w-full h-3.5 bg-zinc-900 rounded-full overflow-hidden flex">
                        {(() => {
                          const cats = ['Gas/Travel', 'Lodging', 'Meals/Food', 'Equipment/Supplies', 'Promotion/PR', 'Venue/Booking', 'Miscellaneous'];
                          const colors = ['bg-amber-400', 'bg-blue-400', 'bg-emerald-400', 'bg-purple-400', 'bg-pink-400', 'bg-cyan-400', 'bg-zinc-500'];
                          
                          return cats.map((cat, idx) => {
                            const catAmt = expenses
                              .filter(e => e.category === cat)
                              .reduce((sum, e) => sum + convertCurrencyAmount(safeFiniteNumber(e.amount, 0), e.currency || activeCurrency, activeCurrency), 0);
                            if (catAmt <= 0) return null;
                            const percent = Math.min(100, Math.max(0, safePercentage(catAmt, totalExpensesAmount) ?? 0));
                            return (
                              <div 
                                key={`${cat}-${idx}`} 
                                className={`${colors[idx]} h-full first:rounded-l-full last:rounded-r-full transition-all duration-500`}
                                style={{ width: `${percent}%` }}
                                title={`${cat}: ${formatCurrency(catAmt, activeCurrency)} (${percent.toFixed(1)}%)`}
                              />
                            );
                          });
                        })()}
                      </div>

                      {/* Stacked Legend Row with Colors */}
                      <div className="flex flex-wrap gap-x-3.5 gap-y-1.5 pt-1.5 text-[8.5px] font-mono text-zinc-450 leading-none">
                        {(() => {
                          const cats = [
                            { name: 'Gas/Travel', colorBadge: 'bg-amber-400' },
                            { name: 'Lodging', colorBadge: 'bg-blue-400' },
                            { name: 'Meals/Food', colorBadge: 'bg-emerald-400' },
                            { name: 'Equipment/Supplies', colorBadge: 'bg-purple-400' },
                            { name: 'Promotion/PR', colorBadge: 'bg-pink-400' },
                            { name: 'Venue/Booking', colorBadge: 'bg-cyan-400' },
                            { name: 'Miscellaneous', colorBadge: 'bg-zinc-500' }
                          ];
                          return cats.map((c, cIdx) => {
                            const catAmt = expenses
                              .filter(e => e.category === c.name)
                              .reduce((sum, e) => sum + convertCurrencyAmount(e.amount, e.currency || activeCurrency, activeCurrency), 0);
                            if (catAmt <= 0) return null;
                            return (
                              <div key={`${c.name}-${cIdx}`} className="flex items-center gap-1">
                                <span className={`w-2 h-2 rounded-full ${c.colorBadge}`} />
                                <span className="text-zinc-300 font-bold">{c.name}:</span>
                                <span className="text-zinc-400">{formatCurrency(catAmt, activeCurrency)}</span>
                              </div>
                            );
                          });
                        })()}
                      </div>
                    </div>
                  )}

                  {/* Filter Tabs by Category preset */}
                  <div className="space-y-2">
                    <span className="block text-[8.5px] text-zinc-500 font-mono uppercase tracking-widest text-left font-bold">Category Preset Filters</span>
                    <div className="flex flex-wrap gap-1.5 justify-start">
                      {['All', 'Gas/Travel', 'Lodging', 'Meals/Food', 'Equipment/Supplies', 'Promotion/PR', 'Venue/Booking', 'Miscellaneous'].map((cat, idx) => {
                        const count = cat === 'All' ? expenses.length : expenses.filter(e => e.category === cat).length;
                        const sum = cat === 'All'
                          ? totalExpensesAmount
                          : expenses
                              .filter(e => e.category === cat)
                              .reduce((s, e) => s + convertCurrencyAmount(e.amount, e.currency || activeCurrency, activeCurrency), 0);
                        const isActive = selectedFilterCategory === cat;
                        
                        return (
                          <button
                            key={`${cat}-${idx}`}
                            type="button"
                            onClick={() => { setSelectedFilterCategory(cat); triggerNotification(`Filtered road items by: ${cat}`); }}
                            className={`text-[9.5px] font-mono px-2.5 py-1.5 rounded-lg border transition-all cursor-pointer flex items-center gap-1.5 ${
                              isActive 
                                ? 'bg-red-500/15 border-red-500/40 text-red-400 font-bold' 
                                : 'bg-[#151722]/50 border-zinc-850/60 text-zinc-400 hover:text-zinc-300 hover:bg-zinc-850/40'
                            }`}
                          >
                            <span>{cat === 'All' ? 'ALL' : cat}</span>
                            <span className={`text-[8px] px-1 rounded-md ${isActive ? 'bg-red-500/20 text-red-300' : 'bg-zinc-900 border border-zinc-800 text-zinc-500'}`}>
                              {count}
                            </span>
                            {sum > 0 && <span className="text-[8px] text-zinc-500 font-normal">({formatCurrency(sum, activeCurrency)})</span>}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {/* Controls Row (Search Box & Sort Down Selector) */}
                  <div className="flex flex-col sm:flex-row gap-2.5 pt-1">
                    {/* Search Field */}
                    <div className="flex-1 relative">
                      <input 
                        type="text"
                        value={expenseSearchQuery}
                        onChange={e => setExpenseSearchQuery(e.target.value)}
                        placeholder="Search line-items description..."
                        className="w-full bg-[#151722]/60 border border-zinc-850/80 hover:border-zinc-800 focus:border-red-500/30 text-xs text-zinc-200 rounded-xl pl-3.5 pr-8 py-2.5 outline-none font-mono placeholder:text-zinc-650 transition-all"
                      />
                      {expenseSearchQuery && (
                        <button
                          onClick={() => setExpenseSearchQuery('')}
                          className="absolute right-2 top-1/2 -translate-y-1/2 text-zinc-500 hover:text-zinc-300 text-[10px] uppercase font-mono px-1 rounded hover:bg-zinc-800 cursor-pointer"
                        >
                          clear
                        </button>
                      )}
                    </div>

                    {/* Sorting Select Dropdown */}
                    <div className="w-full sm:w-56 shrink-0 flex items-center gap-2">
                      <span className="text-[10px] font-mono text-zinc-500 uppercase tracking-widest hidden sm:inline">Sort:</span>
                      <select
                        value={expenseSortKey}
                        onChange={e => setExpenseSortKey(e.target.value as any)}
                        className="flex-1 bg-[#151722]/60 border border-zinc-850/80 hover:border-zinc-800 focus:border-red-500/30 text-xs text-zinc-200 rounded-xl px-3 py-2.5 outline-none font-mono cursor-pointer transition-all"
                      >
                        <option value="date_desc">Date: Newest First</option>
                        <option value="date_asc">Date: Oldest First</option>
                        <option value="amount_desc">Amount: High to Low</option>
                        <option value="amount_asc">Amount: Low to High</option>
                      </select>
                    </div>
                  </div>

                  {/* Horizontal Lists Header with Add triggers */}
                  <div className="space-y-3 pt-1 text-left">
                    <div className="flex justify-between items-center border-b border-zinc-850/60 pb-1.5">
                      <span className="text-[10px] font-mono text-zinc-400 font-bold uppercase tracking-widest">
                        Road Ledger Records ({filteredAndSortedExpenses.length} shown)
                      </span>
                      
                      <button 
                        type="button"
                        onClick={() => {
                          if (!showAddExpense && !checkWriteAllowed('log road expenses')) return;
                          setShowAddExpense(!showAddExpense);
                        }}
                        className="text-[9.5px] font-mono font-bold text-red-400 bg-red-400/10 px-3 py-1.5 rounded-lg hover:bg-red-400/20 flex items-center gap-1 active:scale-95 transition-all cursor-pointer border border-red-500/10"
                      >
                        <Plus className="w-3  h-3" />
                        Log road cost
                      </button>
                    </div>

                    {/* Inline Form to add road expense with dropdown & description */}
                    <AnimatePresence>
                      {showAddExpense && (
                        <motion.form 
                          onSubmit={handleAddExpense}
                          initial={{ height: 0, opacity: 0 }}
                          animate={{ height: "auto", opacity: 1 }}
                          exit={{ height: 0, opacity: 0 }}
                          className="bg-[#151722]/80 p-3.5 rounded-xl border border-red-500/20 space-y-3.5 overflow-hidden text-left shadow-2xl"
                        >
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                            <div>
                              <label className="block text-[9px] font-mono text-zinc-500 uppercase tracking-widest mb-1.5 font-bold">Category Preset</label>
                              <select
                                value={newExpenseCategory}
                                onChange={e => setNewExpenseCategory(e.target.value)}
                                className="w-full bg-[#111319] border border-zinc-800 rounded-xl px-3 py-2 text-xs text-white outline-none focus:ring-1 focus:ring-red-500/50 cursor-pointer font-mono"
                              >
                                <option value="Gas/Travel">Gas/Travel</option>
                                <option value="Lodging">Lodging</option>
                                <option value="Meals/Food">Meals/Food</option>
                                <option value="Equipment/Supplies">Equipment/Supplies</option>
                                <option value="Promotion/PR">Promotion/PR</option>
                                <option value="Venue/Booking">Venue/Booking Fees</option>
                                <option value="Miscellaneous">Miscellaneous</option>
                              </select>
                            </div>

                            <div>
                              <label className="block text-[9px] font-mono text-zinc-500 uppercase tracking-widest mb-1.5 font-bold">Expense Description (Details)</label>
                              <input 
                                type="text"
                                value={newExpenseDesc}
                                onChange={e => setNewExpenseDesc(e.target.value)}
                                placeholder="e.g., Van fuel stop, hotel room night 1"
                                className="w-full bg-[#111319] border border-zinc-800 rounded-xl px-3 py-2 text-xs text-white outline-none focus:ring-1 focus:ring-red-500/50 font-mono"
                                required
                              />
                            </div>
                          </div>

                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 items-end">
                            <div>
                              <label className="block text-[9px] font-mono text-zinc-500 uppercase tracking-widest mb-1.5 font-bold">Cost Label ({currencySymbol} {activeCurrency})</label>
                              <input 
                                type="number"
                                step={isZeroDecimalCurrency(activeCurrency) ? '1' : '0.01'}
                                value={newExpenseAmount}
                                onChange={e => setNewExpenseAmount(e.target.value)}
                                placeholder={isZeroDecimalCurrency(activeCurrency) ? '0' : '0.00'}
                                className="w-full bg-[#111319] border border-zinc-800 rounded-xl px-3 py-2 text-xs text-white outline-none focus:ring-1 focus:ring-red-500/50 text-right font-mono"
                                required
                              />
                            </div>
                            <div className="flex gap-2">
                              <button 
                                type="submit"
                                className="flex-1 py-2 bg-gradient-to-r from-red-600 to-red-500 text-white uppercase font-mono font-bold text-[10px] rounded-xl hover:from-red-500 hover:to-red-400 transition-colors cursor-pointer text-center select-none shadow-md"
                              >
                                Record Expense
                              </button>
                              <button 
                                type="button"
                                onClick={() => setShowAddExpense(false)}
                                className="py-2 px-3 border border-zinc-800 text-zinc-400 hover:text-white rounded-xl text-[10px] font-mono uppercase tracking-widest hover:bg-zinc-950 transition-colors cursor-pointer"
                              >
                                cancel
                              </button>
                            </div>
                          </div>
                        </motion.form>
                      )}
                    </AnimatePresence>

                    {/* Expenses List */}
                    {filteredAndSortedExpenses.length === 0 ? (
                      <div className="py-8 text-center text-zinc-650 font-mono text-xs uppercase bg-zinc-950/20 border border-zinc-900 border-dashed rounded-xl">
                        No ledger expense entries found matching criteria.
                      </div>
                    ) : (
                      <div className="space-y-2 max-h-[480px] overflow-y-auto pr-1 scrollbar-thin scrollbar-thumb-zinc-800">
                        {filteredAndSortedExpenses.map((exp, idx) => {
                          const categoryStyle = (() => {
                            switch(exp.category) {
                              case 'Gas/Travel': return { color: 'bg-amber-500/10 text-amber-400 border-amber-500/20' };
                              case 'Lodging': return { color: 'bg-blue-500/10 text-blue-400 border-blue-500/20' };
                              case 'Meals/Food': return { color: 'bg-emerald-500/10 text-emerald-400 border-emerald-500/20' };
                              case 'Equipment/Supplies': return { color: 'bg-purple-500/10 text-purple-400 border-purple-500/20' };
                              case 'Promotion/PR': return { color: 'bg-pink-500/10 text-pink-400 border-pink-500/20' };
                              case 'Venue/Booking': return { color: 'bg-cyan-500/10 text-cyan-400 border-cyan-500/20' };
                              default: return { color: 'bg-zinc-500/10 text-zinc-400 border-zinc-500/20' };
                            }
                          })();
                          const isConfirming = confirmDeleteExpenseId === exp.id;
                          const convertedExpAmt = convertCurrencyAmount(
                            exp.amount,
                            exp.currency || activeCurrency,
                            activeCurrency
                          );

                          return (
                            <div key={`${exp.id}-${idx}`} className="bg-[#151722]/40 rounded-xl p-3 border border-zinc-850 hover:border-zinc-800 transition-all group relative flex flex-col justify-between text-left space-y-2">
                              <div className="flex justify-between items-start gap-4">
                                <div className="space-y-1 min-w-0">
                                  <div className="flex items-center gap-2 flex-wrap">
                                    <span className={`text-[8.5px] font-mono px-2 py-0.5 rounded-full border ${categoryStyle.color}`}>
                                      {exp.category}
                                    </span>
                                    {exp.date && (
                                      <span className="text-[10px] text-zinc-500 font-mono tracking-wide">
                                        {exp.date}
                                      </span>
                                    )}
                                  </div>
                                  <h4 className="text-sm font-bold text-zinc-200 mt-1 break-words">
                                    {exp.description}
                                  </h4>
                                </div>
                                <div className="flex items-center gap-2 shrink-0">
                                  <span className="font-mono text-sm font-black text-rose-400">
                                    -{formatCurrency(exp.amount, exp.currency || activeCurrency)}
                                  </span>
                                  {isConfirming ? (
                                    <div className="flex items-center gap-1.5">
                                      <button
                                        type="button"
                                        onClick={() => handleDeleteExpense(exp.id, exp.description)}
                                        className="min-h-[44px] px-2.5 bg-rose-600 hover:bg-rose-500 text-white rounded-lg text-[10px] font-mono font-bold uppercase cursor-pointer"
                                      >
                                        Confirm
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() => setConfirmDeleteExpenseId(null)}
                                        className="min-h-[44px] px-2.5 bg-zinc-800 hover:bg-zinc-700 text-zinc-300 rounded-lg text-[10px] font-mono uppercase cursor-pointer"
                                      >
                                        Cancel
                                      </button>
                                    </div>
                                  ) : (
                                    <button 
                                      type="button"
                                      onClick={() => handleDeleteExpense(exp.id, exp.description)}
                                      className="min-w-[44px] min-h-[44px] flex items-center justify-center text-zinc-400 hover:text-red-400 hover:bg-red-500/10 rounded-lg active:scale-95 transition-all cursor-pointer"
                                      title="Delete record"
                                      aria-label={`Delete ${exp.description}`}
                                    >
                                      <Trash2 className="w-4 h-4" />
                                    </button>
                                  )}
                                </div>
                              </div>

                              {/* Progress contribution representation */}
                              <div className="w-full h-1 bg-zinc-900 rounded-full overflow-hidden">
                                <div 
                                  className="h-full bg-red-400 rounded-full transition-all duration-300"
                                  style={{ width: `${Math.min(100, Math.max(0, safePercentage(convertedExpAmt, totalExpensesAmount) ?? 0))}%` }}
                                />
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                </div>
          </V2ExpandableCard>

          <V2ExpandableCard
            theme="darkgrey"
            title="Sales by Show"
            isExpanded={!collapsed.showsList}
            onToggle={() => toggleCollapsedSection('showsList')}
            headerActions={
              <button
                type="button"
                onClick={exportShowsBreakdown}
                className="p-1.5 hover:bg-zinc-800 rounded-lg text-zinc-400 hover:text-white transition-colors cursor-pointer"
                title="Download Sales by Show CSV"
              >
                <Download className="w-3.5 h-3.5" />
              </button>
            }
          >
            <div className="p-4 space-y-2">
                  {showStats.length === 0 ? (
                    <div className="text-center py-6 text-zinc-500 font-mono text-xs">
                      No active shows registered during filtered period.
                    </div>
                  ) : (
                    showStats.map((show, idx) => {
                      const parsedShowTs = Date.parse(show.date || '');
                      const formattedShowDate = Number.isFinite(parsedShowTs)
                        ? new Date(parsedShowTs).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' })
                        : 'Date TBA';
                      return (
                      <div 
                        key={show.id || idx}
                        className="p-3 bg-zinc-950/60 rounded-xl border border-zinc-900/80 flex items-center justify-between"
                      >
                        <div className="truncate pr-2">
                          <span className="text-xs font-bold font-display text-white block truncate">
                            {show.name}
                          </span>
                          <span className="text-[9px] font-mono text-zinc-500 block truncate">
                            {formattedShowDate} • {show.city || 'Location TBA'}
                          </span>
                        </div>

                        <div className="text-right whitespace-nowrap">
                          <span className="text-xs font-mono font-bold text-emerald-400 block">
                            {formatCurrency(show.computedTotal, show.showCurrency)}
                          </span>
                          <span className="text-[9px] text-zinc-500 font-mono block">
                            {show.itemsSold} items
                          </span>
                        </div>
                      </div>
                      );
                    })
                  )}
                </div>
          </V2ExpandableCard>

          <V2ExpandableCard
            theme="darkgrey"
            title="Payment Processing"
            isExpanded={!collapsed.payments}
            onToggle={() => toggleCollapsedSection('payments')}
          >
            <div className="p-4 flex flex-col items-center">
                  
                  {/* Dynamic Animated Circular Graph representing percentages of payment types */}
                  <div className="relative w-36 h-36 flex items-center justify-center">
                    <svg className="w-full h-full" viewBox="0 0 100 100">
                      {/* Background circle */}
                      <circle
                        cx="50"
                        cy="50"
                        r={38}
                        fill="transparent"
                        stroke="#1c1e24"
                        strokeWidth={7}
                      />
                      
                      {(() => {
                        const totalCount = paymentBreakdown.count;
                        const cardVal = totalCount === 0 ? 0 : paymentBreakdown.cardPct;
                        const cashVal = totalCount === 0 ? 0 : paymentBreakdown.cashPct;
                        const otherVal = totalCount === 0 ? 0 : paymentBreakdown.otherPct;

                        let currentAngle = -90;
                        const radius = 38;
                        const strokeWidth = 7;
                        const circum = 2 * Math.PI * radius; // 238.76

                        return [
                          { value: cardVal, color: '#00ffcc' },
                          { value: cashVal, color: '#f59e0b' },
                          { value: otherVal, color: '#a855f7' }
                        ].map((segment, idx) => {
                          if (segment.value <= 0) return null;
                          const strokeLength = (segment.value / 100) * circum;
                          const segmentAngle = currentAngle;
                          currentAngle += (segment.value / 100) * 360;

                          return (
                            <motion.circle
                              key={`report-donut-seg-${segment.color}-${idx}`}
                              cx="50"
                              cy="50"
                              r={radius}
                              fill="transparent"
                              stroke={segment.color}
                              strokeWidth={strokeWidth}
                              strokeDasharray={`${strokeLength} ${circum - strokeLength}`}
                              initial={{ strokeDashoffset: strokeLength }}
                              animate={{ strokeDashoffset: 0 }}
                              transition={{ duration: 1.2, ease: "easeInOut", delay: 0.1 * idx }}
                              style={{ 
                                transform: `rotate(${segmentAngle}deg)`, 
                                transformOrigin: 'center'
                              }}
                              strokeLinecap="round"
                            />
                          );
                        });
                      })()}
                    </svg>

                    {/* Centered Meta Stats */}
                    <div className="absolute flex flex-col items-center justify-center text-center">
                      <span className="text-[10px] font-mono text-zinc-500 uppercase tracking-widest leading-none">Total</span>
                      <span className="text-sm font-sans font-black text-white mt-0.5 leading-none">{paymentBreakdown.count}</span>
                      <span className="text-[8px] font-mono text-teal-400 mt-1 leading-none">Txns</span>
                    </div>
                  </div>

                  {/* Payment breakout details list */}
                  <div className="w-full mt-4 space-y-2">
                    <div className="flex items-center justify-between bg-zinc-950/40 p-2.5 rounded-xl border border-zinc-900 text-xs">
                      <div className="flex items-center gap-2">
                        <div className="w-2.5 h-2.5 rounded-full bg-[#00ffcc]" />
                        <span className="font-bold text-zinc-300">Card / Tap Payments</span>
                      </div>
                      <span className="font-mono font-bold text-white">{paymentBreakdown.cardPct}%</span>
                    </div>

                    <div className="flex items-center justify-between bg-zinc-950/40 p-2.5 rounded-xl border border-zinc-900 text-xs">
                      <div className="flex items-center gap-2">
                        <div className="w-2.5 h-2.5 rounded-full bg-amber-500" />
                        <span className="font-bold text-zinc-300">Cash Payments</span>
                      </div>
                      <span className="font-mono font-bold text-white">{paymentBreakdown.cashPct}%</span>
                    </div>

                    <div className="flex items-center justify-between bg-zinc-950/40 p-2.5 rounded-xl border border-zinc-900 text-xs">
                      <div className="flex items-center gap-2">
                        <div className="w-2.5 h-2.5 rounded-full bg-purple-500" />
                        <span className="font-bold text-zinc-300">QR / Online / Other</span>
                      </div>
                      <span className="font-mono font-bold text-white">{paymentBreakdown.otherPct}%</span>
                    </div>
                  </div>

                </div>
          </V2ExpandableCard>
        </div>

        
        {/* ==================== CLUSTER III & IV (Full Command) ==================== */}
        {bandViewMode === 'full' && (
          <>
            {/* ==================== CLUSTER III: COMMISSIONS & SPLITS ==================== */}
            <div className="px-5 py-3 bg-[#0e1117] border-y border-zinc-800/80 mt-4 mb-1 flex items-center justify-between select-none">
              <h3 className="text-xs font-display font-black text-amber-400 uppercase tracking-widest">Commissions &amp; Splits</h3>
              <span className="text-[9px] font-mono text-zinc-500 uppercase">{teamMembers.length} Recipients</span>
            </div>
            <div className="flex flex-col">
              <V2ExpandableCard
                theme="yellow"
                title="Team Performance & Splits"
                isExpanded={!collapsed.team}
                onToggle={() => toggleCollapsedSection('team')}
              >
                <div className="p-4 space-y-4">
                      <div className="space-y-3 pt-1">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-[10px] font-mono text-zinc-400 font-bold uppercase tracking-widest block">
                            Commission &amp; Split Payouts ({activeCurrency})
                          </span>
                          <span
                            className={`text-[9px] font-mono font-bold px-2 py-0.5 rounded border ${
                              totalTeamSplitRate > 100
                                ? 'bg-amber-500/15 border-amber-500/40 text-amber-300'
                                : 'bg-zinc-900 border-zinc-800 text-zinc-400'
                            }`}
                          >
                            Total: {totalTeamSplitRate}%
                          </span>
                        </div>

                        {teamMembers.map((member, idx) => {
                          const safeRate = clampSplitRate(member.commissionRate);
                          const computedCommission = safeDivide(safeFiniteNumber(totalRevenue, 0) * safeRate, 100, 0);
                          const isEditing = editingTeamId === member.id;

                          const directSales = filteredSales.filter(
                            (s) => s.team_member_id && s.team_member_id === member.id
                          );
                          const directTotal = directSales.reduce(
                            (acc, s) =>
                              acc +
                              convertCurrencyAmount(
                                safeFiniteNumber(s.amount, 0) * safeFiniteNumber(s.quantity, 1),
                                s.currency || activeCurrency,
                                activeCurrency
                              ),
                            0
                          );
                          const directCount = directSales.length;

                          return (
                            <div 
                              key={`${member.id}-${idx}`}
                              className="p-3 bg-zinc-950/60 border border-zinc-900 rounded-xl space-y-2"
                            >
                              <div className="flex justify-between items-start text-xs">
                                <div>
                                  <span className="font-bold text-white block">
                                    {member?.name}
                                  </span>
                                  <span className="text-[9px] font-mono text-zinc-500">
                                    {member.role}
                                  </span>
                                </div>
                                
                                <div className="text-right flex flex-col items-end gap-1.5">
                                  {isEditing ? (
                                    <div className="flex items-center gap-1.5" onClick={e => e.stopPropagation()}>
                                      <input 
                                        type="number"
                                        min="0"
                                        max="100"
                                        step="0.5"
                                        value={editRateVal}
                                        onChange={e => setEditRateVal(e.target.value)}
                                        className="w-14 bg-zinc-900 border border-zinc-800 rounded px-1.5 py-0.5 text-right font-mono text-[10px] font-bold text-white outline-none focus:ring-1 focus:ring-amber-500"
                                        placeholder="%"
                                      />
                                      <button
                                        type="button"
                                        onClick={() => handleUpdateCommission(member.id)}
                                        className="px-1.5 py-0.5 bg-amber-500 text-black text-[9px] font-mono font-bold rounded cursor-pointer"
                                      >
                                        Save
                                      </button>
                                    </div>
                                  ) : (
                                    <div className="flex items-center gap-2">
                                      <span 
                                        onClick={() => {
                                          if (!checkWriteAllowed('edit team commission splits')) return;
                                          setEditingTeamId(member.id);
                                          setEditRateVal(safeRate.toString());
                                        }}
                                        className="text-[9px] font-mono text-amber-500 font-bold bg-amber-500/10 px-1.5 py-0.5 rounded cursor-pointer hover:bg-amber-500/20"
                                        title={isWriteLocked ? 'Upgrade to edit commission splits' : 'Click to Edit Commission Rate'}
                                      >
                                        {safeRate}% cut
                                      </span>
                                      <span className="font-mono font-bold text-[#00ffcc] block">
                                        {formatCurrency(computedCommission, activeCurrency)}
                                      </span>
                                    </div>
                                  )}
                                  
                                  <div className="text-[9.5px] font-mono text-zinc-400 bg-zinc-905 px-1.5 py-0.5 rounded border border-zinc-900">
                                    Direct: <span className="text-white font-bold">{directCount} txn</span> ({formatCurrency(directTotal, activeCurrency)} gen)
                                  </div>
                                </div>
                              </div>
                              
                              <div className="w-full h-1 bg-zinc-900 rounded-full overflow-hidden">
                                <div 
                                  className="h-full bg-amber-500 rounded-full"
                                  style={{ width: `${safeRate}%` }}
                                />
                              </div>
                            </div>
                          );
                        })}
                      </div>

                    </div>
              </V2ExpandableCard>
            </div>

            
            {/* ==================== CLUSTER IV: PREDICTIVE MODELS ==================== */}
            <div className="px-5 py-3 bg-[#0e1117] border-y border-zinc-800/80 mt-4 mb-1 flex items-center justify-between select-none">
              <h3 className="text-xs font-display font-black text-emerald-400 uppercase tracking-widest">Predictive &amp; Operational Models</h3>
              <span className="text-[9px] font-mono text-zinc-500 uppercase">Live Telemetry</span>
            </div>
            <div className="flex flex-col">
              <V2ExpandableCard
                theme="green"
                title="Booking Advisor & Turnout"
                isExpanded={!collapsed.bookingAdvisor}
                onToggle={() => toggleCollapsedSection('bookingAdvisor')}
                headerActions={<span className="p-1 px-2 rounded bg-amber-500/10 border border-amber-500/20 text-amber-500 font-mono text-[8.5px] font-black uppercase tracking-wider">
                    Audited Predictor
                  </span>}
              >
                <div className="p-4 bg-zinc-950/20 border-t border-zinc-900/50">
                      <BookingAdvisorAnalytics 
                        shows={scopedShows}
                        setShows={setShows}
                        sales={scopedSales}
                        activeBandId={resolvedBandKey}
                        isWriteLocked={isWriteLocked}
                        guardBandWriteAction={guardBandWriteAction}
                        triggerNotification={triggerNotification}
                        addLog={addLog}
                        bandName={bandName}
                      />
                    </div>
              </V2ExpandableCard>

              <V2ExpandableCard
                theme="green"
                title="Location Yield Matrix"
                isExpanded={!collapsed.netProximity}
                onToggle={() => toggleCollapsedSection('netProximity')}
              >
                <div className="p-5 bg-zinc-950/20 space-y-4">
                      <div className="space-y-3">
                        <span className="block text-[8.5px] text-zinc-500 font-mono uppercase tracking-widest text-left font-bold">Market Revenue Breakdown</span>
                        {locationYieldNodes.length === 0 ? (
                          <div className="py-6 text-center text-zinc-500 font-mono text-xs bg-zinc-950/40 border border-dashed border-zinc-800 rounded-xl">
                            No shows scheduled in this timeframe to compute market yields.
                          </div>
                        ) : (
                          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                            {locationYieldNodes.map((node, index) => (
                              <div 
                                key={`${node.city}-${index}`} 
                                className="bg-[#151722]/50 rounded-xl p-4 border border-zinc-850 hover:border-zinc-800 transition-all flex flex-col justify-between text-left min-h-[96px]"
                              >
                                <div className="flex items-center justify-between">
                                  <span className="text-[9px] font-mono font-bold text-zinc-400 bg-zinc-950 px-2 py-0.5 rounded border border-zinc-850">
                                    {node.showCount} {node.showCount === 1 ? 'SHOW' : 'SHOWS'}
                                  </span>
                                  <span className="text-[8px] text-zinc-500 uppercase tracking-wider font-mono">AVG/SHOW</span>
                                </div>
                                <div className="mt-2">
                                  <span className="text-[11px] font-bold text-white font-mono block leading-tight truncate">{node.city}</span>
                                  <span className="text-xs font-mono font-bold text-[#00ffcc] block mt-1">
                                    {formatCurrency(node.yieldPerShow, node.currency)} / SHOW
                                  </span>
                                  {node.yieldPerHead !== null && (
                                    <span className="text-[9px] font-mono text-zinc-500 block mt-0.5">
                                      {formatCurrency(node.yieldPerHead, node.currency)} / head
                                    </span>
                                  )}
                                </div>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    </div>
              </V2ExpandableCard>

              <V2ExpandableCard
                theme="green"
                title="Promoter & Venue Splits"
                isExpanded={!collapsed.promoterSplit}
                onToggle={() => toggleCollapsedSection('promoterSplit')}
              >
                <div className="p-5 bg-zinc-950/20 space-y-4">
                      <div className="space-y-3">
                        <span className="block text-[8.5px] text-zinc-500 font-mono uppercase tracking-widest text-left font-bold">Settlement &amp; Variance Audit</span>

                        {promoterSplitAudit.settledCount === 0 ? (
                          <div className="py-6 text-center text-zinc-500 font-mono text-xs bg-zinc-950/40 border border-dashed border-zinc-800 rounded-xl">
                            No closed show settlements found. Complete a show settlement to verify venue cuts and guarantees.
                          </div>
                        ) : (
                          <>
                            <div className="grid grid-cols-3 gap-2">
                              <div className="p-2.5 rounded-xl bg-zinc-950/60 border border-zinc-900 text-left">
                                <span className="text-[8px] font-mono text-zinc-500 uppercase block">Guarantees</span>
                                <span className="text-xs font-mono font-bold text-white block mt-0.5">
                                  {formatCurrency(promoterSplitAudit.totalGuarantees, promoterSplitAudit.currency)}
                                </span>
                              </div>
                              <div className="p-2.5 rounded-xl bg-zinc-950/60 border border-zinc-900 text-left">
                                <span className="text-[8px] font-mono text-zinc-500 uppercase block">Venue Cuts</span>
                                <span className="text-xs font-mono font-bold text-amber-400 block mt-0.5">
                                  {formatCurrency(promoterSplitAudit.totalVenueCut, promoterSplitAudit.currency)}
                                </span>
                              </div>
                              <div className="p-2.5 rounded-xl bg-zinc-950/60 border border-zinc-900 text-left">
                                <span className="text-[8px] font-mono text-zinc-500 uppercase block">Band Net</span>
                                <span className="text-xs font-mono font-bold text-[#00ffcc] block mt-0.5">
                                  {formatCurrency(promoterSplitAudit.totalNetPayout, promoterSplitAudit.currency)}
                                </span>
                              </div>
                            </div>

                            {promoterSplitAudit.validatedCount > 0 && (
                              <div className="p-4 bg-emerald-950/20 text-emerald-400 rounded-xl border border-emerald-900/40 flex items-center gap-3">
                                <Check className="w-5 h-5 shrink-0 bg-emerald-500/10 p-1 rounded-full" />
                                <div className="text-left">
                                  <span className="font-mono text-[10px] font-black block uppercase tracking-wider">
                                    {promoterSplitAudit.validatedCount} {promoterSplitAudit.validatedCount === 1 ? 'Settlement' : 'Settlements'} Validated
                                  </span>
                                  <p className="text-[9.5px] text-zinc-400 font-mono mt-0.5">
                                    Recorded guarantees and house-fee deductions reconcile without discrepancy.
                                  </p>
                                </div>
                              </div>
                            )}

                            {promoterSplitAudit.varianceCount > 0 && (
                              <div className="p-4 bg-red-950/20 text-red-400 rounded-xl border border-red-900/40 flex items-center gap-3">
                                <AlertTriangle className="w-5 h-5 shrink-0 bg-red-500/10 p-1 rounded-full" />
                                <div className="text-left">
                                  <span className="font-mono text-[10px] font-black block uppercase tracking-wider">
                                    {promoterSplitAudit.varianceCount} {promoterSplitAudit.varianceCount === 1 ? 'Variance' : 'Variances'} Detected
                                  </span>
                                  <p className="text-[9.5px] text-zinc-400 font-mono mt-0.5">
                                    {promoterSplitAudit.flaggedShows
                                      .map((f) => `${f.label} (${formatCurrency(f.varianceAmount, f.currency)})`)
                                      .join(' • ')}
                                  </p>
                                </div>
                              </div>
                            )}
                          </>
                        )}
                      </div>
                    </div>
              </V2ExpandableCard>

              <V2ExpandableCard
                theme="green"
                title="Sales Velocity & Reorders"
                isExpanded={!collapsed.velocityForecasting}
                onToggle={() => toggleCollapsedSection('velocityForecasting')}
                headerActions={<span className="p-1 px-2 rounded bg-[#ff9900]/10 border border-[#ff9900]/20 text-[#ff9900] font-mono text-[8.5px] font-black uppercase tracking-wider">
                    RUNWAY PREDICTOR
                  </span>}
              >
                <div className="p-5 bg-zinc-950/20 space-y-4">
                      <div className="space-y-3">
                        <span className="block text-[8.5px] text-zinc-500 font-mono uppercase tracking-widest text-left font-bold">Predictive Stock Replenishment Timeline</span>
                        
                        {stockVelocityItems.length === 0 ? (
                          <div className="py-6 text-center text-zinc-500 font-mono text-xs bg-zinc-950/40 border border-dashed border-zinc-800 rounded-xl">
                            No inventory items configured for this band yet.
                          </div>
                        ) : (
                          <div className="space-y-3">
                            {stockVelocityItems.slice(0, 4).map((vItem, idx) => (
                              <div key={`${vItem.id}-${idx}`} className="bg-[#151722]/50 rounded-xl p-4 border border-zinc-850 space-y-2.5">
                                <div className="flex justify-between items-center text-[10px] font-mono leading-none gap-2">
                                  <span className="text-zinc-200 font-bold truncate">{vItem.name}</span>
                                  <span className={`font-extrabold uppercase shrink-0 ${
                                    vItem.status === 'Critical'
                                      ? 'text-rose-400'
                                      : vItem.status === 'Warning'
                                      ? 'text-[#ff9900]'
                                      : 'text-emerald-400'
                                  }`}>
                                    {vItem.daysRunway !== null
                                      ? `${vItem.daysRunway} Days Runway`
                                      : `${vItem.totalStock} Units On Hand`}
                                  </span>
                                </div>

                                <div className="w-full h-2 bg-zinc-950 rounded-full overflow-hidden border border-zinc-900">
                                  <div
                                    className="h-full bg-gradient-to-r from-red-500 via-[#ff9900] to-emerald-400 rounded-full transition-all"
                                    style={{ width: `${vItem.runwayFillPct}%` }}
                                  />
                                </div>

                                <div className="flex justify-between items-center text-[9px] font-mono text-zinc-500">
                                  <span>{vItem.dailyVelocity} units/day • Table {vItem.tableStock} / Van {vItem.vanStock}</span>
                                  <span className="uppercase font-bold text-zinc-400">{vItem.status}</span>
                                </div>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    </div>
              </V2ExpandableCard>

              <V2ExpandableCard
                theme="green"
                title="Stock Impact"
                isExpanded={!collapsed.stock}
                onToggle={() => toggleCollapsedSection('stock')}
              >
                <div className="p-4 space-y-3">
                      <span className="text-[10px] font-mono text-zinc-400 font-bold uppercase tracking-widest block">
                        Catalog Velocity &amp; Reorder Alerts
                      </span>

                      <div className="space-y-2">
                        {stockDepletionRates.length === 0 ? (
                          <div className="text-center py-6 text-zinc-500 font-mono text-xs">
                            No inventory stock items found for this band.
                          </div>
                        ) : (
                          stockDepletionRates.slice(0, 4).map((item, idx) => (
                            <div 
                              key={item.id || idx}
                              className="p-3 bg-zinc-950/60 rounded-xl border border-zinc-900/80 flex items-center justify-between"
                            >
                              <div>
                                <span className="text-xs font-bold text-white block">
                                  {item?.name}
                                </span>
                                <span className="text-[9px] font-mono text-zinc-500 block">
                                  Sold rate: {item.dailyVelocity} units/day • Table Stock: <span className="text-white font-bold">{item.table_stock}</span> / Van: {item.van_stock}
                                </span>
                              </div>

                              <div>
                                <span className={`text-[9px] font-mono uppercase font-bold px-2 py-0.5 rounded-full ${
                                  item.warningBadge === 'Critical' 
                                    ? 'bg-red-500/10 text-red-500 border border-red-500/20' 
                                    : item.warningBadge === 'Warning'
                                    ? 'bg-amber-500/10 text-amber-500 border border-amber-500/20'
                                    : 'bg-emerald-500/10 text-emerald-400 border border-emerald-500/20'
                                }`}>
                                  {item.warningBadge}
                                </span>
                              </div>
                            </div>
                          ))
                        )}
                      </div>
                    </div>
              </V2ExpandableCard>
            </div>
          </>
        )}

      </div>

    </div>
  );
}
