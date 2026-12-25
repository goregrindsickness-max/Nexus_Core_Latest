import { SCENE_EXCHANGE_SUBCATEGORIES } from '../../profile/AddMarketplaceItemModal';

export type ActiveShopLane = 'official' | 'exchange' | 'everything';
export type FulfillmentPill = 'near_me' | 'ships_to_me' | 'free_shipping' | 'local_pickup';

export const getShopCategoryFallback = (item: any): string => {
  if (item?.fallbackThumbnail && !item.fallbackThumbnail.includes('cyjnpuneruonskfzpmqo')) {
    return item.fallbackThumbnail;
  }
  const cat = (item?.category || item?.subcategory || '').toLowerCase();
  const name = (item?.name || '').toLowerCase();

  if (
    cat.includes('gear') ||
    cat.includes('instrument') ||
    cat.includes('audio') ||
    cat.includes('backline') ||
    name.includes('amp') ||
    name.includes('guitar') ||
    name.includes('pedal') ||
    name.includes('head')
  ) {
    return 'https://images.unsplash.com/photo-1598514982205-f36b96d1e8d4?auto=format&fit=crop&q=80&w=600';
  }
  if (
    cat.includes('vinyl') ||
    cat.includes('media') ||
    cat.includes('cd') ||
    name.includes('lp') ||
    name.includes('album') ||
    name.includes('split')
  ) {
    return 'https://images.unsplash.com/photo-1539185441755-769473a23570?auto=format&fit=crop&q=80&w=600';
  }
  if (cat.includes('hoodie') || name.includes('hoodie') || name.includes('sweatshirt')) {
    return 'https://images.unsplash.com/photo-1556905055-8f358a7a47b2?auto=format&fit=crop&q=80&w=600';
  }
  if (cat.includes('apparel') || cat.includes('merch') || name.includes('tee') || name.includes('shirt')) {
    return 'https://images.unsplash.com/photo-1521572267360-ee0c2909d518?auto=format&fit=crop&q=80&w=600';
  }
  return 'https://images.unsplash.com/photo-1509198397868-475647b2a1e5?auto=format&fit=crop&q=80&w=600';
};

export function formatCountdownRemaining(
  expiresAt?: string,
  createdAt?: string,
  durationHours?: number
): string | null {
  let targetMs: number | null = null;
  if (expiresAt) {
    const parsed = Date.parse(expiresAt);
    if (Number.isFinite(parsed)) targetMs = parsed;
  } else if (createdAt && durationHours) {
    const start = Date.parse(createdAt);
    if (Number.isFinite(start)) targetMs = start + durationHours * 3600 * 1000;
  }
  if (!targetMs) return null;
  const diff = targetMs - Date.now();
  if (diff <= 0) return 'Drop Ended';
  const hrs = Math.floor(diff / 3600000);
  const mins = Math.floor((diff % 3600000) / 60000);
  const secs = Math.floor((diff % 60000) / 1000);
  if (hrs >= 24) {
    const days = Math.floor(hrs / 24);
    return `${days}d ${hrs % 24}h left`;
  }
  return `${String(hrs).padStart(2, '0')}h ${String(mins).padStart(2, '0')}m ${String(secs).padStart(2, '0')}s`;
}

export function resolveCanonicalSubcategory(item: any): string {
  const explicit = String(item?.subcategory || '').trim();
  const known = SCENE_EXCHANGE_SUBCATEGORIES.find(
    (s) => s.toLowerCase() === explicit.toLowerCase()
  );
  if (known) return known;

  const hay = `${item?.subcategory || ''} ${item?.category || ''} ${item?.rawCategory || ''} ${item?.name || ''}`.toLowerCase();
  if (hay.includes('vinyl') || hay.includes('cd') || hay.includes('cassette') || hay.includes('media') || hay.includes(' lp') || hay.includes('digipak')) {
    return 'Vinyl & CDs';
  }
  if (hay.includes('guitar') || hay.includes('bass') || hay.includes('drum') || hay.includes('synth') || hay.includes('instrument')) {
    return 'Instruments';
  }
  if (hay.includes('mic') || hay.includes('mixer') || hay.includes('interface') || hay.includes('preamp') || hay.includes('audio') || hay.includes('monitor')) {
    return 'Pro Audio';
  }
  if (hay.includes('amp') || hay.includes('cab') || hay.includes('backline') || hay.includes('head') || hay.includes('stack') || hay.includes('pedal')) {
    return 'Backline';
  }
  if (hay.includes('light') || hay.includes('dmx') || hay.includes('stage') || hay.includes('strobe') || hay.includes('fog')) {
    return 'Lighting & Stage';
  }
  if (hay.includes('case') || hay.includes('rack') || hay.includes('cable') || hay.includes('xlr') || hay.includes('roadcase')) {
    return 'Cases & Cabling';
  }
  if (hay.includes('collectible') || hay.includes('poster') || hay.includes('patch') || hay.includes('pin') || hay.includes('zine') || hay.includes('signed')) {
    return 'Collectibles';
  }
  return 'Merch';
}
