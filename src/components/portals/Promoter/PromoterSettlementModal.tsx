import React, { useEffect, useMemo, useState } from 'react';
import {
  X,
  DollarSign,
  CheckCircle2,
  Receipt,
  Plus,
  Trash2,
  AlertTriangle,
  Download,
  Printer,
  Percent,
  Users,
  Globe,
  ChevronDown,
  ChevronUp,
  Wine,
} from 'lucide-react';
import { getSupabase, executeWithSchemaResilience, ensureUUID } from '../../../supabase';
import { invalidateSupabaseQueryCache } from '../../../lib/supabaseQueryCache';
import { Offer, UserProfile } from '../../../types';
import {
  useLocalePreferences,
  SUPPORTED_CURRENCIES,
  CurrencyCode,
  formatCurrency,
  getCurrencySymbol,
  normalizeCurrencyCode,
  formatTimeWithPreference,
  formatDateWithPreference,
} from '../../../utils/localePreferences';
import { readScopedStorageItem } from '../../../utils/scopedStorage';
import {
  buildCsvString,
  generateFinancialPdfBlob,
  triggerSafeFileDownload,
} from '../../../utils/financeExport';
import {
  EMPTY_VENUE_BAR_METRICS,
  VenueBarMetrics,
  computeVenueBarPnL,
  resolvePromoterOperatingConfig,
  shouldShowVenueBarModule,
} from '../../../utils/promoterOperatingModel';

export type DealTermsType = 'flat_guarantee' | 'door_split' | 'guarantee_vs_split';
export type SettlementPayMethod =
  | 'Cash'
  | 'Bank Transfer / SEPA'
  | 'PayPal'
  | 'Interac'
  | 'Venmo'
  | 'Stripe';

export interface SettlementBandPayout {
  id: string;
  band_id: string;
  band_name: string;
  deal_type: DealTermsType;
  guarantee: number;
  split_pct: number;
  computed_payout: number;
  paid: boolean;
  paid_method?: SettlementPayMethod;
  paid_at?: string;
}

export interface SettlementExpenseItem {
  id: string;
  label: string;
  category: 'Venue Room Fee' | 'Sound / Lighting Tech' | 'Security' | 'Hospitality' | 'Other';
  amount: number;
}

export interface ShowSettlementRecord {
  event_id: string;
  event_name: string;
  date: string;
  currency?: string;
  presale_revenue: number;
  walkup_door_revenue: number;
  walkup_door_count: number;
  bar_guarantee?: number;
  merch_gross?: number;
  merch_cut_pct?: number;
  merch_cut_amount?: number;
  additional_revenue?: number;
  gross_receipts: number;
  vat_gst_percent?: number;
  vat_gst_amount?: number;
  performance_rights_fee?: number;
  performance_rights_society?: string;
  withholding_tax_percent?: number;
  total_withholding_tax?: number;
  total_expenses: number;
  net_door: number;
  total_band_payouts: number;
  co_promoter_name?: string;
  co_promoter_split_pct?: number;
  co_promoter_share?: number;
  promoter_net: number;
  is_home_venue?: boolean;
  venue_bar_metrics?: VenueBarMetrics;
  venue_bar_gross?: number;
  venue_bar_per_head?: number;
  venue_bar_net?: number;
  venue_misc_income?: number;
  venue_house_operating_costs?: number;
  true_net_nightly_profit?: number;
  expenses: SettlementExpenseItem[];
  payouts: SettlementBandPayout[];
  updated_at: string;
}

interface PromoterSettlementModalProps {
  isOpen: boolean;
  onClose: () => void;
  eventData: any | null;
  userProfile: UserProfile;
  offers?: Offer[];
  localSalesList?: any[];
  bands?: any[];
  onSettlementSaved?: (eventId: string, record: ShowSettlementRecord) => void;
  triggerNotification?: (msg: string) => void;
  currency?: string;
}

export default function PromoterSettlementModal({
  isOpen,
  onClose,
  eventData,
  userProfile,
  offers = [],
  localSalesList = [],
  bands = [],
  onSettlementSaved,
  triggerNotification,
  currency,
}: PromoterSettlementModalProps) {
  const { prefs: localePrefs } = useLocalePreferences();
  const [presaleRevenue, setPresaleRevenue] = useState<number>(0);
  const [walkupCount, setWalkupCount] = useState<number>(0);
  const [walkupPrice, setWalkupPrice] = useState<number>(25);
  const [walkupSourceLabel, setWalkupSourceLabel] = useState<string>('Door Terminal');
  const [barGuarantee, setBarGuarantee] = useState<number>(0);
  const [merchGross, setMerchGross] = useState<number>(0);
  const [merchCutPct, setMerchCutPct] = useState<number>(0);
  const [coPromoterName, setCoPromoterName] = useState<string>('');
  const [coPromoterSplitPct, setCoPromoterSplitPct] = useState<number>(0);
  const [expenses, setExpenses] = useState<SettlementExpenseItem[]>([]);
  const [bandRows, setBandRows] = useState<Omit<SettlementBandPayout, 'computed_payout'>[]>([]);
  const [presaleTicketCount, setPresaleTicketCount] = useState<number>(0);
  const [venueBarMetrics, setVenueBarMetrics] = useState<VenueBarMetrics>(EMPTY_VENUE_BAR_METRICS);
  const [showVenueBarCard, setShowVenueBarCard] = useState<boolean>(false);
  const [opModelRev, setOpModelRev] = useState<number>(0);
  useEffect(() => {
    const onOpChanged = () => setOpModelRev((r) => r + 1);
    window.addEventListener('nexus_promoter_operating_model_changed', onOpChanged);
    return () => window.removeEventListener('nexus_promoter_operating_model_changed', onOpChanged);
  }, []);
  const operatingConfig = useMemo(
    () => resolvePromoterOperatingConfig(userProfile),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [userProfile, opModelRev]
  );
  const showVenueBarModule = useMemo(
    () => shouldShowVenueBarModule(operatingConfig.operating_model, eventData),
    [operatingConfig.operating_model, eventData]
  );
  const [newExpLabel, setNewExpLabel] = useState('');
  const [newExpCat, setNewExpCat] = useState<SettlementExpenseItem['category']>('Sound / Lighting Tech');
  const [newExpAmount, setNewExpAmount] = useState('');
  const [savingId, setSavingId] = useState<string | null>(null);
  const [selectedPayMethod, setSelectedPayMethod] = useState<Record<string, SettlementPayMethod>>({});
  const [vatGstPercent, setVatGstPercent] = useState<number>(0);
  const [withholdingTaxPercent, setWithholdingTaxPercent] = useState<number>(0);
  const [performanceRightsFee, setPerformanceRightsFee] = useState<number>(0);
  const [performanceRightsSociety, setPerformanceRightsSociety] = useState<string>('GEMA / PRS / SOCAN / APRA');
  const [showIntlTaxSection, setShowIntlTaxSection] = useState<boolean>(false);

  const orig = eventData?.original || eventData || {};
  const eventId = String(eventData?.id || orig?.id || '');
  const eventName = eventData?.name || orig?.festival_name || orig?.name || 'Show Settlement';
  const eventDate = eventData?.dateString || orig?.date || new Date().toISOString().split('T')[0];
  const formattedEventDate = formatDateWithPreference(eventDate, localePrefs.dateFormat, 'numeric') || eventDate;
  const venueName = eventData?.venueName || orig?.venue_name || orig?.venue || 'Venue TBA';
  const initialCurrencyCode = normalizeCurrencyCode(
    currency || orig?.settlement_currency || orig?.currency || eventData?.currency || localePrefs.currency
  );
  const [settlementCurrency, setSettlementCurrency] = useState<CurrencyCode>(initialCurrencyCode);
  const currencySymbol = getCurrencySymbol(settlementCurrency);
  const fmtMoney = (amount: number) => formatCurrency(amount, settlementCurrency);

  // Hydrate live receipts (including multi-device Supabase door walk-ups), expenses, and band deal terms
  useEffect(() => {
    if (!isOpen || !eventId) return;
    let cancelled = false;

    const hydrate = async () => {
      const storageKey = `nexus_show_settlement_${eventId}`;
      let savedRecord: ShowSettlementRecord | null = null;
      try {
        const raw = localStorage.getItem(storageKey);
        if (raw) savedRecord = JSON.parse(raw);
      } catch {
        // ignore
      }
      if (!savedRecord && orig?.settlement_data) {
        savedRecord = orig.settlement_data;
      }

      // 1. Pre-sale revenue & ticket count from SALES tiers + localSalesList
      let computedPresale = 0;
      let computedPresaleCount = 0;
      try {
        const ticketsStr = readScopedStorageItem('nexus_storefront_tickets_list', userProfile?.id);
        const allTiers = ticketsStr ? JSON.parse(ticketsStr) : [];
        const matchingTiers = Array.isArray(allTiers)
          ? allTiers.filter((t: any) => t.eventId === eventId || t.eventId === ensureUUID(eventId))
          : [];
        matchingTiers.forEach((t: any) => {
          computedPresale += (Number(t.price) || 0) * (Number(t.sold) || 0);
          computedPresaleCount += Number(t.sold) || 0;
        });
      } catch {
        // ignore
      }

      if (Array.isArray(orig?.ticket_tiers)) {
        const tierSum = orig.ticket_tiers.reduce(
          (sum: number, t: any) => sum + (Number(t.price) || 0) * (Number(t.sold) || 0),
          0
        );
        const tierCount = orig.ticket_tiers.reduce(
          (sum: number, t: any) => sum + (Number(t.sold) || 0),
          0
        );
        if (tierSum > computedPresale) computedPresale = tierSum;
        if (tierCount > computedPresaleCount) computedPresaleCount = tierCount;
      }

      const matchingDirectSales = (localSalesList || []).filter(
        (s: any) => s.show_id === eventId || s.show_id === ensureUUID(eventId)
      );
      const directSalesSum = matchingDirectSales.reduce(
        (sum: number, s: any) => sum + (Number(s.amount || s.total || 0) || 0),
        0
      );
      const directSalesQty = matchingDirectSales.reduce(
        (sum: number, s: any) => sum + (Number(s.quantity) || 1),
        0
      );
      computedPresale += directSalesSum;
      computedPresaleCount += directSalesQty;

      // 2. Walk-up door sales: prefer latest multi-device Supabase sync, fall back to localStorage
      let computedWalkupCount = Number(orig?.door_walkup_data?.doorSales || 0) || 0;
      let computedWalkupPrice =
        Number(orig?.door_walkup_data?.doorCashPrice || orig?.ticket_price || 25) || 25;
      let doorUpdatedAt = String(orig?.door_walkup_data?.updated_at || '');
      let sourceLabel = orig?.door_walkup_data ? 'Cloud Door Sync' : 'Door Terminal';

      try {
        const doorRaw =
          localStorage.getItem(`nexus_door_walkup_${eventId}`) ||
          localStorage.getItem(`nexus_door_walkup_${ensureUUID(eventId)}`);
        if (doorRaw) {
          const parsedDoor = JSON.parse(doorRaw);
          const localTime = String(parsedDoor.updated_at || '');
          if (!doorUpdatedAt || (localTime && localTime > doorUpdatedAt)) {
            computedWalkupCount = Number(parsedDoor.doorSales || 0) || 0;
            if (Number(parsedDoor.doorCashPrice) > 0) {
              computedWalkupPrice = Number(parsedDoor.doorCashPrice);
            }
            doorUpdatedAt = localTime;
            sourceLabel = 'Local Door Terminal';
          }
        }
      } catch {
        // ignore
      }

      // Live Supabase check for latest cross-device door_walkup_data & settlement_data
      const supabase = getSupabase();
      if (supabase) {
        try {
          const { data } = await supabase
            .from('shows')
            .select('door_walkup_data, settlement_data')
            .eq('id', ensureUUID(eventId))
            .maybeSingle();

          if (!cancelled && data) {
            if (data.door_walkup_data) {
              const cloudTime = String(data.door_walkup_data.updated_at || '');
              if (!doorUpdatedAt || (cloudTime && cloudTime >= doorUpdatedAt)) {
                computedWalkupCount = Number(data.door_walkup_data.doorSales || 0) || 0;
                if (Number(data.door_walkup_data.doorCashPrice) > 0) {
                  computedWalkupPrice = Number(data.door_walkup_data.doorCashPrice);
                }
                sourceLabel = 'Live Cloud Door Sync';
              }
            }
            if (!savedRecord && data.settlement_data) {
              savedRecord = data.settlement_data as ShowSettlementRecord;
            }
          }
        } catch {
          // Schema resilience: column may not exist on older DBs
        }
      }

      if (cancelled) return;

      setWalkupSourceLabel(sourceLabel);
      setPresaleRevenue(savedRecord?.presale_revenue ?? computedPresale);
      setPresaleTicketCount(computedPresaleCount);
      setWalkupCount(
        savedRecord ? Math.max(savedRecord.walkup_door_count, computedWalkupCount) : computedWalkupCount
      );
      setWalkupPrice(
        savedRecord && savedRecord.walkup_door_count > 0
          ? Math.round((savedRecord.walkup_door_revenue / savedRecord.walkup_door_count) * 100) / 100
          : computedWalkupPrice
      );
      setBarGuarantee(Number(savedRecord?.bar_guarantee || 0) || 0);
      setMerchGross(Number(savedRecord?.merch_gross || 0) || 0);
      setMerchCutPct(Number(savedRecord?.merch_cut_pct || 0) || 0);
      setCoPromoterName(String(savedRecord?.co_promoter_name || ''));
      setCoPromoterSplitPct(Number(savedRecord?.co_promoter_split_pct || 0) || 0);

      // Hydrate optional Venue & Bar P&L metrics (safe 0 defaults for legacy shows)
      const savedBar: Partial<VenueBarMetrics> = savedRecord?.venue_bar_metrics || {};
      const hydratedBarMetrics: VenueBarMetrics = {
        ...EMPTY_VENUE_BAR_METRICS,
        ...savedBar,
        bar_gross_sales: Number(savedBar.bar_gross_sales ?? savedRecord?.venue_bar_gross ?? 0) || 0,
        bar_cogs_pct:
          savedBar.bar_cogs_pct !== undefined && savedBar.bar_cogs_pct !== null
            ? Number(savedBar.bar_cogs_pct) || 0
            : EMPTY_VENUE_BAR_METRICS.bar_cogs_pct,
      };
      setVenueBarMetrics(hydratedBarMetrics);
      const hasSavedBar =
        hydratedBarMetrics.bar_gross_sales > 0 ||
        (hydratedBarMetrics.bar_draft_sales || 0) > 0 ||
        (hydratedBarMetrics.bar_liquor_sales || 0) > 0 ||
        (hydratedBarMetrics.bar_na_sales || 0) > 0 ||
        (hydratedBarMetrics.misc_coat_check || 0) > 0 ||
        (hydratedBarMetrics.misc_atm_split || 0) > 0 ||
        (hydratedBarMetrics.misc_parking || 0) > 0 ||
        (hydratedBarMetrics.misc_vip_tables || 0) > 0 ||
        (hydratedBarMetrics.misc_rentals_sponsors || 0) > 0 ||
        (hydratedBarMetrics.house_staff_payroll || 0) > 0 ||
        (hydratedBarMetrics.house_utilities_cleaning || 0) > 0;
      setShowVenueBarCard(hasSavedBar);

      // Hydrate per-show currency & optional international tax/rights lines (from saved record or linked offers)
      const matchingOffersForTax = (offers || []).filter((o) => {
        if (o.event_id && o.event_id === eventId) return true;
        if (
          o.date &&
          o.date === eventDate &&
          eventData?.venueName &&
          (o.venue_name || '').toLowerCase().includes(String(eventData.venueName).toLowerCase())
        )
          return true;
        return false;
      });
      const offerWithTax = matchingOffersForTax.find(
        (o) =>
          (o.vat_gst_percent && o.vat_gst_percent > 0) ||
          (o.withholding_tax_percent && o.withholding_tax_percent > 0) ||
          (o.performance_rights_fee && o.performance_rights_fee > 0)
      );
      const nextCurrency = normalizeCurrencyCode(
        savedRecord?.currency ||
          currency ||
          orig?.settlement_currency ||
          orig?.currency ||
          eventData?.currency ||
          offerWithTax?.currency ||
          localePrefs.currency
      );
      setSettlementCurrency(nextCurrency);

      const nextVat = Number(savedRecord?.vat_gst_percent ?? offerWithTax?.vat_gst_percent ?? 0) || 0;
      const nextWithholding =
        Number(savedRecord?.withholding_tax_percent ?? offerWithTax?.withholding_tax_percent ?? 0) || 0;
      const nextProFee =
        Number(savedRecord?.performance_rights_fee ?? offerWithTax?.performance_rights_fee ?? 0) || 0;
      const nextProSociety =
        savedRecord?.performance_rights_society ||
        offerWithTax?.performance_rights_society ||
        'GEMA / PRS / SOCAN / APRA';

      setVatGstPercent(nextVat);
      setWithholdingTaxPercent(nextWithholding);
      setPerformanceRightsFee(nextProFee);
      setPerformanceRightsSociety(nextProSociety);
      setShowIntlTaxSection(nextVat > 0 || nextWithholding > 0 || nextProFee > 0);

      // 3. Expenses from saved record OR event cost_ledger / breakeven_expenses
      if (savedRecord && Array.isArray(savedRecord.expenses) && savedRecord.expenses.length > 0) {
        setExpenses(savedRecord.expenses);
      } else {
        const ledger: any[] = Array.isArray(orig?.cost_ledger) ? orig.cost_ledger : [];
        if (ledger.length > 0) {
          setExpenses(
            ledger.map((item: any, idx: number) => {
              const rawCat = String(item.category || '').toLowerCase();
              let category: SettlementExpenseItem['category'] = 'Other';
              if (rawCat.includes('venue') || rawCat.includes('room')) category = 'Venue Room Fee';
              else if (rawCat.includes('sound') || rawCat.includes('light') || rawCat.includes('audio'))
                category = 'Sound / Lighting Tech';
              else if (rawCat.includes('security')) category = 'Security';
              else if (rawCat.includes('hospit') || rawCat.includes('cater') || rawCat.includes('lodg'))
                category = 'Hospitality';
              return {
                id: item.id || `exp-${idx}`,
                label: item.name || item.description || category,
                category,
                amount: Number(item.actual_cost || item.amount || item.estimated_cost || 0) || 0,
              };
            })
          );
        } else {
          let savedBreakeven = 0;
          try {
            const beRaw = localStorage.getItem(`nexus_breakeven_expenses_${eventId}`);
            if (beRaw) savedBreakeven = Number(beRaw) || 0;
          } catch {
            // ignore
          }
          const fallbackExp = Number(orig?.breakeven_expenses || orig?.proposed_budget || savedBreakeven || 0) || 0;
          setExpenses([
            { id: 'exp-room', label: 'Venue Room Fee', category: 'Venue Room Fee', amount: fallbackExp > 0 ? Math.round(fallbackExp * 0.4) : 0 },
            { id: 'exp-tech', label: 'Sound & Lighting Tech', category: 'Sound / Lighting Tech', amount: fallbackExp > 0 ? Math.round(fallbackExp * 0.3) : 0 },
            { id: 'exp-sec', label: 'Security Detail', category: 'Security', amount: fallbackExp > 0 ? Math.round(fallbackExp * 0.2) : 0 },
            { id: 'exp-hosp', label: 'Band Hospitality / Buyouts', category: 'Hospitality', amount: fallbackExp > 0 ? Math.round(fallbackExp * 0.1) : 0 },
          ]);
        }
      }

      // 4. Band payouts from saved record OR offers + lineup
      if (savedRecord && Array.isArray(savedRecord.payouts) && savedRecord.payouts.length > 0) {
        setBandRows(savedRecord.payouts.map(({ computed_payout: _cp, ...rest }) => rest));
        const methodMap: Record<string, SettlementPayMethod> = {};
        savedRecord.payouts.forEach((p) => {
          methodMap[p.id] = p.paid_method || 'Cash';
        });
        setSelectedPayMethod(methodMap);
      } else {
        const matchingOffers = (offers || []).filter((o) => {
          if (o.event_id && o.event_id === eventId) return true;
          if (
            o.date &&
            o.date === eventDate &&
            eventData?.venueName &&
            (o.venue_name || '').toLowerCase().includes(String(eventData.venueName).toLowerCase())
          )
            return true;
          return false;
        });
        const rawLineup: any[] = Array.isArray(orig?.lineup) ? orig.lineup : [];
        const rowMap = new Map<string, Omit<SettlementBandPayout, 'computed_payout'>>();

        rawLineup.forEach((act: any, idx: number) => {
          const bName = act.band_name || act.custom_name || act.name || `Act ${idx + 1}`;
          const key = String(act.band_id || bName).toLowerCase();
          const guaranteeVal = Number(act.guarantee_amount ?? act.guarantee ?? 0) || 0;
          rowMap.set(key, {
            id: act.id || `band-${idx}`,
            band_id: act.band_id || '',
            band_name: bName,
            deal_type: act.deal_type || 'flat_guarantee',
            guarantee: guaranteeVal,
            split_pct: Number(act.door_split_percentage || 0) || 0,
            paid: false,
          });
        });

        matchingOffers.forEach((o) => {
          if (o.status === 'declined') return;
          const key = String(o.band_id || o.band_name).toLowerCase();
          const splitPct =
            Number(
              o.door_split_percentage ??
                (o.venue_cut_percentage ? Math.max(0, 100 - o.venue_cut_percentage) : 0)
            ) || 0;
          const dealType: DealTermsType =
            o.deal_type ||
            (o.guarantee_amount > 0 && splitPct > 0
              ? 'guarantee_vs_split'
              : o.guarantee_amount === 0 && splitPct > 0
                ? 'door_split'
                : 'flat_guarantee');
          rowMap.set(key, {
            id: o.id,
            band_id: o.band_id,
            band_name: o.band_name,
            deal_type: dealType,
            guarantee: Number(o.guarantee_amount || 0) || 0,
            split_pct: splitPct,
            paid: false,
          });
        });

        if (rowMap.size === 0 && orig?.band_name) {
          rowMap.set(String(orig.band_id || orig.band_name).toLowerCase(), {
            id: `band-primary`,
            band_id: orig.band_id || '',
            band_name: orig.band_name,
            deal_type: 'flat_guarantee',
            guarantee: Number(orig.guarantee_amount || eventData?.guarantee || 0) || 0,
            split_pct: 0,
            paid: false,
          });
        }

        const initialRows = Array.from(rowMap.values());
        setBandRows(initialRows);
        const methodMap: Record<string, SettlementPayMethod> = {};
        initialRows.forEach((r) => {
          methodMap[r.id] = 'Cash';
        });
        setSelectedPayMethod(methodMap);
      }
    };

    void hydrate();
    return () => {
      cancelled = true;
    };
  }, [isOpen, eventId]);

  const walkupRevenue = useMemo(() => Math.max(0, walkupCount * walkupPrice), [walkupCount, walkupPrice]);
  const merchCutAmount = useMemo(
    () => Math.round(((Math.max(0, merchGross) * Math.min(100, Math.max(0, merchCutPct))) / 100) * 100) / 100,
    [merchGross, merchCutPct]
  );
  const additionalRevenue = useMemo(
    () => Math.max(0, barGuarantee) + merchCutAmount,
    [barGuarantee, merchCutAmount]
  );
  const grossReceipts = useMemo(
    () => Math.max(0, presaleRevenue + walkupRevenue),
    [presaleRevenue, walkupRevenue]
  );
  const totalInflow = useMemo(() => grossReceipts + additionalRevenue, [grossReceipts, additionalRevenue]);
  const totalExpenses = useMemo(
    () => expenses.reduce((sum, e) => sum + (Number(e.amount) || 0), 0),
    [expenses]
  );
  const vatGstAmount = useMemo(() => {
    const pct = Math.min(100, Math.max(0, Number(vatGstPercent) || 0));
    if (pct <= 0 || grossReceipts <= 0) return 0;
    return Math.round(((grossReceipts * pct) / 100) * 100) / 100;
  }, [grossReceipts, vatGstPercent]);

  const safePerformanceRightsFee = useMemo(
    () => Math.max(0, Number(performanceRightsFee) || 0),
    [performanceRightsFee]
  );

  const totalTaxAndRightsDeductions = useMemo(
    () => vatGstAmount + safePerformanceRightsFee,
    [vatGstAmount, safePerformanceRightsFee]
  );

  const netDoor = useMemo(
    () => Math.max(0, grossReceipts - vatGstAmount - totalExpenses - safePerformanceRightsFee),
    [grossReceipts, vatGstAmount, totalExpenses, safePerformanceRightsFee]
  );

  const computedPayouts = useMemo<SettlementBandPayout[]>(() => {
    return bandRows.map((row) => {
      const splitDollar = Math.round(((netDoor * (Number(row.split_pct) || 0)) / 100) * 100) / 100;
      let payout = Number(row.guarantee) || 0;
      if (row.deal_type === 'door_split') {
        payout = splitDollar;
      } else if (row.deal_type === 'guarantee_vs_split') {
        payout = Math.max(Number(row.guarantee) || 0, splitDollar);
      }
      return {
        ...row,
        computed_payout: payout,
      };
    });
  }, [bandRows, netDoor]);

  const totalBandPayouts = useMemo(
    () => computedPayouts.reduce((sum, p) => sum + p.computed_payout, 0),
    [computedPayouts]
  );

  const totalWithholdingTax = useMemo(() => {
    const pct = Math.min(100, Math.max(0, Number(withholdingTaxPercent) || 0));
    if (pct <= 0 || totalBandPayouts <= 0) return 0;
    return Math.round(((totalBandPayouts * pct) / 100) * 100) / 100;
  }, [totalBandPayouts, withholdingTaxPercent]);

  const preSplitNet = useMemo(
    () => totalInflow - totalTaxAndRightsDeductions - totalExpenses - totalBandPayouts,
    [totalInflow, totalTaxAndRightsDeductions, totalExpenses, totalBandPayouts]
  );

  const coPromoterShare = useMemo(() => {
    const pct = Math.min(100, Math.max(0, Number(coPromoterSplitPct) || 0));
    if (pct <= 0 || preSplitNet <= 0) return 0;
    return Math.round(((preSplitNet * pct) / 100) * 100) / 100;
  }, [preSplitNet, coPromoterSplitPct]);

  const promoterNet = useMemo(() => preSplitNet - coPromoterShare, [preSplitNet, coPromoterShare]);

  const estimatedTotalAttendance = useMemo(() => {
    const inferredPresaleCount =
      presaleTicketCount > 0
        ? presaleTicketCount
        : presaleRevenue > 0 && walkupPrice > 0
          ? Math.round(presaleRevenue / walkupPrice)
          : 0;
    return Math.max(0, inferredPresaleCount + walkupCount);
  }, [presaleTicketCount, presaleRevenue, walkupPrice, walkupCount]);

  const venueBarPnL = useMemo(
    () => computeVenueBarPnL(venueBarMetrics, promoterNet, estimatedTotalAttendance),
    [venueBarMetrics, promoterNet, estimatedTotalAttendance]
  );

  const updateVenueBarMetric = <K extends keyof VenueBarMetrics>(key: K, value: VenueBarMetrics[K]) => {
    setVenueBarMetrics((prev) => {
      const next = { ...prev, [key]: value };
      if (
        key === 'bar_draft_sales' ||
        key === 'bar_liquor_sales' ||
        key === 'bar_na_sales'
      ) {
        const sum =
          (Number(next.bar_draft_sales) || 0) +
          (Number(next.bar_liquor_sales) || 0) +
          (Number(next.bar_na_sales) || 0);
        next.bar_gross_sales = Math.round(sum * 100) / 100;
      }
      return next;
    });
  };

  if (!isOpen || !eventData) return null;

  const buildCurrentRecord = (payoutsList: SettlementBandPayout[]): ShowSettlementRecord => {
    const bandSum = payoutsList.reduce((s, p) => s + p.computed_payout, 0);
    const rawPreSplit = totalInflow - totalTaxAndRightsDeductions - totalExpenses - bandSum;
    const splitPct = Math.min(100, Math.max(0, Number(coPromoterSplitPct) || 0));
    const coShare =
      splitPct > 0 && rawPreSplit > 0 ? Math.round(((rawPreSplit * splitPct) / 100) * 100) / 100 : 0;
    const whPct = Math.min(100, Math.max(0, Number(withholdingTaxPercent) || 0));
    const whTotal = whPct > 0 && bandSum > 0 ? Math.round(((bandSum * whPct) / 100) * 100) / 100 : 0;
    const doorPromoterNet = rawPreSplit - coShare;
    const finalVenuePnL = showVenueBarModule
      ? computeVenueBarPnL(venueBarMetrics, doorPromoterNet, estimatedTotalAttendance)
      : null;

    return {
      event_id: eventId,
      event_name: eventName,
      date: eventDate,
      currency: settlementCurrency,
      presale_revenue: presaleRevenue,
      walkup_door_revenue: walkupRevenue,
      walkup_door_count: walkupCount,
      bar_guarantee: barGuarantee,
      merch_gross: merchGross,
      merch_cut_pct: merchCutPct,
      merch_cut_amount: merchCutAmount,
      additional_revenue: additionalRevenue,
      gross_receipts: grossReceipts,
      vat_gst_percent: vatGstPercent > 0 ? vatGstPercent : undefined,
      vat_gst_amount: vatGstAmount > 0 ? vatGstAmount : undefined,
      performance_rights_fee: safePerformanceRightsFee > 0 ? safePerformanceRightsFee : undefined,
      performance_rights_society:
        safePerformanceRightsFee > 0 ? performanceRightsSociety.trim() || 'Performance Rights' : undefined,
      withholding_tax_percent: whPct > 0 ? whPct : undefined,
      total_withholding_tax: whTotal > 0 ? whTotal : undefined,
      total_expenses: totalExpenses,
      net_door: netDoor,
      total_band_payouts: bandSum,
      co_promoter_name: coPromoterName.trim() || undefined,
      co_promoter_split_pct: splitPct || undefined,
      co_promoter_share: coShare || undefined,
      promoter_net: doorPromoterNet,
      is_home_venue: showVenueBarModule,
      ...(showVenueBarModule && finalVenuePnL
        ? {
            venue_bar_metrics: {
              ...venueBarMetrics,
              bar_gross_sales: finalVenuePnL.grossBarSales,
            },
            venue_bar_gross: finalVenuePnL.grossBarSales,
            venue_bar_per_head: finalVenuePnL.perHeadBarSpend,
            venue_bar_net: finalVenuePnL.barNet,
            venue_misc_income: finalVenuePnL.totalMiscIncome,
            venue_house_operating_costs: finalVenuePnL.totalHouseOperatingCosts,
            true_net_nightly_profit: finalVenuePnL.trueNetNightlyProfit,
          }
        : {}),
      expenses,
      payouts: payoutsList,
      updated_at: new Date().toISOString(),
    };
  };

  const persistSettlementRecord = async (
    nextPayouts: SettlementBandPayout[],
    notifyBand?: SettlementBandPayout
  ) => {
    const record = buildCurrentRecord(nextPayouts);

    try {
      localStorage.setItem(`nexus_show_settlement_${eventId}`, JSON.stringify(record));
    } catch {
      // ignore
    }

    const allPaid = nextPayouts.length > 0 && nextPayouts.every((p) => p.paid);
    const supabase = getSupabase();
    if (supabase) {
      const showUuid = ensureUUID(eventId);
      try {
        await executeWithSchemaResilience(
          (payload) => supabase.from('shows').update(payload).eq('id', showUuid),
          {
            settlement_data: record,
            revenue: totalInflow,
            is_settled: allPaid,
            settled_at: allPaid ? record.updated_at : undefined,
          }
        );
        invalidateSupabaseQueryCache('shows:');
      } catch (err) {
        console.warn('[Settlement] Supabase shows update note:', err);
      }

      if (notifyBand && notifyBand.paid) {
        const matchedBand = bands.find(
          (b) =>
            (notifyBand.band_id && String(b.id) === String(notifyBand.band_id)) ||
            (b.name && b.name.toLowerCase() === notifyBand.band_name.toLowerCase())
        );
        const recipientId = matchedBand?.user_id || matchedBand?.owner_id || notifyBand.band_id;
        if (recipientId && !String(recipientId).startsWith('external_')) {
          try {
            await executeWithSchemaResilience(
              (payload) => supabase.from('nexus_notifications').insert([payload]),
              {
                id: ensureUUID(`settle-${eventId}-${notifyBand.id}-${Date.now()}`),
                user_id: ensureUUID(String(recipientId)),
                recipient_id: ensureUUID(String(recipientId)),
                band_id: notifyBand.band_id ? ensureUUID(String(notifyBand.band_id)) : undefined,
                category: 'SETTLEMENT',
                type: 'settlement_paid',
                title: `Settlement Paid: ${eventName}`,
                message: `Your payout of ${fmtMoney(notifyBand.computed_payout)} for ${eventName} (${eventDate}) was marked PAID via ${notifyBand.paid_method || 'Cash'} by ${userProfile?.name || 'Promoter'}.`,
                reference_id: showUuid,
                data: {
                  event_id: eventId,
                  event_name: eventName,
                  payout: notifyBand.computed_payout,
                  currency: settlementCurrency,
                  method: notifyBand.paid_method,
                  paid_at: notifyBand.paid_at,
                },
                is_read: false,
                requires_push: true,
                created_at: notifyBand.paid_at || new Date().toISOString(),
              }
            );
          } catch (notifErr) {
            console.warn('[Settlement] Band notification note:', notifErr);
          }
        }
      }
    }

    onSettlementSaved?.(eventId, record);
    return record;
  };

  const handleToggleMarkPaid = async (rowId: string) => {
    setSavingId(rowId);
    try {
      const method = selectedPayMethod[rowId] || 'Cash';
      const nowIso = new Date().toISOString();
      let toggledTarget: SettlementBandPayout | undefined;

      const updatedBase = bandRows.map((row) => {
        if (row.id !== rowId) return row;
        const nextPaid = !row.paid;
        return {
          ...row,
          paid: nextPaid,
          paid_method: nextPaid ? method : undefined,
          paid_at: nextPaid ? nowIso : undefined,
        };
      });
      setBandRows(updatedBase);

      const updatedComputed: SettlementBandPayout[] = updatedBase.map((row) => {
        const splitDollar = Math.round(((netDoor * (Number(row.split_pct) || 0)) / 100) * 100) / 100;
        const payout =
          row.deal_type === 'door_split'
            ? splitDollar
            : row.deal_type === 'guarantee_vs_split'
              ? Math.max(Number(row.guarantee) || 0, splitDollar)
              : Number(row.guarantee) || 0;
        const full = { ...row, computed_payout: payout };
        if (row.id === rowId) toggledTarget = full;
        return full;
      });

      await persistSettlementRecord(updatedComputed, toggledTarget);
      if (toggledTarget?.paid) {
        triggerNotification?.(
          `Paid ${fmtMoney(toggledTarget.computed_payout)} to ${toggledTarget.band_name} via ${toggledTarget.paid_method}.`
        );
      } else if (toggledTarget) {
        triggerNotification?.(`Marked ${toggledTarget.band_name} payout as unpaid.`);
      }
    } finally {
      setSavingId(null);
    }
  };

  const handleAddExpense = () => {
    if (!newExpLabel.trim() || !newExpAmount) return;
    setExpenses((prev) => [
      ...prev,
      {
        id: `exp-${Date.now()}`,
        label: newExpLabel.trim(),
        category: newExpCat,
        amount: Math.max(0, Number(newExpAmount) || 0),
      },
    ]);
    setNewExpLabel('');
    setNewExpAmount('');
  };

  const handleSaveSnapshot = async () => {
    setSavingId('snapshot');
    try {
      await persistSettlementRecord(computedPayouts);
      triggerNotification?.(`Night-of-Show Settlement saved for ${eventName}.`);
    } finally {
      setSavingId(null);
    }
  };

  const handleExportPdf = async () => {
    const safeName = (eventName || 'settlement').toLowerCase().replace(/[^a-z0-9]+/g, '_');
    const promoterLabel =
      userProfile?.promoter_metadata?.business_name ||
      userProfile?.promoter_metadata?.brand_name ||
      userProfile?.name ||
      'Promoter';

    const blob = generateFinancialPdfBlob({
      bandName: eventName,
      reportType: 'NIGHT_OF_SHOW_SETTLEMENT',
      currency: settlementCurrency,
      footerText: `${promoterLabel} • Official Show Settlement Sheet • ${formattedEventDate}`,
      sections: [
        {
          title: 'Show & Box Office Summary',
          lines: [
            `Event: ${eventName}   |   Date: ${formattedEventDate}   |   Venue: ${venueName}`,
            `Pre-Sale Ticket Revenue: ${fmtMoney(presaleRevenue)}`,
            `Walk-Up Door Gross: ${fmtMoney(walkupRevenue)} (${walkupCount} tickets @ ${fmtMoney(walkupPrice)})`,
            `Box Office Gross Receipts: ${fmtMoney(grossReceipts)}`,
            ...(barGuarantee > 0 ? [`Bar Guarantee / Bonus: +${fmtMoney(barGuarantee)}`] : []),
            ...(merchCutAmount > 0
              ? [`Merch Cut (${merchCutPct}% of ${fmtMoney(merchGross)}): +${fmtMoney(merchCutAmount)}`]
              : []),
            `Total Gross Inflow: ${fmtMoney(totalInflow)}`,
            ...(vatGstAmount > 0 ? [`VAT / GST (${vatGstPercent}%): -${fmtMoney(vatGstAmount)}`] : []),
            ...(safePerformanceRightsFee > 0
              ? [`Performance Rights (${performanceRightsSociety}): -${fmtMoney(safePerformanceRightsFee)}`]
              : []),
            `Net Door Pool (After Tax, Rights & Expenses): ${fmtMoney(netDoor)}`,
          ],
        },
        {
          title: 'Production Expenses & Deductions',
          lines:
            expenses.length > 0
              ? [
                  ...expenses.map((e) => `${e.category} — ${e.label}: ${fmtMoney(e.amount)}`),
                  `Total Show Expenses: ${fmtMoney(totalExpenses)}`,
                ]
              : ['No expenses deducted.'],
        },
        {
          title: 'Artist Payouts & Deal Reconciliation',
          lines:
            computedPayouts.length > 0
              ? [
                  ...computedPayouts.map((b) => {
                    const whAmt =
                      withholdingTaxPercent > 0
                        ? Math.round(((b.computed_payout * withholdingTaxPercent) / 100) * 100) / 100
                        : 0;
                    const netAmt = Math.max(0, b.computed_payout - whAmt);
                    const taxNote =
                      whAmt > 0
                        ? ` | Withholding (${withholdingTaxPercent}%): -${fmtMoney(whAmt)} -> Net to Artist: ${fmtMoney(netAmt)}`
                        : '';
                    return `${b.band_name} | ${b.deal_type.replace(/_/g, ' ').toUpperCase()} | Guarantee ${fmtMoney(b.guarantee)} / Split ${b.split_pct}% | Gross Payout: ${fmtMoney(b.computed_payout)}${taxNote} | ${b.paid ? `PAID (${b.paid_method || 'Cash'})` : 'OPEN'}`;
                  }),
                  `Total Band Payouts (Gross): ${fmtMoney(totalBandPayouts)}`,
                  ...(totalWithholdingTax > 0
                    ? [
                        `Total Foreign Artist Withholding Tax (${withholdingTaxPercent}%): ${fmtMoney(totalWithholdingTax)} | Net Artist Disbursement: ${fmtMoney(Math.max(0, totalBandPayouts - totalWithholdingTax))}`,
                      ]
                    : []),
                ]
              : ['No band payouts listed.'],
        },
        ...(showVenueBarModule && venueBarPnL.hasAnyData
          ? [
              {
                title: 'Venue Revenue & Bar Metrics (In-House P&L)',
                lines: [
                  `Gross Bar & F&B Ring: ${fmtMoney(venueBarPnL.grossBarSales)} (Attendance: ${venueBarPnL.attendance} | Per-Head Bar Spend: ${fmtMoney(venueBarPnL.perHeadBarSpend)})`,
                  `Bar COGS (${venueBarPnL.barCogsPct}%): -${fmtMoney(venueBarPnL.barCogsAmount)} -> Bar Net: ${fmtMoney(venueBarPnL.barNet)}`,
                  `Ancillary / Misc Income (Coat/ATM/Parking/VIP/Sponsors): +${fmtMoney(venueBarPnL.totalMiscIncome)}`,
                  `House Operating Costs (Staff Payroll ${fmtMoney(venueBarPnL.houseStaffPayroll)} + Utilities/Cleaning ${fmtMoney(venueBarPnL.houseUtilitiesCleaning)}): -${fmtMoney(venueBarPnL.totalHouseOperatingCosts)}`,
                  `TRUE NET NIGHTLY PROFIT (Door Net + Bar Net + Misc - House Labor): ${venueBarPnL.trueNetNightlyProfit >= 0 ? '+' : '-'}${fmtMoney(Math.abs(venueBarPnL.trueNetNightlyProfit))}`,
                ],
              },
            ]
          : []),
        {
          title: 'Final Net & Sign-Off',
          lines: [
            `Net Before Co-Promoter Split: ${preSplitNet >= 0 ? '+' : '-'}${fmtMoney(Math.abs(preSplitNet))}`,
            ...(coPromoterSplitPct > 0
              ? [
                  `Co-Promoter Share (${coPromoterName || 'Co-Promoter'} @ ${coPromoterSplitPct}%): ${fmtMoney(coPromoterShare)}`,
                ]
              : []),
            `FINAL PROMOTER DOOR NET P/L: ${promoterNet >= 0 ? '+' : '-'}${fmtMoney(Math.abs(promoterNet))}`,
            ...(showVenueBarModule && venueBarPnL.hasAnyData
              ? [
                  `TRUE NET NIGHTLY PROFIT (WITH VENUE & BAR): ${venueBarPnL.trueNetNightlyProfit >= 0 ? '+' : '-'}${fmtMoney(Math.abs(venueBarPnL.trueNetNightlyProfit))}`,
                ]
              : []),
            ``,
            `Promoter Signature: _______________________________   Date: _______________`,
            `Artist / Tour Manager Signature: ____________________   Date: _______________`,
          ],
        },
      ],
    });

    await triggerSafeFileDownload({
      content: blob,
      filename: `settlement_${safeName}_${eventDate}.pdf`,
      mimeType: 'application/pdf',
      triggerNotification,
    });
  };

  const handleExportCsv = async () => {
    const safeName = (eventName || 'settlement').toLowerCase().replace(/[^a-z0-9]+/g, '_');
    const headers = ['Section', 'Item / Payee', 'Category / Deal', 'Amount', 'Status / Notes'];
    const rows: unknown[][] = [
      ['Revenue', 'Pre-Sale Tickets', 'Box Office', presaleRevenue.toFixed(2), settlementCurrency],
      ['Revenue', `Walk-Up Door (${walkupCount} @ ${walkupPrice})`, 'Door Sales', walkupRevenue.toFixed(2), walkupSourceLabel],
      ...(barGuarantee > 0 ? [['Revenue', 'Bar Guarantee / Bonus', 'Venue', barGuarantee.toFixed(2), '']] : []),
      ...(merchCutAmount > 0 ? [['Revenue', `Merch Cut (${merchCutPct}% of ${merchGross})`, 'Merch', merchCutAmount.toFixed(2), '']] : []),
      ...(vatGstAmount > 0
        ? [['Tax', `VAT / GST (${vatGstPercent}%)`, 'Box Office Tax', (-Math.abs(vatGstAmount)).toFixed(2), settlementCurrency]]
        : []),
      ...(safePerformanceRightsFee > 0
        ? [['Rights', `Performance Rights Fee (${performanceRightsSociety})`, 'PRO / Society', (-Math.abs(safePerformanceRightsFee)).toFixed(2), settlementCurrency]]
        : []),
      ...expenses.map((e) => ['Expense', e.label, e.category, (-Math.abs(e.amount)).toFixed(2), 'Deduction']),
      ...computedPayouts.map((b) => {
        const whAmt =
          withholdingTaxPercent > 0
            ? Math.round(((b.computed_payout * withholdingTaxPercent) / 100) * 100) / 100
            : 0;
        const netAmt = Math.max(0, b.computed_payout - whAmt);
        const whNote = whAmt > 0 ? ` | Withholding ${withholdingTaxPercent}%: ${whAmt.toFixed(2)} | Net: ${netAmt.toFixed(2)}` : '';
        return [
          'Band Payout',
          b.band_name,
          b.deal_type,
          (-Math.abs(b.computed_payout)).toFixed(2),
          `${b.paid ? `PAID (${b.paid_method || 'Cash'})` : 'UNPAID'}${whNote}`,
        ];
      }),
      ...(coPromoterShare > 0
        ? [['Split', coPromoterName || 'Co-Promoter', `${coPromoterSplitPct}% Net Split`, (-Math.abs(coPromoterShare)).toFixed(2), 'Co-Pro']]
        : []),
      ['Summary', 'Final Promoter Net P/L', 'Net', promoterNet.toFixed(2), settlementCurrency],
      ...(showVenueBarModule && venueBarPnL.hasAnyData
        ? [
            ['Venue & Bar', 'Gross Bar & F&B Sales', `Per-Head ${fmtMoney(venueBarPnL.perHeadBarSpend)}`, venueBarPnL.grossBarSales.toFixed(2), `${venueBarPnL.attendance} attendees`],
            ['Venue & Bar', `Bar COGS (${venueBarPnL.barCogsPct}%)`, 'COGS', (-Math.abs(venueBarPnL.barCogsAmount)).toFixed(2), 'Bar Net ' + venueBarPnL.barNet.toFixed(2)],
            ['Venue & Bar', 'Ancillary / Misc Income', 'Coat/ATM/Parking/VIP/Sponsors', venueBarPnL.totalMiscIncome.toFixed(2), settlementCurrency],
            ['Venue & Bar', 'House Staff Payroll & Utilities', 'House Operating Costs', (-Math.abs(venueBarPnL.totalHouseOperatingCosts)).toFixed(2), settlementCurrency],
            ['Summary', 'True Net Nightly Profit', 'Door + Bar Net + Misc - House', venueBarPnL.trueNetNightlyProfit.toFixed(2), settlementCurrency],
          ]
        : []),
    ];
    const csv = buildCsvString(headers, rows);
    await triggerSafeFileDownload({
      content: csv,
      filename: `settlement_${safeName}_${eventDate}.csv`,
      mimeType: 'text/csv;charset=utf-8',
      plainTextFallback: csv,
      triggerNotification,
    });
  };

  return (
    <div
      className="fixed inset-0 z-[140] bg-black/85 backdrop-blur-md flex items-center justify-center p-3 sm:p-5 font-mono"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-3xl bg-[#090a0f] border border-amber-500/40 rounded-2xl shadow-2xl overflow-hidden flex flex-col max-h-[92vh]"
      >
        <div className="h-1 bg-gradient-to-r from-amber-500 via-yellow-400 to-emerald-400" />

        {/* Header */}
        <div className="px-5 py-4 bg-[#0d1017] border-b border-zinc-800/80 flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="p-2 rounded-xl bg-emerald-500/10 border border-emerald-500/30 text-emerald-400 shrink-0">
              <Receipt className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <span className="text-[9.5px] text-amber-400 uppercase tracking-widest font-black block">
                Night-of-Show Settlement
              </span>
              <h3 className="text-sm sm:text-base font-black text-white tracking-tight truncate">
                {eventName}{' '}
                <span className="text-zinc-400 text-xs font-normal">
                  · {formattedEventDate} · {venueName}
                </span>
              </h3>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close settlement"
            className="p-2 rounded-xl bg-zinc-900 border border-zinc-800 text-zinc-400 hover:text-white cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Scrollable Content */}
        <div className="p-5 overflow-y-auto space-y-5 text-left flex-1">
          {/* Top KPI Summary */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
            <div className="bg-black/70 border border-zinc-800/90 rounded-xl p-3">
              <div className="text-[9px] text-zinc-400 uppercase font-bold">Total Inflow</div>
              <div className="text-base sm:text-lg font-black tabular-nums text-emerald-400 mt-0.5">
                {fmtMoney(totalInflow)}
              </div>
            </div>
            <div className="bg-black/70 border border-zinc-800/90 rounded-xl p-3">
              <div className="text-[9px] text-zinc-400 uppercase font-bold">Show Expenses</div>
              <div className="text-base sm:text-lg font-black tabular-nums text-amber-400 mt-0.5">
                -{fmtMoney(totalExpenses)}
              </div>
            </div>
            <div className="bg-black/70 border border-zinc-800/90 rounded-xl p-3">
              <div className="text-[9px] text-zinc-400 uppercase font-bold">Band Payouts</div>
              <div className="text-base sm:text-lg font-black tabular-nums text-yellow-300 mt-0.5">
                -{fmtMoney(totalBandPayouts)}
              </div>
            </div>
            <div
              className={`bg-black/70 border rounded-xl p-3 ${
                promoterNet >= 0 ? 'border-emerald-500/45' : 'border-rose-500/45'
              }`}
            >
              <div className="text-[9px] text-zinc-400 uppercase font-bold">Promoter Net P/L</div>
              <div
                className={`text-base sm:text-lg font-black tabular-nums mt-0.5 ${
                  promoterNet >= 0 ? 'text-emerald-300' : 'text-rose-400'
                }`}
              >
                {promoterNet >= 0 ? '+' : '-'}
                {fmtMoney(Math.abs(promoterNet))}
              </div>
            </div>
          </div>

          {showVenueBarModule && venueBarPnL.hasAnyData && (
            <div className="bg-amber-500/10 border border-amber-500/35 rounded-xl px-4 py-2.5 flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-[10px] uppercase tracking-widest font-black text-amber-300">
                <Wine className="w-3.5 h-3.5 text-amber-400" />
                <span>True Net Nightly Profit (Door + Bar Net + Misc − House)</span>
              </div>
              <div className="flex items-center gap-3 tabular-nums">
                <span className="text-[10px] text-zinc-400">
                  Bar {fmtMoney(venueBarPnL.grossBarSales)} ({fmtMoney(venueBarPnL.perHeadBarSpend)}/hd)
                </span>
                <span
                  className={`text-sm sm:text-base font-black ${
                    venueBarPnL.trueNetNightlyProfit >= 0 ? 'text-emerald-300' : 'text-rose-400'
                  }`}
                >
                  {venueBarPnL.trueNetNightlyProfit >= 0 ? '+' : '-'}
                  {fmtMoney(Math.abs(venueBarPnL.trueNetNightlyProfit))}
                </span>
              </div>
            </div>
          )}

          {/* 1. Gross Receipts Reconciliation */}
          <div className="bg-[#0d1017] border border-zinc-800/90 rounded-xl p-4 space-y-3">
            <div className="text-[10px] text-amber-300 uppercase tracking-widest font-black flex flex-wrap items-center justify-between gap-2">
              <span className="flex items-center gap-1.5">
                <DollarSign className="w-3.5 h-3.5" /> 1. Box Office Receipts
              </span>
              <div className="flex items-center gap-2.5">
                <select
                  aria-label="Settlement currency"
                  value={settlementCurrency}
                  onChange={(e) => setSettlementCurrency(normalizeCurrencyCode(e.target.value))}
                  className="bg-black border border-zinc-800 focus:border-amber-400 rounded-md px-2 py-0.5 text-[10px] text-amber-300 font-mono font-bold focus:outline-none cursor-pointer"
                >
                  {SUPPORTED_CURRENCIES.map((c) => (
                    <option key={c.code} value={c.code}>
                      {c.code} ({c.symbol})
                    </option>
                  ))}
                </select>
                <span className="text-emerald-400 tabular-nums">Net Door Pool: {fmtMoney(netDoor)}</span>
              </div>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className="text-[9.5px] text-zinc-400 uppercase font-bold block mb-1">
                  Pre-Sale Ticket Revenue ({currencySymbol})
                </label>
                <input
                  type="number"
                  min={0}
                  value={presaleRevenue}
                  onChange={(e) => setPresaleRevenue(Math.max(0, Number(e.target.value) || 0))}
                  className="w-full bg-black border border-zinc-800 focus:border-emerald-400 rounded-lg px-3 py-2 text-xs text-emerald-400 font-bold tabular-nums focus:outline-none"
                />
              </div>
              <div>
                <label className="text-[9.5px] text-zinc-400 uppercase font-bold block mb-1">
                  Walk-Up Door Count
                </label>
                <input
                  type="number"
                  min={0}
                  value={walkupCount}
                  onChange={(e) => setWalkupCount(Math.max(0, parseInt(e.target.value, 10) || 0))}
                  className="w-full bg-black border border-zinc-800 focus:border-amber-400 rounded-lg px-3 py-2 text-xs text-amber-300 font-bold tabular-nums focus:outline-none"
                />
              </div>
              <div>
                <label className="text-[9.5px] text-zinc-400 uppercase font-bold block mb-1">
                  Door Price ({currencySymbol} / Ticket)
                </label>
                <input
                  type="number"
                  min={0}
                  value={walkupPrice}
                  onChange={(e) => setWalkupPrice(Math.max(0, Number(e.target.value) || 0))}
                  className="w-full bg-black border border-zinc-800 focus:border-amber-400 rounded-lg px-3 py-2 text-xs text-amber-300 font-bold tabular-nums focus:outline-none"
                />
              </div>
            </div>
            <div className="text-[10px] text-zinc-400 flex flex-wrap justify-between gap-2 pt-2 border-t border-zinc-800/80 tabular-nums">
              <span>
                Walk-Up Gross: <strong className="text-zinc-200">{fmtMoney(walkupRevenue)}</strong> ({walkupCount} @{' '}
                {fmtMoney(walkupPrice)})
              </span>
              <span className="text-emerald-400/90">Synced via {walkupSourceLabel}</span>
            </div>
          </div>

          {/* 2. Bar Guarantee, Merch Cut & Co-Promoter Split */}
          <div className="bg-[#0d1017] border border-zinc-800/90 rounded-xl p-4 space-y-3">
            <div className="text-[10px] text-violet-300 uppercase tracking-widest font-black flex flex-wrap items-center justify-between gap-2">
              <span className="flex items-center gap-1.5">
                <Percent className="w-3.5 h-3.5" /> 2. Bar Guarantee, Merch Cut &amp; Co-Promoter Split
              </span>
              {additionalRevenue > 0 && (
                <span className="text-emerald-400 tabular-nums">+{fmtMoney(additionalRevenue)} Added</span>
              )}
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className="text-[9.5px] text-zinc-400 uppercase font-bold block mb-1">
                  Bar Guarantee / Bonus ({currencySymbol})
                </label>
                <input
                  type="number"
                  min={0}
                  value={barGuarantee}
                  onChange={(e) => setBarGuarantee(Math.max(0, Number(e.target.value) || 0))}
                  className="w-full bg-black border border-zinc-800 focus:border-amber-400 rounded-lg px-3 py-2 text-xs text-zinc-200 font-bold tabular-nums focus:outline-none"
                />
              </div>
              <div>
                <label className="text-[9.5px] text-zinc-400 uppercase font-bold block mb-1">
                  Reported Merch Gross ({currencySymbol})
                </label>
                <input
                  type="number"
                  min={0}
                  value={merchGross}
                  onChange={(e) => setMerchGross(Math.max(0, Number(e.target.value) || 0))}
                  className="w-full bg-black border border-zinc-800 focus:border-amber-400 rounded-lg px-3 py-2 text-xs text-zinc-200 font-bold tabular-nums focus:outline-none"
                />
              </div>
              <div>
                <label className="text-[9.5px] text-zinc-400 uppercase font-bold block mb-1">
                  Venue / Promoter Merch Cut (%)
                </label>
                <input
                  type="number"
                  min={0}
                  max={100}
                  value={merchCutPct}
                  onChange={(e) =>
                    setMerchCutPct(Math.min(100, Math.max(0, Number(e.target.value) || 0)))
                  }
                  className="w-full bg-black border border-zinc-800 focus:border-amber-400 rounded-lg px-3 py-2 text-xs text-amber-300 font-bold tabular-nums focus:outline-none"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-2 border-t border-zinc-800/80 items-end">
              <div className="sm:col-span-2">
                <label className="text-[9.5px] text-zinc-400 uppercase font-bold block mb-1 flex items-center gap-1">
                  <Users className="w-3 h-3 text-violet-400" /> Co-Promoter Partner Name (Optional)
                </label>
                <input
                  type="text"
                  value={coPromoterName}
                  onChange={(e) => setCoPromoterName(e.target.value)}
                  placeholder="e.g. Black Forge Presents"
                  className="w-full bg-black border border-zinc-800 focus:border-violet-400 rounded-lg px-3 py-2 text-xs text-white placeholder-zinc-600 focus:outline-none"
                />
              </div>
              <div>
                <label className="text-[9.5px] text-zinc-400 uppercase font-bold block mb-1">
                  Co-Pro Net Profit Split (%)
                </label>
                <input
                  type="number"
                  min={0}
                  max={100}
                  value={coPromoterSplitPct}
                  onChange={(e) =>
                    setCoPromoterSplitPct(Math.min(100, Math.max(0, Number(e.target.value) || 0)))
                  }
                  className="w-full bg-black border border-zinc-800 focus:border-violet-400 rounded-lg px-3 py-2 text-xs text-violet-300 font-bold tabular-nums focus:outline-none"
                />
              </div>
            </div>
            {coPromoterShare > 0 && (
              <div className="text-[10.5px] text-violet-300 flex items-center justify-between bg-violet-950/20 border border-violet-500/30 rounded-lg px-3 py-2 tabular-nums">
                <span>
                  {coPromoterName.trim() || 'Co-Promoter'} Share ({coPromoterSplitPct}% of net profit)
                </span>
                <strong>-{fmtMoney(coPromoterShare)}</strong>
              </div>
            )}
          </div>

          {/* 3. Show Expenses */}
          <div className="bg-[#0d1017] border border-zinc-800/90 rounded-xl p-4 space-y-3">
            <div className="text-[10px] text-amber-400 uppercase tracking-widest font-black">
              3. Show Expenses &amp; Production Deductions
            </div>
            <div className="space-y-2">
              {expenses.map((exp) => (
                <div
                  key={exp.id}
                  className="flex flex-wrap sm:flex-nowrap items-center gap-2 bg-black border border-zinc-800/80 rounded-lg p-2"
                >
                  <span className="text-[9px] text-zinc-400 uppercase shrink-0 px-1.5">
                    {exp.category}
                  </span>
                  <input
                    type="text"
                    value={exp.label}
                    onChange={(e) =>
                      setExpenses((prev) =>
                        prev.map((x) => (x.id === exp.id ? { ...x, label: e.target.value } : x))
                      )
                    }
                    className="flex-1 min-w-[120px] bg-transparent text-xs text-zinc-200 focus:outline-none"
                  />
                  <div className="flex items-center gap-1.5">
                    <span className="text-zinc-500 text-xs">{currencySymbol}</span>
                    <input
                      type="number"
                      min={0}
                      value={exp.amount}
                      onChange={(e) =>
                        setExpenses((prev) =>
                          prev.map((x) =>
                            x.id === exp.id ? { ...x, amount: Math.max(0, Number(e.target.value) || 0) } : x
                          )
                        )
                      }
                      className="w-24 bg-[#090a0f] border border-zinc-800 rounded px-2 py-1 text-xs text-amber-300 text-right font-bold tabular-nums"
                    />
                    <button
                      type="button"
                      onClick={() => setExpenses((prev) => prev.filter((x) => x.id !== exp.id))}
                      aria-label="Remove expense"
                      className="p-1 text-zinc-500 hover:text-rose-400 cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
            <div className="flex flex-wrap sm:flex-nowrap gap-2 pt-2 border-t border-zinc-800/80">
              <input
                type="text"
                value={newExpLabel}
                onChange={(e) => setNewExpLabel(e.target.value)}
                placeholder="Add deduction (e.g., Lighting Tech)..."
                className="flex-1 bg-black border border-zinc-800 rounded-lg px-2.5 py-1.5 text-xs text-white focus:outline-none focus:border-amber-400"
              />
              <select
                value={newExpCat}
                onChange={(e) => setNewExpCat(e.target.value as any)}
                className="bg-black border border-zinc-800 rounded-lg px-2 py-1.5 text-[10px] text-zinc-300"
              >
                <option value="Venue Room Fee">Venue Room Fee</option>
                <option value="Sound / Lighting Tech">Sound / Lighting Tech</option>
                <option value="Security">Security</option>
                <option value="Hospitality">Hospitality</option>
                <option value="Other">Other</option>
              </select>
              <input
                type="number"
                min={0}
                value={newExpAmount}
                onChange={(e) => setNewExpAmount(e.target.value)}
                placeholder={`${currencySymbol}0`}
                className="w-24 bg-black border border-zinc-800 rounded-lg px-2 py-1.5 text-xs text-amber-300 tabular-nums"
              />
              <button
                type="button"
                onClick={handleAddExpense}
                className="px-3 py-1.5 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-white text-[10px] font-black uppercase flex items-center gap-1 cursor-pointer whitespace-nowrap"
              >
                <Plus className="w-3 h-3" /> Add
              </button>
            </div>
          </div>

          {/* 3B. Optional International Taxes & Performance Rights (Collapsible) */}
          <div className="bg-[#0d1017] border border-zinc-800/90 rounded-xl overflow-hidden">
            <button
              type="button"
              onClick={() => setShowIntlTaxSection((prev) => !prev)}
              className="w-full px-4 py-3 flex items-center justify-between gap-2 text-left hover:bg-zinc-900/40 transition-colors cursor-pointer"
            >
              <span className="text-[10px] text-amber-300 uppercase tracking-widest font-black flex items-center gap-1.5">
                <Globe className="w-3.5 h-3.5 text-amber-400" />
                International Tax &amp; Performance Rights (Optional)
              </span>
              <span className="flex items-center gap-2 text-[10px] text-zinc-400 tabular-nums">
                {(totalTaxAndRightsDeductions > 0 || totalWithholdingTax > 0) && (
                  <span className="text-amber-300 font-bold">
                    {totalTaxAndRightsDeductions > 0 ? `-${fmtMoney(totalTaxAndRightsDeductions)} ded.` : ''}
                    {totalTaxAndRightsDeductions > 0 && totalWithholdingTax > 0 ? ' · ' : ''}
                    {totalWithholdingTax > 0 ? `${fmtMoney(totalWithholdingTax)} WH` : ''}
                  </span>
                )}
                {showIntlTaxSection ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
              </span>
            </button>
            {showIntlTaxSection && (
              <div className="px-4 pb-4 pt-2 border-t border-zinc-800/80 space-y-3">
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div>
                    <label className="text-[9.5px] text-zinc-400 uppercase font-bold block mb-1">
                      VAT / GST (%)
                    </label>
                    <input
                      type="number"
                      min={0}
                      max={100}
                      step="0.5"
                      value={vatGstPercent || ''}
                      onChange={(e) =>
                        setVatGstPercent(Math.min(100, Math.max(0, Number(e.target.value) || 0)))
                      }
                      placeholder="0"
                      className="w-full bg-black border border-zinc-800 focus:border-amber-400 rounded-lg px-3 py-2 text-xs text-amber-300 font-bold tabular-nums focus:outline-none"
                    />
                    {vatGstAmount > 0 && (
                      <div className="text-[9.5px] text-zinc-400 mt-1 tabular-nums">
                        Box office tax: <span className="text-amber-300">-{fmtMoney(vatGstAmount)}</span>
                      </div>
                    )}
                  </div>
                  <div>
                    <label className="text-[9.5px] text-zinc-400 uppercase font-bold block mb-1">
                      Foreign Artist Withholding (%)
                    </label>
                    <input
                      type="number"
                      min={0}
                      max={100}
                      step="0.5"
                      value={withholdingTaxPercent || ''}
                      onChange={(e) =>
                        setWithholdingTaxPercent(Math.min(100, Math.max(0, Number(e.target.value) || 0)))
                      }
                      placeholder="0"
                      className="w-full bg-black border border-zinc-800 focus:border-amber-400 rounded-lg px-3 py-2 text-xs text-amber-300 font-bold tabular-nums focus:outline-none"
                    />
                    {totalWithholdingTax > 0 && (
                      <div className="text-[9.5px] text-zinc-400 mt-1 tabular-nums">
                        Withheld from artists: <span className="text-amber-300">{fmtMoney(totalWithholdingTax)}</span>
                      </div>
                    )}
                  </div>
                  <div>
                    <label className="text-[9.5px] text-zinc-400 uppercase font-bold block mb-1">
                      Performance Rights Fee ({currencySymbol})
                    </label>
                    <div className="flex gap-1.5">
                      <select
                        aria-label="Performance rights society"
                        value={performanceRightsSociety}
                        onChange={(e) => setPerformanceRightsSociety(e.target.value)}
                        className="w-24 bg-black border border-zinc-800 rounded-lg px-1.5 py-2 text-[10px] text-zinc-300 focus:outline-none"
                      >
                        <option value="GEMA / PRS / SOCAN / APRA">PRO</option>
                        <option value="GEMA">GEMA</option>
                        <option value="PRS">PRS</option>
                        <option value="SOCAN">SOCAN</option>
                        <option value="APRA">APRA</option>
                        <option value="SACEM">SACEM</option>
                        <option value="ASCAP/BMI">ASCAP/BMI</option>
                      </select>
                      <input
                        type="number"
                        min={0}
                        value={performanceRightsFee || ''}
                        onChange={(e) => setPerformanceRightsFee(Math.max(0, Number(e.target.value) || 0))}
                        placeholder="0"
                        className="flex-1 min-w-0 bg-black border border-zinc-800 focus:border-amber-400 rounded-lg px-2.5 py-2 text-xs text-amber-300 font-bold tabular-nums focus:outline-none"
                      />
                    </div>
                  </div>
                </div>
                <p className="text-[9.5px] text-zinc-500 font-sans">
                  VAT/GST &amp; Performance Rights (GEMA/PRS/SOCAN/APRA) deduct before Net Door Pool. Artist Withholding Tax calculates net artist cash/wire disbursement below while keeping gross tax liability in promoter costs.
                </p>
              </div>
            )}
          </div>

          {/* 3C. Optional Collapsible Venue Revenue & Bar Metrics (In-House / Hybrid Home Shows Only) */}
          {showVenueBarModule && (
            <div className="bg-[#0d1017] border border-amber-500/35 rounded-xl overflow-hidden">
              <button
                type="button"
                onClick={() => setShowVenueBarCard((prev) => !prev)}
                className="w-full px-4 py-3 flex items-center justify-between gap-2 text-left hover:bg-zinc-900/40 transition-colors cursor-pointer"
              >
                <span className="text-[10px] text-amber-400 uppercase tracking-widest font-black flex items-center gap-1.5">
                  <Wine className="w-3.5 h-3.5 text-amber-400" />
                  Venue Revenue &amp; Bar Metrics (In-House P&amp;L)
                </span>
                <span className="flex items-center gap-2 text-[10px] text-zinc-400 tabular-nums">
                  {venueBarPnL.hasAnyData && (
                    <span
                      className={`font-black ${
                        venueBarPnL.trueNetNightlyProfit >= 0 ? 'text-emerald-300' : 'text-rose-400'
                      }`}
                    >
                      True Net: {venueBarPnL.trueNetNightlyProfit >= 0 ? '+' : '-'}
                      {fmtMoney(Math.abs(venueBarPnL.trueNetNightlyProfit))}
                    </span>
                  )}
                  {showVenueBarCard ? (
                    <ChevronUp className="w-3.5 h-3.5 text-amber-400" />
                  ) : (
                    <ChevronDown className="w-3.5 h-3.5 text-amber-400" />
                  )}
                </span>
              </button>

              {showVenueBarCard && (
                <div className="px-4 pb-4 pt-3 border-t border-zinc-800/80 space-y-4">
                  {/* A. Bar & F&B Sales */}
                  <div className="space-y-2.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-[9.5px] font-black uppercase tracking-widest text-amber-300">
                        Bar &amp; F&amp;B Sales
                      </span>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() =>
                            updateVenueBarMetric('use_bar_breakdown', !venueBarMetrics.use_bar_breakdown)
                          }
                          className={`px-2 py-0.5 rounded-md border text-[9px] font-bold uppercase tracking-wider cursor-pointer ${
                            venueBarMetrics.use_bar_breakdown
                              ? 'bg-amber-500/20 border-amber-400/60 text-amber-300'
                              : 'bg-black border-zinc-800 text-zinc-400 hover:text-zinc-200'
                          }`}
                        >
                          {venueBarMetrics.use_bar_breakdown
                            ? 'Draft / Liquor / NA On'
                            : '+ Draft / Liquor / NA Split'}
                        </button>
                        <span className="px-2 py-0.5 rounded-md bg-emerald-500/15 border border-emerald-500/35 text-emerald-300 text-[9.5px] font-black tabular-nums">
                          Per-Head: {fmtMoney(venueBarPnL.perHeadBarSpend)}
                        </span>
                      </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div>
                        <label className="text-[9px] text-zinc-400 uppercase font-bold block mb-1">
                          Gross Bar Ring ({currencySymbol})
                        </label>
                        <input
                          type="number"
                          min={0}
                          disabled={Boolean(venueBarMetrics.use_bar_breakdown)}
                          value={venueBarPnL.grossBarSales || ''}
                          onChange={(e) =>
                            updateVenueBarMetric(
                              'bar_gross_sales',
                              Math.max(0, Number(e.target.value) || 0)
                            )
                          }
                          placeholder="0"
                          className="w-full bg-black border border-zinc-800 focus:border-amber-400 rounded-lg px-3 py-2 text-xs text-emerald-300 font-bold tabular-nums focus:outline-none disabled:opacity-65"
                        />
                      </div>
                      <div>
                        <label className="text-[9px] text-zinc-400 uppercase font-bold block mb-1">
                          Total Attendance (Default: {estimatedTotalAttendance})
                        </label>
                        <input
                          type="number"
                          min={0}
                          value={venueBarMetrics.total_attendance || ''}
                          onChange={(e) =>
                            updateVenueBarMetric(
                              'total_attendance',
                              Math.max(0, parseInt(e.target.value, 10) || 0)
                            )
                          }
                          placeholder={String(estimatedTotalAttendance || 0)}
                          className="w-full bg-black border border-zinc-800 focus:border-amber-400 rounded-lg px-3 py-2 text-xs text-amber-300 font-bold tabular-nums focus:outline-none"
                        />
                      </div>
                    </div>

                    {venueBarMetrics.use_bar_breakdown && (
                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 p-2.5 rounded-lg bg-black/70 border border-zinc-800/80">
                        <div>
                          <label className="text-[8.5px] text-zinc-500 uppercase font-bold block mb-1">
                            Draft / Beer ({currencySymbol})
                          </label>
                          <input
                            type="number"
                            min={0}
                            value={venueBarMetrics.bar_draft_sales || ''}
                            onChange={(e) =>
                              updateVenueBarMetric(
                                'bar_draft_sales',
                                Math.max(0, Number(e.target.value) || 0)
                              )
                            }
                            placeholder="0"
                            className="w-full bg-[#090a0f] border border-zinc-800 rounded px-2.5 py-1.5 text-xs text-zinc-200 tabular-nums focus:outline-none focus:border-amber-400"
                          />
                        </div>
                        <div>
                          <label className="text-[8.5px] text-zinc-500 uppercase font-bold block mb-1">
                            Liquor / Cocktails ({currencySymbol})
                          </label>
                          <input
                            type="number"
                            min={0}
                            value={venueBarMetrics.bar_liquor_sales || ''}
                            onChange={(e) =>
                              updateVenueBarMetric(
                                'bar_liquor_sales',
                                Math.max(0, Number(e.target.value) || 0)
                              )
                            }
                            placeholder="0"
                            className="w-full bg-[#090a0f] border border-zinc-800 rounded px-2.5 py-1.5 text-xs text-zinc-200 tabular-nums focus:outline-none focus:border-amber-400"
                          />
                        </div>
                        <div>
                          <label className="text-[8.5px] text-zinc-500 uppercase font-bold block mb-1">
                            NA / Food ({currencySymbol})
                          </label>
                          <input
                            type="number"
                            min={0}
                            value={venueBarMetrics.bar_na_sales || ''}
                            onChange={(e) =>
                              updateVenueBarMetric(
                                'bar_na_sales',
                                Math.max(0, Number(e.target.value) || 0)
                              )
                            }
                            placeholder="0"
                            className="w-full bg-[#090a0f] border border-zinc-800 rounded px-2.5 py-1.5 text-xs text-zinc-200 tabular-nums focus:outline-none focus:border-amber-400"
                          />
                        </div>
                      </div>
                    )}
                  </div>

                  {/* B. Ancillary / Misc Income */}
                  <div className="space-y-2 pt-2.5 border-t border-zinc-800/80">
                    <div className="flex items-center justify-between">
                      <span className="text-[9.5px] font-black uppercase tracking-widest text-amber-300">
                        Ancillary / Misc Income
                      </span>
                      <span className="text-[10px] font-bold text-emerald-400 tabular-nums">
                        +{fmtMoney(venueBarPnL.totalMiscIncome)}
                      </span>
                    </div>
                    <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
                      {(
                        [
                          { key: 'misc_coat_check', label: 'Coat Check' },
                          { key: 'misc_atm_split', label: 'ATM Split' },
                          { key: 'misc_parking', label: 'Parking' },
                          { key: 'misc_vip_tables', label: 'VIP Tables' },
                          { key: 'misc_rentals_sponsors', label: 'Rentals/Sponsors' },
                        ] as const
                      ).map((field) => (
                        <div key={field.key}>
                          <label className="text-[8.5px] text-zinc-500 uppercase font-bold block mb-1 truncate">
                            {field.label} ({currencySymbol})
                          </label>
                          <input
                            type="number"
                            min={0}
                            value={venueBarMetrics[field.key] || ''}
                            onChange={(e) =>
                              updateVenueBarMetric(
                                field.key,
                                Math.max(0, Number(e.target.value) || 0)
                              )
                            }
                            placeholder="0"
                            className="w-full bg-black border border-zinc-800 focus:border-amber-400 rounded-lg px-2 py-1.5 text-xs text-zinc-200 tabular-nums focus:outline-none"
                          />
                        </div>
                      ))}
                    </div>
                  </div>

                  {/* C. House Operating Costs */}
                  <div className="space-y-2 pt-2.5 border-t border-zinc-800/80">
                    <div className="flex items-center justify-between">
                      <span className="text-[9.5px] font-black uppercase tracking-widest text-rose-300">
                        House Operating Costs
                      </span>
                      <span className="text-[10px] font-bold text-rose-400 tabular-nums">
                        -{fmtMoney(venueBarPnL.barCogsAmount + venueBarPnL.totalHouseOperatingCosts)} total
                      </span>
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                      <div>
                        <label className="text-[9px] text-zinc-400 uppercase font-bold block mb-1">
                          Bar / Door Staff Payroll ({currencySymbol})
                        </label>
                        <input
                          type="number"
                          min={0}
                          value={venueBarMetrics.house_staff_payroll || ''}
                          onChange={(e) =>
                            updateVenueBarMetric(
                              'house_staff_payroll',
                              Math.max(0, Number(e.target.value) || 0)
                            )
                          }
                          placeholder="0"
                          className="w-full bg-black border border-zinc-800 focus:border-rose-400 rounded-lg px-2.5 py-2 text-xs text-rose-300 font-bold tabular-nums focus:outline-none"
                        />
                      </div>
                      <div>
                        <label className="text-[9px] text-zinc-400 uppercase font-bold block mb-1">
                          Bar COGS (%) {venueBarPnL.barCogsAmount > 0 ? `· -${fmtMoney(venueBarPnL.barCogsAmount)}` : ''}
                        </label>
                        <input
                          type="number"
                          min={0}
                          max={100}
                          step="0.5"
                          value={venueBarMetrics.bar_cogs_pct ?? ''}
                          onChange={(e) =>
                            updateVenueBarMetric(
                              'bar_cogs_pct',
                              Math.min(100, Math.max(0, Number(e.target.value) || 0))
                            )
                          }
                          placeholder="22"
                          className="w-full bg-black border border-zinc-800 focus:border-rose-400 rounded-lg px-2.5 py-2 text-xs text-amber-300 font-bold tabular-nums focus:outline-none"
                        />
                      </div>
                      <div>
                        <label className="text-[9px] text-zinc-400 uppercase font-bold block mb-1">
                          Utilities &amp; Cleaning ({currencySymbol})
                        </label>
                        <input
                          type="number"
                          min={0}
                          value={venueBarMetrics.house_utilities_cleaning || ''}
                          onChange={(e) =>
                            updateVenueBarMetric(
                              'house_utilities_cleaning',
                              Math.max(0, Number(e.target.value) || 0)
                            )
                          }
                          placeholder="0"
                          className="w-full bg-black border border-zinc-800 focus:border-rose-400 rounded-lg px-2.5 py-2 text-xs text-rose-300 font-bold tabular-nums focus:outline-none"
                        />
                      </div>
                    </div>
                  </div>

                  {/* D. True Net Nightly Profit Rollup */}
                  <div className="p-3 rounded-xl bg-black border border-amber-500/30 space-y-2">
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-[10px] tabular-nums">
                      <div>
                        <div className="text-[8.5px] text-zinc-500 uppercase">Door Net</div>
                        <div className={promoterNet >= 0 ? 'text-emerald-300 font-bold' : 'text-rose-400 font-bold'}>
                          {promoterNet >= 0 ? '+' : '-'}{fmtMoney(Math.abs(promoterNet))}
                        </div>
                      </div>
                      <div>
                        <div className="text-[8.5px] text-zinc-500 uppercase">Bar Net (After COGS)</div>
                        <div className="text-emerald-300 font-bold">+{fmtMoney(venueBarPnL.barNet)}</div>
                      </div>
                      <div>
                        <div className="text-[8.5px] text-zinc-500 uppercase">Misc Income</div>
                        <div className="text-amber-300 font-bold">+{fmtMoney(venueBarPnL.totalMiscIncome)}</div>
                      </div>
                      <div>
                        <div className="text-[8.5px] text-zinc-500 uppercase">House Labor &amp; Ops</div>
                        <div className="text-rose-400 font-bold">-{fmtMoney(venueBarPnL.totalHouseOperatingCosts)}</div>
                      </div>
                    </div>
                    <div className="pt-2 border-t border-zinc-800/80 flex items-center justify-between">
                      <span className="text-[10px] font-black uppercase tracking-widest text-amber-400">
                        True Net Nightly Profit
                      </span>
                      <span
                        className={`text-base font-black tabular-nums ${
                          venueBarPnL.trueNetNightlyProfit >= 0 ? 'text-emerald-300' : 'text-rose-400'
                        }`}
                      >
                        {venueBarPnL.trueNetNightlyProfit >= 0 ? '+' : '-'}
                        {fmtMoney(Math.abs(venueBarPnL.trueNetNightlyProfit))}
                      </span>
                    </div>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* 4. Band Payout Reconciliation */}
          <div className="bg-[#0d1017] border border-zinc-800/90 rounded-xl p-4 space-y-3">
            <div className="text-[10px] text-emerald-400 uppercase tracking-widest font-black">
              4. Band Payouts &amp; Receipt Disbursement
            </div>
            {computedPayouts.length === 0 ? (
              <div className="text-center py-6 text-xs text-zinc-500 border border-dashed border-zinc-800 rounded-xl flex flex-col items-center gap-2">
                <AlertTriangle className="w-4 h-4 text-amber-500" />
                <span>No confirmed bands found on this bill yet. Add acts in Workspace Step 2 or Offers.</span>
              </div>
            ) : (
              <div className="space-y-3">
                {computedPayouts.map((band) => {
                  const chosenMethod = selectedPayMethod[band.id] || band.paid_method || 'Cash';
                  return (
                    <div
                      key={band.id}
                      className={`p-3.5 rounded-xl border transition-all space-y-2.5 ${
                        band.paid
                          ? 'bg-emerald-950/20 border-emerald-500/40'
                          : 'bg-black border-zinc-800'
                      }`}
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div>
                          <div className="text-xs font-black text-white uppercase flex items-center gap-2">
                            <span>{band.band_name}</span>
                            {band.paid && (
                              <span className="text-[9.5px] text-emerald-400 flex items-center gap-1 font-bold">
                                <CheckCircle2 className="w-3 h-3" /> Paid ({band.paid_method})
                              </span>
                            )}
                          </div>
                          {band.paid && band.paid_at && (
                            <div className="text-[9.5px] text-zinc-500 mt-0.5">
                              Receipt stamped:{' '}
                              {formatDateWithPreference(band.paid_at, localePrefs.dateFormat, 'numeric')} ·{' '}
                              {formatTimeWithPreference(
                                band.paid_at,
                                localePrefs.timeFormat,
                                orig?.timezone || localePrefs.timezone
                              )}
                            </div>
                          )}
                        </div>
                        <div className="text-right">
                          <div className="text-[8.5px] text-zinc-500 uppercase">
                            {withholdingTaxPercent > 0 ? 'Net Artist Payout' : 'Computed Payout'}
                          </div>
                          <div className="text-base font-black text-amber-300 tabular-nums">
                            {withholdingTaxPercent > 0
                              ? fmtMoney(
                                  Math.max(
                                    0,
                                    band.computed_payout -
                                      Math.round(((band.computed_payout * withholdingTaxPercent) / 100) * 100) / 100
                                  )
                                )
                              : fmtMoney(band.computed_payout)}
                          </div>
                          {withholdingTaxPercent > 0 && (
                            <div className="text-[9px] text-zinc-400 tabular-nums">
                              Gross {fmtMoney(band.computed_payout)} · -{withholdingTaxPercent}% WH
                            </div>
                          )}
                        </div>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 pt-2 border-t border-zinc-800/80">
                        <div>
                          <label className="text-[8.5px] text-zinc-500 uppercase block mb-0.5">Deal Terms</label>
                          <select
                            value={band.deal_type}
                            onChange={(e) =>
                              setBandRows((prev) =>
                                prev.map((r) =>
                                  r.id === band.id ? { ...r, deal_type: e.target.value as DealTermsType } : r
                                )
                              )
                            }
                            className="w-full bg-[#090a0f] border border-zinc-800 rounded px-2 py-1 text-[10px] text-zinc-200"
                          >
                            <option value="flat_guarantee">Flat Guarantee</option>
                            <option value="door_split">Door Split %</option>
                            <option value="guarantee_vs_split">Guarantee vs. % Net Door</option>
                          </select>
                        </div>
                        <div>
                          <label className="text-[8.5px] text-zinc-500 uppercase block mb-0.5">
                            Guarantee ({currencySymbol})
                          </label>
                          <input
                            type="number"
                            min={0}
                            disabled={band.deal_type === 'door_split'}
                            value={band.guarantee}
                            onChange={(e) =>
                              setBandRows((prev) =>
                                prev.map((r) =>
                                  r.id === band.id
                                    ? { ...r, guarantee: Math.max(0, Number(e.target.value) || 0) }
                                    : r
                                )
                              )
                            }
                            className="w-full bg-[#090a0f] border border-zinc-800 rounded px-2 py-1 text-[10px] text-amber-300 tabular-nums disabled:opacity-40"
                          />
                        </div>
                        <div>
                          <label className="text-[8.5px] text-zinc-500 uppercase block mb-0.5">
                            Net Door Split (%)
                          </label>
                          <input
                            type="number"
                            min={0}
                            max={100}
                            disabled={band.deal_type === 'flat_guarantee'}
                            value={band.split_pct}
                            onChange={(e) =>
                              setBandRows((prev) =>
                                prev.map((r) =>
                                  r.id === band.id
                                    ? { ...r, split_pct: Math.min(100, Math.max(0, Number(e.target.value) || 0)) }
                                    : r
                                )
                              )
                            }
                            className="w-full bg-[#090a0f] border border-zinc-800 rounded px-2 py-1 text-[10px] text-emerald-300 tabular-nums disabled:opacity-40"
                          />
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-zinc-800/80">
                        <div className="flex flex-wrap items-center gap-1.5">
                          {(
                            ['Cash', 'Bank Transfer / SEPA', 'PayPal', 'Interac', 'Venmo', 'Stripe'] as SettlementPayMethod[]
                          ).map((m) => (
                            <button
                              key={m}
                              type="button"
                              onClick={() => setSelectedPayMethod((prev) => ({ ...prev, [band.id]: m }))}
                              className={`px-2 py-1 rounded text-[9px] font-black uppercase border cursor-pointer transition-all whitespace-nowrap ${
                                chosenMethod === m
                                  ? 'bg-amber-500/20 border-amber-400 text-amber-300'
                                  : 'bg-[#090a0f] border-zinc-800 text-zinc-500 hover:text-zinc-300'
                              }`}
                            >
                              {m}
                            </button>
                          ))}
                        </div>
                        <button
                          type="button"
                          disabled={savingId === band.id}
                          onClick={() => handleToggleMarkPaid(band.id)}
                          className={`px-3 py-1.5 rounded-lg text-[10px] font-black uppercase tracking-wider cursor-pointer transition-all whitespace-nowrap ${
                            band.paid
                              ? 'bg-zinc-900 border border-zinc-700 text-zinc-300 hover:border-rose-500/40 hover:text-rose-300'
                              : 'bg-emerald-500 hover:bg-emerald-400 text-black'
                          }`}
                        >
                          {savingId === band.id
                            ? 'Recording...'
                            : band.paid
                              ? 'Undo Paid'
                              : `Mark Paid (${chosenMethod})`}
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>

        {/* Footer */}
        <div className="px-5 py-3.5 bg-[#0d1017] border-t border-zinc-800/80 flex flex-wrap items-center justify-between gap-2.5 shrink-0">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleExportPdf}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-zinc-900 hover:bg-zinc-800 border border-zinc-700 text-zinc-200 text-[10px] font-black uppercase tracking-wider cursor-pointer whitespace-nowrap"
            >
              <Printer className="w-3.5 h-3.5 text-amber-400" />
              PDF Sheet
            </button>
            <button
              type="button"
              onClick={handleExportCsv}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-zinc-900 hover:bg-zinc-800 border border-zinc-700 text-zinc-200 text-[10px] font-black uppercase tracking-wider cursor-pointer whitespace-nowrap"
            >
              <Download className="w-3.5 h-3.5 text-emerald-400" />
              CSV
            </button>
            <span className="text-[10px] text-zinc-500 hidden sm:inline tabular-nums">
              {computedPayouts.filter((p) => p.paid).length}/{computedPayouts.length} bands settled
            </span>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="px-3.5 py-2 rounded-xl bg-zinc-900 border border-zinc-800 text-zinc-400 hover:text-white text-[10px] font-black uppercase cursor-pointer whitespace-nowrap"
            >
              Close
            </button>
            <button
              type="button"
              disabled={savingId === 'snapshot'}
              onClick={handleSaveSnapshot}
              className="px-4 py-2 rounded-xl bg-amber-400 hover:bg-amber-300 text-black text-[10px] font-black uppercase tracking-widest cursor-pointer transition-all whitespace-nowrap"
            >
              {savingId === 'snapshot' ? 'Saving...' : 'Save Settlement'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
