import React from 'react';
import { CheckCircle2 } from 'lucide-react';
import { PROMOTER_CARD_COLUMNS, cachedSupabaseQuery } from '../../../lib/supabaseQueryCache';
import { isEgressCircuitBreakerActive } from '../../../lib/egressCircuitBreaker';

export interface ResolvedBuyerRecord {
  id?: string;
  full_name: string;
  email: string;
  avatar_url?: string | null;
  promoter_id?: string | null;
  entity_name?: string | null;
  creative_metadata?: any;
  promoter_metadata?: any;
  source: 'profile' | 'promoter';
}

export interface ResolvedVenueBuyersMap {
  byEmail: Record<string, ResolvedBuyerRecord>;
  byName: Record<string, ResolvedBuyerRecord>;
  byPromoterId: Record<string, ResolvedBuyerRecord>;
}

const BUYER_PROFILE_COLUMNS =
  'id, full_name, email, avatar_url, promoter_id, creative_metadata, promoter_metadata';

const GENERIC_BUYER_NAMES = new Set([
  'booking dept.',
  'booking dept',
  'local booking coordinator',
  'booking coordinator',
  'studio manager',
  'studio coordinator',
  'production / booking dept.',
  'talent coordinator',
]);

function normalizeKey(val: any): string {
  return typeof val === 'string' ? val.trim().toLowerCase() : '';
}

function escapePostgrestLiteral(val: string): string {
  return val.replace(/["\\]/g, '').trim();
}

export function lookupResolvedBuyerForVenue(
  resolvedMap: ResolvedVenueBuyersMap | undefined,
  venue: any
): ResolvedBuyerRecord | null {
  if (!resolvedMap || !venue) return null;

  const promoterId = normalizeKey(venue.promoter_id);
  if (promoterId && resolvedMap.byPromoterId[promoterId]) {
    return resolvedMap.byPromoterId[promoterId];
  }

  const emailKeys = [
    normalizeKey(venue.booking_email),
    normalizeKey(venue.email),
    normalizeKey(venue.contactEmail),
  ].filter(Boolean);
  for (const ek of emailKeys) {
    if (resolvedMap.byEmail[ek]) {
      return resolvedMap.byEmail[ek];
    }
  }

  const nameKeys = [
    normalizeKey(venue.talent_buyer),
    normalizeKey(venue.buyers),
    normalizeKey(venue.contactName),
  ].filter((n) => n && !GENERIC_BUYER_NAMES.has(n));
  for (const nk of nameKeys) {
    if (resolvedMap.byName[nk]) {
      return resolvedMap.byName[nk];
    }
  }

  return null;
}

export async function batchResolveVenueBuyers(
  client: any,
  venues: any[]
): Promise<ResolvedVenueBuyersMap> {
  const emptyResult: ResolvedVenueBuyersMap = {
    byEmail: {},
    byName: {},
    byPromoterId: {},
  };
  if (!client || !Array.isArray(venues) || venues.length === 0 || isEgressCircuitBreakerActive()) {
    return emptyResult;
  }

  const emailSet = new Set<string>();
  const nameSet = new Set<string>();
  const promoterIdSet = new Set<string>();

  for (const v of venues) {
    if (!v) continue;
    const rawEmails = [v.booking_email, v.email, v.contactEmail];
    for (const em of rawEmails) {
      const clean = normalizeKey(em);
      if (clean && clean.includes('@')) {
        emailSet.add(clean);
      }
    }
    const rawNames = [v.talent_buyer, v.buyers, v.contactName];
    for (const nm of rawNames) {
      const clean = typeof nm === 'string' ? nm.trim() : '';
      const lower = clean.toLowerCase();
      if (clean.length >= 2 && !GENERIC_BUYER_NAMES.has(lower)) {
        nameSet.add(clean);
      }
    }
    const pid = typeof v.promoter_id === 'string' ? v.promoter_id.trim() : '';
    if (pid && pid !== 'null' && pid !== 'undefined') {
      promoterIdSet.add(pid);
    }
  }

  const emails = Array.from(emailSet).slice(0, 40);
  const names = Array.from(nameSet).slice(0, 40);
  const promoterIds = Array.from(promoterIdSet).slice(0, 40);

  if (emails.length === 0 && names.length === 0 && promoterIds.length === 0) {
    return emptyResult;
  }

  const cacheSignature = `venues:buyers:${emails.sort().join(',')}|${names.sort().join(',')}|${promoterIds.sort().join(',')}`;

  return cachedSupabaseQuery<ResolvedVenueBuyersMap>(
    cacheSignature,
    async () => {
      const map: ResolvedVenueBuyersMap = {
        byEmail: {},
        byName: {},
        byPromoterId: {},
      };

      const profileClauses: string[] = [];
      if (emails.length > 0) {
        const list = emails.map((e) => `"${escapePostgrestLiteral(e)}"`).join(',');
        profileClauses.push(`email.in.(${list})`);
      }
      if (names.length > 0) {
        const list = names.map((n) => `"${escapePostgrestLiteral(n)}"`).join(',');
        profileClauses.push(`full_name.in.(${list})`);
      }

      const promoterClauses: string[] = [];
      if (promoterIds.length > 0) {
        const list = promoterIds.map((id) => `"${escapePostgrestLiteral(id)}"`).join(',');
        promoterClauses.push(`id.in.(${list})`);
      }
      if (emails.length > 0) {
        const list = emails.map((e) => `"${escapePostgrestLiteral(e)}"`).join(',');
        promoterClauses.push(`email.in.(${list})`);
      }
      if (names.length > 0) {
        const list = names.map((n) => `"${escapePostgrestLiteral(n)}"`).join(',');
        promoterClauses.push(`name.in.(${list})`);
      }

      const [profilesRes, promotersRes] = await Promise.all([
        profileClauses.length > 0
          ? client
              .from('profiles')
              .select(BUYER_PROFILE_COLUMNS)
              .or(profileClauses.join(','))
              .limit(60)
          : Promise.resolve({ data: [], error: null }),
        promoterClauses.length > 0
          ? client
              .from('promoters')
              .select(PROMOTER_CARD_COLUMNS)
              .or(promoterClauses.join(','))
              .limit(60)
          : Promise.resolve({ data: [], error: null }),
      ]);

      // Index promoters first, then overlay profiles (which carry dispute flags + avatar)
      if (!promotersRes?.error && Array.isArray(promotersRes?.data)) {
        for (const pr of promotersRes.data) {
          const rec: ResolvedBuyerRecord = {
            id: pr.user_id || pr.id,
            promoter_id: pr.id,
            full_name: pr.name || pr.entity_name || 'Verified Promoter',
            entity_name: pr.entity_name || pr.name || null,
            email: pr.email || '',
            avatar_url: pr.promoter_logo || null,
            source: 'promoter',
          };
          if (pr.id) map.byPromoterId[normalizeKey(pr.id)] = rec;
          if (pr.email) map.byEmail[normalizeKey(pr.email)] = rec;
          if (pr.name) map.byName[normalizeKey(pr.name)] = rec;
          if (pr.entity_name) map.byName[normalizeKey(pr.entity_name)] = rec;
        }
      }

      if (!profilesRes?.error && Array.isArray(profilesRes?.data)) {
        for (const pf of profilesRes.data) {
          const existingEmail = pf.email ? map.byEmail[normalizeKey(pf.email)] : undefined;
          const existingPid = pf.promoter_id ? map.byPromoterId[normalizeKey(pf.promoter_id)] : undefined;
          const existing = existingEmail || existingPid;
          const rec: ResolvedBuyerRecord = {
            id: pf.id || existing?.id,
            promoter_id: pf.promoter_id || existing?.promoter_id || null,
            full_name: pf.full_name || existing?.full_name || 'Verified Contact',
            entity_name: existing?.entity_name || null,
            email: pf.email || existing?.email || '',
            avatar_url: pf.avatar_url || existing?.avatar_url || null,
            creative_metadata: pf.creative_metadata,
            promoter_metadata: pf.promoter_metadata,
            source: 'profile',
          };
          if (pf.email) map.byEmail[normalizeKey(pf.email)] = rec;
          if (pf.full_name) map.byName[normalizeKey(pf.full_name)] = rec;
          if (rec.promoter_id) map.byPromoterId[normalizeKey(rec.promoter_id)] = rec;
        }
      }

      return map;
    },
    60_000
  );
}

interface TalentBuyerRowProps {
  buyerName: string;
  venueEmail: string;
  venueName: string;
  verifiedBuyer?: ResolvedBuyerRecord | null;
  onBuyerClick: (promoter: { id?: string; name: string; email: string; venue: string; avatar: string }) => void;
  triggerNotification?: (msg: string) => void;
}

export default function TalentBuyerRow({
  buyerName,
  venueEmail,
  venueName,
  verifiedBuyer = null,
  onBuyerClick,
  triggerNotification,
}: TalentBuyerRowProps) {
  const isVerified = Boolean(verifiedBuyer && (verifiedBuyer.id || verifiedBuyer.promoter_id || verifiedBuyer.email));

  const handleLinkClick = (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();

    if (isVerified && verifiedBuyer) {
      const displayName = verifiedBuyer.full_name || buyerName;
      const initials = displayName
        .split(/[&\s]+/)
        .filter(Boolean)
        .slice(0, 2)
        .map((n) => n.trim().charAt(0))
        .join('')
        .toUpperCase();

      onBuyerClick({
        id: verifiedBuyer.id || verifiedBuyer.promoter_id || undefined,
        name: displayName,
        email: verifiedBuyer.email || venueEmail,
        venue: venueName,
        avatar: initials || 'P',
      });
    } else if (triggerNotification) {
      triggerNotification('Talent buyer is not registered on the native network yet.');
    }
  };

  if (isVerified) {
    return (
      <button
        type="button"
        onClick={handleLinkClick}
        className="text-[#A855F7] font-bold hover:text-purple-300 underline underline-offset-2 cursor-pointer inline-flex items-center gap-1 select-none whitespace-nowrap"
        title="Open Direct Pipeline Drawer"
      >
        <CheckCircle2 className="w-3 h-3 text-[#00ffcc] shrink-0" />
        <span>{verifiedBuyer?.entity_name || buyerName}</span>
      </button>
    );
  }

  return (
    <span className="text-zinc-300 font-semibold font-sans">
      {buyerName || 'Booking Dept.'}
    </span>
  );
}
