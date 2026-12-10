import React, { useEffect, useState } from 'react';
import { getSupabase } from '../../supabase';
import { ShoppingCart, Package, Plus, MapPin, Truck, Handshake, ShieldCheck } from 'lucide-react';
import { AddMarketplaceItemModal } from './AddMarketplaceItemModal';
import { CLOSET_ITEM_COLUMNS } from '../../services/shopMerchService';

export function ProfileMarketplaceTab({ selectedUserProfile, openCheckout, triggerNotification }: any) {
  const [marketplaceItems, setMarketplaceItems] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [isAddModalOpen, setIsAddModalOpen] = useState(false);

  const fetchMarketplaceItems = async (targetUserId: string) => {
    if (!targetUserId) return;

    const supabase = getSupabase();
    if (!supabase) return;

    let { data, error } = await supabase
      .from('user_marketplace_items')
      .select(CLOSET_ITEM_COLUMNS)
      .eq('seller_id', targetUserId)
      .order('created_at', { ascending: false })
      .limit(40);

    if (error && /column .* does not exist/i.test(error.message || '')) {
      const retry = await supabase
        .from('user_marketplace_items')
        .select('id, seller_id, title, description, price, category, condition, shipping_price, shipping_scope, image_url, is_sold, created_at')
        .eq('seller_id', targetUserId)
        .order('created_at', { ascending: false })
        .limit(40);
      data = retry.data as any;
      error = retry.error;
    }

    if (error) {
      console.error('Error fetching closet items:', error.message);
      return;
    }

    setMarketplaceItems(data || []);
  };

  const fetchItems = async () => {
    setLoading(true);
    const supabase = getSupabase();
    if (!supabase) {
      setLoading(false);
      return;
    }

    let resolvedId = null;

    if (selectedUserProfile?.isYou) {
      try {
        const {
          data: { session },
        } = await supabase.auth.getSession();
        if (session?.user?.id) {
          resolvedId = session.user.id;
        }
      } catch (err) {
        console.error('Error fetching session:', err);
      }
    }

    if (!resolvedId && selectedUserProfile?.id) {
      const match = String(selectedUserProfile.id).match(
        /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i
      );
      if (match) {
        resolvedId = match[0];
      }
    }

    if (!resolvedId && selectedUserProfile?.email) {
      try {
        const { data: prof } = await supabase
          .from('profiles')
          .select('id')
          .eq('email', selectedUserProfile.email)
          .maybeSingle();
        if (prof?.id) {
          resolvedId = prof.id;
        }
      } catch (err) {
        console.error('Error querying profile by email:', err);
      }
    }

    if (!resolvedId && selectedUserProfile?.name) {
      try {
        const { data: prof } = await supabase
          .from('profiles')
          .select('id')
          .or(`full_name.eq.${selectedUserProfile.name},console_handle.eq.${selectedUserProfile.name}`)
          .maybeSingle();
        if (prof?.id) {
          resolvedId = prof.id;
        }
      } catch (err) {
        console.error('Error querying profile by name:', err);
      }
    }

    if (!resolvedId && selectedUserProfile?.id) {
      const cleanId = String(selectedUserProfile.id).replace('real-', '');
      const match = cleanId.match(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i);
      resolvedId = match ? match[0] : cleanId;
    }

    if (!resolvedId) {
      setLoading(false);
      return;
    }

    await fetchMarketplaceItems(resolvedId);
    setLoading(false);
  };

  useEffect(() => {
    fetchItems();
  }, [selectedUserProfile?.id, selectedUserProfile?.email, selectedUserProfile?.name]);

  useEffect(() => {
    const onClosetUpdated = () => {
      fetchItems();
    };
    window.addEventListener('nexus_closet_updated', onClosetUpdated);
    return () => window.removeEventListener('nexus_closet_updated', onClosetUpdated);
  }, [selectedUserProfile?.id]);

  const handleListingSuccess = () => {
    triggerNotification?.('Listed in your Closet & live in Scene Exchange.');
    fetchItems();
  };

  const isYou = selectedUserProfile?.isYou === true;

  if (loading) {
    return (
      <div className="flex flex-col items-center justify-center p-8 border border-zinc-800 rounded-xl bg-[#121216]">
        <ShoppingCart className="w-6 h-6 text-[#A855F7] animate-pulse mb-3" />
        <div className="text-zinc-400 font-mono text-xs tracking-widest uppercase">
          Loading Closet...
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {isYou && (
        <button
          type="button"
          onClick={() => setIsAddModalOpen(true)}
          className="w-full py-3 flex items-center justify-center gap-2 bg-purple-600/20 hover:bg-purple-600/30 border border-[#A855F7]/50 hover:border-[#A855F7] text-purple-200 text-xs font-black tracking-widest uppercase rounded-xl transition-all group"
        >
          <Plus className="w-4 h-4 text-[#00ffcc] group-hover:scale-110 transition-transform" />
          + List in Closet
        </button>
      )}

      {marketplaceItems.length === 0 ? (
        <div className="flex flex-col items-center justify-center p-8 border border-zinc-800/80 rounded-xl bg-[#121216] text-center">
          <Package className="w-8 h-8 text-zinc-700 mb-3" />
          <h4 className="text-zinc-200 font-mono text-sm uppercase tracking-widest font-black mb-1">
            Closet Empty
          </h4>
          <p className="text-zinc-500 text-[10px] uppercase font-mono max-w-[230px] mx-auto">
            No gear, vinyl, or merch listed for Scene Exchange yet.
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          {marketplaceItems.map((item, idx) => {
            const isSold = Boolean(item.is_sold) || item.status === 'sold';
            const coverImage =
              item.image_url || (Array.isArray(item.images) && item.images[0]) || null;
            const shippingPrice = Number(item.shipping_price || 0);
            const isLocalOnly = item.shipping_scope === 'Local Pick-up Only';
            const locationLabel = [item.city, item.state_province].filter(Boolean).join(', ');
            const sellerDisplayName =
              item.seller_name || selectedUserProfile?.name || 'Scene Member';

            return (
              <div
                key={`profile-market-${item.id || 'item'}-${idx}`}
                className={`flex items-center justify-between p-3.5 bg-[#18181b] border rounded-xl transition-colors ${
                  isSold
                    ? 'border-zinc-800/70 opacity-70'
                    : 'border-zinc-800 hover:border-[#A855F7]/50'
                }`}
              >
                <div className="flex items-center gap-3 overflow-hidden flex-1 min-w-0">
                  <div className="relative w-14 h-14 bg-[#09090b] rounded-lg flex items-center justify-center shrink-0 overflow-hidden border border-zinc-800">
                    {coverImage ? (
                      <img
                        src={coverImage}
                        alt={item.title}
                        className="w-full h-full object-cover"
                      />
                    ) : (
                      <Package className="w-5 h-5 text-zinc-600" />
                    )}
                    {isSold && (
                      <span className="absolute inset-0 bg-black/75 flex items-center justify-center text-[9px] font-black uppercase tracking-widest text-[#E11D48]">
                        SOLD
                      </span>
                    )}
                  </div>
                  <div className="text-left flex-1 min-w-0 space-y-1">
                    <div className="flex items-center gap-1.5 min-w-0">
                      <span className="text-sm font-bold text-white truncate">{item.title}</span>
                      {item.subcategory && (
                        <span className="shrink-0 text-[9px] font-mono uppercase px-1.5 py-0.5 rounded bg-[#09090b] border border-zinc-800 text-zinc-400">
                          {item.subcategory}
                        </span>
                      )}
                    </div>
                    <div className="text-[11px] text-zinc-400 font-mono flex flex-wrap items-center gap-x-2 gap-y-0.5">
                      <span className="text-[#00ffcc] font-black">
                        ${Number(item.price || 0).toFixed(2)}
                      </span>
                      {item.condition && <span>• {item.condition}</span>}
                      {item.size && <span>• Size {item.size}</span>}
                    </div>
                    <div className="text-[10px] text-zinc-500 font-mono flex flex-wrap items-center gap-x-2.5 gap-y-0.5">
                      {locationLabel && (
                        <span className="inline-flex items-center gap-1 text-zinc-400">
                          <MapPin className="w-3 h-3 text-[#A855F7]" />
                          {locationLabel}
                        </span>
                      )}
                      {isLocalOnly ? (
                        <span className="inline-flex items-center gap-1 text-purple-300">
                          <Handshake className="w-3 h-3" />
                          Local Pickup Only
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 text-zinc-400">
                          <Truck className="w-3 h-3 text-[#00ffcc]" />
                          {shippingPrice > 0 ? `+$${shippingPrice.toFixed(2)} ship` : 'Free Shipping'}
                        </span>
                      )}
                      {!isLocalOnly && item.allow_local_pickup && (
                        <span className="text-purple-300">· Local Pickup OK</span>
                      )}
                    </div>
                  </div>
                </div>

                {isSold ? (
                  <span className="ml-3 shrink-0 px-3.5 py-2 bg-[#E11D48]/15 border border-[#E11D48]/40 text-[#E11D48] text-[10px] font-black uppercase tracking-widest rounded-lg">
                    Sold
                  </span>
                ) : isYou ? (
                  <span className="ml-3 shrink-0 px-3 py-2 bg-[#09090b] border border-zinc-800 text-[#00ffcc] text-[10px] font-mono uppercase tracking-wider rounded-lg inline-flex items-center gap-1">
                    <ShieldCheck className="w-3 h-3" /> Active
                  </span>
                ) : (
                  <button
                    type="button"
                    onClick={() => {
                      openCheckout('merch', {
                        id: item.id,
                        marketplaceItemId: item.id,
                        sourceTable: 'user_marketplace_items',
                        name: item.title,
                        price: Number(item.price),
                        shippingPrice,
                        shippingScope: item.shipping_scope,
                        allowLocalPickup: Boolean(item.allow_local_pickup),
                        sellerId: item.seller_id,
                        sellerName: sellerDisplayName,
                        size: item.size || undefined,
                        sizes: item.size ? [item.size] : [],
                        thumbnail: coverImage,
                        bandName: sellerDisplayName,
                        city: item.city,
                        stateProvince: item.state_province,
                      });
                      triggerNotification?.(`Opening Protected Payout checkout for ${item.title}...`);
                    }}
                    className="ml-3 shrink-0 px-4 py-2 bg-purple-600 hover:bg-purple-500 text-white text-[11px] font-black uppercase tracking-wider rounded-lg border border-purple-400/30 transition-colors cursor-pointer"
                  >
                    Buy
                  </button>
                )}
              </div>
            );
          })}
        </div>
      )}

      <AddMarketplaceItemModal
        isOpen={isAddModalOpen}
        onClose={() => setIsAddModalOpen(false)}
        onListingSuccess={handleListingSuccess}
        sellerName={selectedUserProfile?.name}
        sellerRole={selectedUserProfile?.role || selectedUserProfile?.activeRole}
        defaultCity={selectedUserProfile?.city}
        defaultStateProvince={selectedUserProfile?.state_province || selectedUserProfile?.state}
      />
    </div>
  );
}
