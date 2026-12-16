import { BandExpense, Show, ShowSettlementRecord } from '../types';
import { getSupabase } from './clientService';
import { enqueueOfflineAction, isNetworkOrConnectivityError } from './offlineSyncService';
import { executeWithSchemaResilience, generateUUID } from './schemaResilienceService';
import {
  getExpensesStorageKey,
  safeFiniteNumber,
  sanitizeSupabaseUpdatePayload,
} from '../utils/financeHelpers';
import {
  DEFAULT_QUERY_TTL_MS,
  cachedSupabaseQuery,
  invalidateSupabaseQueryCache,
} from '../lib/supabaseQueryCache';

const missingExpenseTables = new Set<string>();

function isTableMissingError(error: any): boolean {
  if (!error) return false;
  const code = String(error.code || '').toUpperCase();
  const msg = String(error.message || '').toLowerCase();
  return (
    code === 'PGRST205' ||
    code === '42P01' ||
    msg.includes('could not find the table') ||
    (msg.includes('relation') && msg.includes('does not exist'))
  );
}

export function sanitizeBandExpenseForDb(expense: BandExpense): Record<string, any> {
  const safeAmount = Math.max(0, safeFiniteNumber(expense.amount, 0));
  return sanitizeSupabaseUpdatePayload({
    id: expense.id,
    band_id: expense.band_id,
    description: String(expense.description || '').trim() || expense.category || 'Expense',
    category: expense.category || 'Gas/Travel',
    amount: safeAmount,
    currency: expense.currency || 'USD',
    date: expense.date || new Date().toISOString().split('T')[0],
    show_id: expense.show_id || undefined,
    created_at: expense.created_at || new Date().toISOString(),
  });
}

export function readCachedBandExpenses(bandId?: string | null): BandExpense[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = localStorage.getItem(getExpensesStorageKey(bandId));
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((e: any) => !bandId || !e?.band_id || e.band_id === bandId);
  } catch {
    return [];
  }
}

export function writeCachedBandExpenses(
  bandId: string | null | undefined,
  expenses: BandExpense[]
): void {
  if (typeof window === 'undefined') return;
  try {
    const scoped = (expenses || []).filter((e) => !bandId || !e?.band_id || e.band_id === bandId);
    localStorage.setItem(getExpensesStorageKey(bandId), JSON.stringify(scoped));
  } catch {
    // ignore storage quota errors
  }
}

export async function fetchBandExpenses(bandId: string): Promise<BandExpense[]> {
  const cached = readCachedBandExpenses(bandId);
  if (!bandId || missingExpenseTables.has('band_expenses')) {
    return cached;
  }

  const supabase = getSupabase();
  if (!supabase || (typeof navigator !== 'undefined' && !navigator.onLine)) {
    return cached;
  }

  let querySucceeded = false;
  return cachedSupabaseQuery(
    `band_expenses:${bandId}`,
    async () => {
      try {
        const { data, error } = await supabase
          .from('band_expenses')
          .select('id, band_id, description, category, amount, currency, date, show_id, created_at')
          .eq('band_id', bandId)
          .order('created_at', { ascending: false })
          .limit(200);

        if (error) {
          if (isTableMissingError(error)) {
            missingExpenseTables.add('band_expenses');
          }
          return cached;
        }

        querySucceeded = true;
        const byId = new Map<string, BandExpense>();
        (data || []).forEach((row: any) => {
          if (row?.id) {
            byId.set(String(row.id), {
              id: String(row.id),
              band_id: row.band_id || bandId,
              description: String(row.description || row.category || 'Expense'),
              category: row.category || 'Gas/Travel',
              amount: Number(row.amount) || 0,
              currency: row.currency || 'USD',
              date: row.date || new Date().toISOString().split('T')[0],
              ...(row.show_id ? { show_id: row.show_id } : {}),
              created_at: row.created_at,
              is_synced: true,
            });
          }
        });

        // Preserve any unsynced local-only entries so offline additions are not lost before sync completes
        cached.forEach((localItem) => {
          if (localItem?.id && !byId.has(localItem.id) && localItem.is_synced === false) {
            byId.set(localItem.id, localItem);
          }
        });

        const merged = Array.from(byId.values()).sort((a, b) =>
          String(b.date || b.created_at || '').localeCompare(String(a.date || a.created_at || ''))
        );
        writeCachedBandExpenses(bandId, merged);
        return merged;
      } catch {
        return cached;
      }
    },
    DEFAULT_QUERY_TTL_MS,
    () => querySucceeded
  );
}

export async function upsertBandExpense(
  expense: BandExpense,
  isOnline: boolean = true
): Promise<BandExpense> {
  const cleanExpense: BandExpense = {
    ...expense,
    id: expense.id || generateUUID(),
    category: expense.category || 'Gas/Travel',
    currency: expense.currency || 'USD',
    date: expense.date || new Date().toISOString().split('T')[0],
    created_at: expense.created_at || new Date().toISOString(),
  };

  const bandId = cleanExpense.band_id;
  if (bandId) {
    invalidateSupabaseQueryCache(`band_expenses:${bandId}`);
    const existing = readCachedBandExpenses(bandId).filter((e) => e.id !== cleanExpense.id);
    writeCachedBandExpenses(bandId, [{ ...cleanExpense, is_synced: false }, ...existing]);
  }

  if (!bandId || missingExpenseTables.has('band_expenses')) {
    return cleanExpense;
  }

  const dbPayload = sanitizeBandExpenseForDb(cleanExpense);
  const supabase = getSupabase();

  if (!supabase || !isOnline || (typeof navigator !== 'undefined' && !navigator.onLine)) {
    enqueueOfflineAction({
      id: generateUUID(),
      table: 'band_expenses',
      action: 'upsert',
      payload: dbPayload,
      eqFilters: [{ column: 'id', value: cleanExpense.id }],
      timestamp: new Date().toISOString(),
    });
    return { ...cleanExpense, is_synced: false };
  }

  try {
    const { data, error } = await executeWithSchemaResilience(
      async (payload) => await supabase.from('band_expenses').upsert([payload]).select().maybeSingle(),
      dbPayload
    );

    if (error) {
      if (isTableMissingError(error)) {
        missingExpenseTables.add('band_expenses');
        return cleanExpense;
      }
      if (isNetworkOrConnectivityError(error)) {
        enqueueOfflineAction({
          id: generateUUID(),
          table: 'band_expenses',
          action: 'upsert',
          payload: dbPayload,
          eqFilters: [{ column: 'id', value: cleanExpense.id }],
          timestamp: new Date().toISOString(),
        });
      }
      return { ...cleanExpense, is_synced: false };
    }

    const syncedRecord: BandExpense = {
      ...cleanExpense,
      ...(data || {}),
      is_synced: true,
    };
    const existing = readCachedBandExpenses(bandId).filter((e) => e.id !== syncedRecord.id);
    writeCachedBandExpenses(bandId, [syncedRecord, ...existing]);
    return syncedRecord;
  } catch {
    enqueueOfflineAction({
      id: generateUUID(),
      table: 'band_expenses',
      action: 'upsert',
      payload: dbPayload,
      eqFilters: [{ column: 'id', value: cleanExpense.id }],
      timestamp: new Date().toISOString(),
    });
    return { ...cleanExpense, is_synced: false };
  }
}

export async function deleteBandExpense(
  expenseId: string,
  bandId?: string | null,
  isOnline: boolean = true
): Promise<void> {
  if (bandId) {
    invalidateSupabaseQueryCache(`band_expenses:${bandId}`);
    const remaining = readCachedBandExpenses(bandId).filter((e) => e.id !== expenseId);
    writeCachedBandExpenses(bandId, remaining);
  }

  if (!bandId || missingExpenseTables.has('band_expenses')) return;
  const supabase = getSupabase();
  if (!supabase || !isOnline || (typeof navigator !== 'undefined' && !navigator.onLine)) {
    enqueueOfflineAction({
      id: generateUUID(),
      table: 'band_expenses',
      action: 'delete',
      payload: null,
      eqFilters: [
        { column: 'id', value: expenseId },
        { column: 'band_id', value: bandId },
      ],
      timestamp: new Date().toISOString(),
    });
    return;
  }

  try {
    const { error } = await supabase
      .from('band_expenses')
      .delete()
      .eq('id', expenseId)
      .eq('band_id', bandId);

    if (error && isTableMissingError(error)) {
      missingExpenseTables.add('band_expenses');
    } else if (error && isNetworkOrConnectivityError(error)) {
      enqueueOfflineAction({
        id: generateUUID(),
        table: 'band_expenses',
        action: 'delete',
        payload: null,
        eqFilters: [
          { column: 'id', value: expenseId },
          { column: 'band_id', value: bandId },
        ],
        timestamp: new Date().toISOString(),
      });
    }
  } catch {
    // local state already updated
  }
}

export async function fetchBandSettlements(
  bandId: string | null | undefined,
  shows: Show[] = []
): Promise<ShowSettlementRecord[]> {
  const cleanBandId = String(bandId || '').trim();
  const scopedShows = (shows || []).filter((s) => {
    if (!s?.id) return false;
    if (!cleanBandId) return !s.band_id;
    return !s.band_id || s.band_id === cleanBandId;
  });
  const showById = new Map<string, Show>();
  scopedShows.forEach((s) => {
    if (s?.id) showById.set(s.id, s);
  });

  const byShowId = new Map<string, ShowSettlementRecord>();

  // 1. Hydrate local final settlements cached on device (strictly scoped to band's shows)
  if (typeof window !== 'undefined') {
    scopedShows.forEach((s) => {
      try {
        const raw = localStorage.getItem(`nexus_core_settlement_final_${s.id}`);
        if (raw) {
          const parsed = JSON.parse(raw);
          if (cleanBandId && parsed?.band_id && parsed.band_id !== cleanBandId) {
            return;
          }
          byShowId.set(s.id, {
            ...parsed,
            show_id: s.id,
            band_id: s.band_id || cleanBandId || undefined,
            gross_merch_sales: safeFiniteNumber(parsed.gross_merch_sales, 0),
            show_guarantee: safeFiniteNumber(parsed.show_guarantee, 0),
            variance_penalty_total: safeFiniteNumber(parsed.variance_penalty_total, 0),
            net_venue_cut: safeFiniteNumber(parsed.net_venue_cut, 0),
            band_net_payout: safeFiniteNumber(parsed.band_net_payout, 0),
            show_name: s.festival_name || s.name,
            city: s.city,
            date: s.date,
            currency: parsed.currency || s.settlement_currency || s.currency,
          });
        }
      } catch {
        // ignore parse error
      }
    });
  }

  // 2. Fetch remote settlements scoped to band shows
  const showIds = scopedShows.map((s) => s.id).filter(Boolean);
  const supabase = getSupabase();
  if (supabase && showIds.length > 0 && (typeof navigator === 'undefined' || navigator.onLine)) {
    try {
      const { data, error } = await supabase
        .from('show_settlements_v1')
        .select('show_id, created_at, gross_merch_sales, venue_cut_apparel_pct, venue_cut_media_pct, show_guarantee, variance_penalty_total, net_venue_cut, band_net_payout, status')
        .in('show_id', showIds.slice(0, 60))
        .order('created_at', { ascending: false });

      if (!error && Array.isArray(data)) {
        data.forEach((row: any) => {
          const linkedShow = showById.get(row.show_id);
          if (!linkedShow) return;
          byShowId.set(row.show_id, {
            ...row,
            band_id: linkedShow.band_id || cleanBandId || undefined,
            gross_merch_sales: safeFiniteNumber(row.gross_merch_sales, 0),
            show_guarantee: safeFiniteNumber(row.show_guarantee, 0),
            variance_penalty_total: safeFiniteNumber(row.variance_penalty_total, 0),
            net_venue_cut: safeFiniteNumber(row.net_venue_cut, 0),
            band_net_payout: safeFiniteNumber(row.band_net_payout, 0),
            show_name: linkedShow.festival_name || linkedShow.name || 'Live Show',
            city: linkedShow.city,
            date: linkedShow.date,
            currency: linkedShow.settlement_currency || linkedShow.currency,
          });
        });
      }
    } catch {
      // fall back to local cache
    }
  }

  // 3. Include closed/settled show records that have no standalone settlement row yet
  scopedShows.forEach((s) => {
    if (!byShowId.has(s.id) && (s.status === 'Closed' || s.is_settled)) {
      byShowId.set(s.id, {
        show_id: s.id,
        band_id: s.band_id || cleanBandId || undefined,
        created_at: s.settled_at || s.date || s.created_at,
        gross_merch_sales: 0,
        show_guarantee: safeFiniteNumber(s.guarantee_amount, 0),
        net_venue_cut: 0,
        band_net_payout: safeFiniteNumber(s.revenue ?? s.guarantee_amount, 0),
        currency: s.settlement_currency || s.currency,
        status: s.status || 'Closed',
        show_name: s.festival_name || s.name,
        city: s.city,
        date: s.date,
      });
    }
  });

  return Array.from(byShowId.values()).sort((a, b) =>
    String(b.date || b.created_at || '').localeCompare(String(a.date || a.created_at || ''))
  );
}
