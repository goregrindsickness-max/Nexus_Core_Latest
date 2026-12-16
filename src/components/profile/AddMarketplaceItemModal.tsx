import React, { useState, useEffect } from 'react';
import { createPortal } from 'react-dom';
import { motion, AnimatePresence } from 'motion/react';
import { X, Upload, Package, CheckCircle2, AlertTriangle, Loader2, MapPin, Trash2 } from 'lucide-react';
import { getSupabase, uploadBase64ToStorage } from '../../supabase';
import { GENERAL_IMAGE_MAX_DIMENSION, guardAndPrepareUpload } from '../../lib/uploadGuard';
import {
  SUPPORTED_CURRENCIES,
  getCurrencySymbol,
  normalizeCurrencyCode,
  useLocalePreferences,
  type CurrencyCode,
} from '../../utils/localePreferences';

export const SCENE_EXCHANGE_SUBCATEGORIES = [
  'Merch',
  'Vinyl & CDs',
  'Instruments',
  'Pro Audio',
  'Backline',
  'Lighting & Stage',
  'Cases & Cabling',
  'Collectibles',
] as const;

interface AddMarketplaceItemModalProps {
  isOpen: boolean;
  onClose: () => void;
  onListingSuccess: () => void;
  sellerName?: string;
  sellerRole?: string;
  defaultCity?: string;
  defaultStateProvince?: string;
  userProfile?: any;
}

export function AddMarketplaceItemModal({
  isOpen,
  onClose,
  onListingSuccess,
  sellerName,
  sellerRole,
  defaultCity,
  defaultStateProvince,
  userProfile,
}: AddMarketplaceItemModalProps) {
  const { preferences: localePrefs } = useLocalePreferences({ userProfile });
  const [title, setTitle] = useState('');
  const [price, setPrice] = useState('');
  const [currency, setCurrency] = useState<CurrencyCode>(() => normalizeCurrencyCode(localePrefs.currency));
  const [category, setCategory] = useState('Apparel');
  const [subcategory, setSubcategory] = useState<string>('Merch');
  const [condition, setCondition] = useState('Like New');
  const [size, setSize] = useState('');
  const [description, setDescription] = useState('');
  const [shippingPrice, setShippingPrice] = useState('0.00');
  const [shippingScope, setShippingScope] = useState('Ships Worldwide');
  const [city, setCity] = useState(defaultCity || '');
  const [stateProvince, setStateProvince] = useState(defaultStateProvince || '');
  const [allowLocalPickup, setAllowLocalPickup] = useState(false);
  const [allowOffers, setAllowOffers] = useState(true);
  const [imagePreviews, setImagePreviews] = useState<string[]>([]);

  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  useEffect(() => {
    if (!isOpen) return;
    setCity(defaultCity || '');
    setStateProvince(defaultStateProvince || '');
    setCurrency(normalizeCurrencyCode(localePrefs.currency));
    setErrorMsg('');
  }, [isOpen, defaultCity, defaultStateProvince, localePrefs.currency]);

  if (!isOpen) return null;

  const handleImageUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []);
    if (files.length === 0) return;
    setErrorMsg('');

    const remainingSlots = Math.max(0, 3 - imagePreviews.length);
    const filesToProcess = files.slice(0, remainingSlots);
    if (filesToProcess.length === 0) {
      setErrorMsg('Maximum 3 photos per Closet listing.');
      e.target.value = '';
      return;
    }

    const nextPreviews: string[] = [];
    for (const file of filesToProcess) {
      const guard = await guardAndPrepareUpload(file, {
        bucketName: 'marketplace',
        pathOrToken: file.name,
        maxDimension: GENERAL_IMAGE_MAX_DIMENSION,
      });

      if (!guard.ok) {
        setErrorMsg(guard.errorMessage || 'File exceeds 5 MB upload limit.');
        continue;
      }

      const preparedBlob = guard.payload instanceof Blob ? guard.payload : file;
      const dataUrl = await new Promise<string>((resolve) => {
        const reader = new FileReader();
        reader.onloadend = () => resolve(String(reader.result || ''));
        reader.readAsDataURL(preparedBlob);
      });
      if (dataUrl) nextPreviews.push(dataUrl);
    }

    if (nextPreviews.length > 0) {
      setImagePreviews((prev) => [...prev, ...nextPreviews].slice(0, 3));
    }
    e.target.value = '';
  };

  const removeImageAt = (idx: number) => {
    setImagePreviews((prev) => prev.filter((_, i) => i !== idx));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSubmitting) return;
    setErrorMsg('');

    const currencySym = getCurrencySymbol(currency);
    const numericPrice = parseFloat(price);
    if (!title.trim() || !Number.isFinite(numericPrice) || numericPrice <= 0) {
      setErrorMsg(`Item title and a valid price above ${currencySym}0 are required.`);
      return;
    }

    setIsSubmitting(true);
    try {
      const supabase = getSupabase();
      if (!supabase) throw new Error('Supabase client not available');

      const {
        data: { session },
      } = await supabase.auth.getSession();
      if (!session?.user) throw new Error('You must be signed in to list items in your Closet.');

      // Resolve authoritative seller_name and seller_role from profiles if not provided
      let resolvedSellerName = sellerName?.trim() || '';
      let resolvedSellerRole = sellerRole?.trim() || '';
      if (!resolvedSellerName || !resolvedSellerRole) {
        try {
          const { data: prof } = await supabase
            .from('profiles')
            .select('full_name, console_handle, role, active_role')
            .eq('id', session.user.id)
            .maybeSingle();
          if (prof) {
            if (!resolvedSellerName) {
              resolvedSellerName = prof.console_handle || prof.full_name || session.user.email?.split('@')[0] || 'Scene Member';
            }
            if (!resolvedSellerRole) {
              resolvedSellerRole = prof.active_role || prof.role || 'Fan';
            }
          }
        } catch {
          // non-blocking fallback
        }
      }
      if (!resolvedSellerName) resolvedSellerName = session.user.email?.split('@')[0] || 'Scene Member';
      if (!resolvedSellerRole) resolvedSellerRole = 'Fan';

      // Upload up to 3 photos with correct signature: (base64, bucket, userId, token)
      const uploadedImages: string[] = [];
      for (let i = 0; i < imagePreviews.length; i++) {
        const img = imagePreviews[i];
        if (img.startsWith('data:')) {
          const url = await uploadBase64ToStorage(
            img,
            'marketplace',
            session.user.id,
            `closet-listing-${Date.now()}-${i}`
          );
          if (url) uploadedImages.push(url);
        } else if (img) {
          uploadedImages.push(img);
        }
      }

      const effectiveLocalPickup = allowLocalPickup || shippingScope === 'Local Pick-up Only';
      const effectiveShippingPrice =
        shippingScope === 'Local Pick-up Only' ? 0 : Math.max(0, parseFloat(shippingPrice || '0') || 0);

      const fullPayload: Record<string, any> = {
        seller_id: session.user.id,
        seller_name: resolvedSellerName,
        seller_role: resolvedSellerRole,
        title: title.trim(),
        description: description.trim(),
        price: numericPrice,
        currency,
        category,
        subcategory,
        condition,
        size: size.trim() || null,
        shipping_price: effectiveShippingPrice,
        shipping_scope: shippingScope,
        city: city.trim() || null,
        state_province: stateProvince.trim() || null,
        allow_local_pickup: effectiveLocalPickup,
        allow_offers: allowOffers,
        image_url: uploadedImages[0] || null,
        images: uploadedImages,
        status: 'active',
        is_sold: false,
      };

      let { error } = await supabase.from('user_marketplace_items').insert([fullPayload]);

      // Resilient fallback if extended columns haven't been migrated in a remote DB yet
      if (error && /column .* does not exist/i.test(error.message || '')) {
        const corePayload = {
          seller_id: session.user.id,
          title: title.trim(),
          description: description.trim(),
          price: numericPrice,
          category,
          condition,
          shipping_price: effectiveShippingPrice,
          shipping_scope: shippingScope,
          image_url: uploadedImages[0] || null,
          is_sold: false,
        };
        const retry = await supabase.from('user_marketplace_items').insert([corePayload]);
        error = retry.error;
      }

      if (error) throw error;

      // Reset form
      setTitle('');
      setPrice('');
      setCategory('Apparel');
      setSubcategory('Merch');
      setCondition('Like New');
      setSize('');
      setDescription('');
      setShippingPrice('0.00');
      setShippingScope('Ships Worldwide');
      setCity(defaultCity || '');
      setStateProvince(defaultStateProvince || '');
      setAllowLocalPickup(false);
      setAllowOffers(true);
      setImagePreviews([]);

      if (typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent('nexus_closet_updated'));
      }

      onListingSuccess();
      onClose();
    } catch (err: any) {
      console.error('Error listing Closet item:', err);
      setErrorMsg(err.message || 'Failed to publish Closet listing.');
    } finally {
      setIsSubmitting(false);
    }
  };

  const modalContent = (
    <AnimatePresence>
      <motion.div
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        exit={{ opacity: 0 }}
        className="fixed inset-0 z-[10060] flex items-center justify-center p-4 pb-[max(1rem,env(safe-area-inset-bottom))] bg-black/85 backdrop-blur-sm"
      >
        <motion.div
          initial={{ opacity: 0, scale: 0.96, y: 16 }}
          animate={{ opacity: 1, scale: 1, y: 0 }}
          exit={{ opacity: 0, scale: 0.96, y: 16 }}
          className="bg-[#121216] border border-zinc-800 rounded-2xl w-full max-w-lg shadow-2xl overflow-hidden flex flex-col max-h-[90dvh]"
        >
          {/* Header */}
          <div className="flex items-center justify-between p-4 border-b border-zinc-800 bg-[#09090b] shrink-0">
            <div className="flex items-center gap-2.5">
              <div className="w-7 h-7 rounded-lg bg-purple-500/15 border border-purple-500/40 flex items-center justify-center">
                <Package className="w-4 h-4 text-[#A855F7]" />
              </div>
              <div>
                <h2 className="text-xs font-black text-white uppercase tracking-widest">
                  List in Closet &amp; Scene Exchange
                </h2>
                <p className="text-[10px] font-mono text-zinc-500">
                  Protected Payout · 92.23% Net Upon Delivery Confirmation
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={onClose}
              disabled={isSubmitting}
              className="p-2 hover:bg-zinc-800 rounded-lg text-zinc-400 hover:text-white transition-colors"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          {/* Body */}
          <div className="p-4 overflow-y-auto bg-[#121216]">
            {errorMsg && (
              <div className="mb-4 p-3 bg-[#E11D48]/15 border border-[#E11D48]/50 rounded-xl flex items-start gap-2">
                <AlertTriangle className="w-4 h-4 text-[#E11D48] shrink-0 mt-0.5" />
                <p className="text-xs text-rose-200">{errorMsg}</p>
              </div>
            )}

            <form id="closet-listing-form" onSubmit={handleSubmit} className="space-y-4">
              {/* Multi-Photo Upload (up to 3 photos) */}
              <div>
                <div className="flex items-center justify-between mb-2">
                  <label className="text-[10px] font-bold text-zinc-400 uppercase tracking-wider">
                    Photos (Up to 3)
                  </label>
                  <span className="text-[10px] font-mono text-zinc-500">{imagePreviews.length}/3</span>
                </div>
                <div className="grid grid-cols-3 gap-2.5">
                  {imagePreviews.map((src, idx) => (
                    <div
                      key={`closet-img-${idx}`}
                      className="relative h-24 rounded-xl overflow-hidden border border-zinc-800 bg-[#09090b] group"
                    >
                      <img src={src} alt={`Upload ${idx + 1}`} className="w-full h-full object-cover" />
                      {idx === 0 && (
                        <span className="absolute bottom-1 left-1 px-1.5 py-0.5 rounded bg-black/80 text-[8px] font-mono font-bold uppercase text-[#00ffcc] border border-[#00ffcc]/30">
                          Cover
                        </span>
                      )}
                      <button
                        type="button"
                        onClick={() => removeImageAt(idx)}
                        className="absolute top-1 right-1 p-1 rounded bg-black/80 text-zinc-300 hover:text-[#E11D48] transition-colors"
                      >
                        <Trash2 className="w-3 h-3" />
                      </button>
                    </div>
                  ))}
                  {imagePreviews.length < 3 && (
                    <label className="relative h-24 rounded-xl border-2 border-dashed border-zinc-800 hover:border-[#A855F7]/60 bg-[#09090b] flex flex-col items-center justify-center gap-1.5 cursor-pointer transition-colors">
                      <Upload className="w-4 h-4 text-zinc-500" />
                      <span className="text-[9px] font-bold uppercase tracking-wider text-zinc-500">
                        Add Photo
                      </span>
                      <input
                        type="file"
                        accept="image/*"
                        multiple
                        onChange={handleImageUpload}
                        className="sr-only"
                      />
                    </label>
                  )}
                </div>
              </div>

              {/* Title, Price & Currency */}
              <div className="grid grid-cols-1 sm:grid-cols-12 gap-3">
                <div className="sm:col-span-6">
                  <label className="text-[10px] font-bold text-zinc-400 uppercase tracking-wider mb-1.5 block">
                    Item Title *
                  </label>
                  <input
                    type="text"
                    required
                    value={title}
                    onChange={(e) => setTitle(e.target.value)}
                    placeholder="e.g. Vintage 1999 Tour Shirt or Peavey 6505+"
                    className="w-full bg-[#09090b] border border-zinc-800 rounded-lg px-3 py-2.5 text-sm text-white placeholder:text-zinc-600 focus:outline-none focus:border-[#A855F7]"
                  />
                </div>
                <div className="sm:col-span-3">
                  <label className="text-[10px] font-bold text-zinc-400 uppercase tracking-wider mb-1.5 block">
                    Price ({getCurrencySymbol(currency)}) *
                  </label>
                  <input
                    type="number"
                    min="1"
                    step="0.01"
                    required
                    value={price}
                    onChange={(e) => setPrice(e.target.value)}
                    placeholder="0.00"
                    className="w-full bg-[#09090b] border border-zinc-800 rounded-lg px-3 py-2.5 text-sm text-[#00ffcc] font-black font-mono tabular-nums placeholder:text-zinc-600 focus:outline-none focus:border-[#00ffcc]"
                  />
                </div>
                <div className="sm:col-span-3">
                  <label className="text-[10px] font-bold text-zinc-400 uppercase tracking-wider mb-1.5 block">
                    Currency
                  </label>
                  <select
                    value={currency}
                    onChange={(e) => setCurrency(normalizeCurrencyCode(e.target.value))}
                    className="w-full bg-[#09090b] border border-zinc-800 rounded-lg px-2.5 py-2.5 text-xs font-mono text-white focus:outline-none focus:border-[#A855F7]"
                  >
                    {SUPPORTED_CURRENCIES.map((c) => (
                      <option key={c.code} value={c.code}>
                        {c.code} ({c.symbol})
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {/* Sub-category & Condition */}
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="text-[10px] font-bold text-zinc-400 uppercase tracking-wider mb-1.5 block">
                    Sub-Category
                  </label>
                  <select
                    value={subcategory}
                    onChange={(e) => {
                      const nextSub = e.target.value;
                      setSubcategory(nextSub);
                      if (nextSub === 'Merch') setCategory('Apparel');
                      else if (nextSub === 'Vinyl & CDs') setCategory('Physical Media (Vinyl/CD/Cassette)');
                      else if (nextSub === 'Collectibles') setCategory('Collectibles');
                      else setCategory('Gear & Accessories');
                    }}
                    className="w-full bg-[#09090b] border border-zinc-800 rounded-lg px-3 py-2.5 text-xs text-white focus:outline-none focus:border-[#A855F7]"
                  >
                    {SCENE_EXCHANGE_SUBCATEGORIES.map((sub) => (
                      <option key={sub} value={sub}>
                        {sub}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="text-[10px] font-bold text-zinc-400 uppercase tracking-wider mb-1.5 block">
                    Condition
                  </label>
                  <select
                    value={condition}
                    onChange={(e) => setCondition(e.target.value)}
                    className="w-full bg-[#09090b] border border-zinc-800 rounded-lg px-3 py-2.5 text-xs text-white focus:outline-none focus:border-[#A855F7]"
                  >
                    <option value="New / Sealed">New / Sealed</option>
                    <option value="Like New">Like New</option>
                    <option value="Used (Good)">Used (Good)</option>
                    <option value="Road-Worn">Road-Worn</option>
                    <option value="Vintage / Rare">Vintage / Rare</option>
                  </select>
                </div>
              </div>

              {/* Size (optional) & Location */}
              <div className="grid grid-cols-3 gap-3">
                <div>
                  <label className="text-[10px] font-bold text-zinc-400 uppercase tracking-wider mb-1.5 block">
                    Size (Optional)
                  </label>
                  <input
                    type="text"
                    value={size}
                    onChange={(e) => setSize(e.target.value)}
                    placeholder="XL / 12-inch / N/A"
                    className="w-full bg-[#09090b] border border-zinc-800 rounded-lg px-3 py-2 text-xs text-white placeholder:text-zinc-600 focus:outline-none focus:border-[#A855F7]"
                  />
                </div>
                <div>
                  <label className="text-[10px] font-bold text-zinc-400 uppercase tracking-wider mb-1.5 flex items-center gap-1">
                    <MapPin className="w-3 h-3 text-[#A855F7]" /> City
                  </label>
                  <input
                    type="text"
                    value={city}
                    onChange={(e) => setCity(e.target.value)}
                    placeholder="e.g. Chicago"
                    className="w-full bg-[#09090b] border border-zinc-800 rounded-lg px-3 py-2 text-xs text-white placeholder:text-zinc-600 focus:outline-none focus:border-[#A855F7]"
                  />
                </div>
                <div>
                  <label className="text-[10px] font-bold text-zinc-400 uppercase tracking-wider mb-1.5 block">
                    State / Prov
                  </label>
                  <input
                    type="text"
                    value={stateProvince}
                    onChange={(e) => setStateProvince(e.target.value)}
                    placeholder="e.g. IL"
                    className="w-full bg-[#09090b] border border-zinc-800 rounded-lg px-3 py-2 text-xs text-white placeholder:text-zinc-600 focus:outline-none focus:border-[#A855F7]"
                  />
                </div>
              </div>

              {/* Description */}
              <div>
                <label className="text-[10px] font-bold text-zinc-400 uppercase tracking-wider mb-1.5 block">
                  Description &amp; Notes
                </label>
                <textarea
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder="Measurements, pressing details, wear notes, or gear specs..."
                  rows={3}
                  className="w-full bg-[#09090b] border border-zinc-800 rounded-lg px-3 py-2 text-xs text-zinc-200 placeholder:text-zinc-600 focus:outline-none focus:border-[#A855F7] resize-none"
                />
              </div>

              {/* Shipping & Toggles */}
              <div className="p-3 bg-[#18181b] rounded-xl border border-zinc-800 space-y-3">
                <div className="grid grid-cols-3 gap-3">
                  <div className="col-span-2">
                    <label className="text-[10px] font-bold text-zinc-400 uppercase tracking-wider mb-1.5 block">
                      Shipping Scope
                    </label>
                    <select
                      value={shippingScope}
                      onChange={(e) => {
                        setShippingScope(e.target.value);
                        if (e.target.value === 'Local Pick-up Only') {
                          setAllowLocalPickup(true);
                          setShippingPrice('0.00');
                        }
                      }}
                      className="w-full bg-[#09090b] border border-zinc-800 rounded-lg px-2.5 py-2 text-xs text-zinc-200 focus:outline-none focus:border-[#A855F7]"
                    >
                      <option value="Ships Worldwide">Ships Worldwide</option>
                      <option value="Domestic Only">Domestic Only</option>
                      <option value="Local Pick-up Only">Local Pick-up Only</option>
                    </select>
                  </div>
                  <div>
                    <label className="text-[10px] font-bold text-zinc-400 uppercase tracking-wider mb-1.5 block">
                      Shipping ({getCurrencySymbol(currency)})
                    </label>
                    <input
                      type="number"
                      min="0"
                      step="0.01"
                      value={shippingPrice}
                      onChange={(e) => setShippingPrice(e.target.value)}
                      placeholder="0.00"
                      disabled={shippingScope === 'Local Pick-up Only'}
                      className={`w-full bg-[#09090b] border border-zinc-800 rounded-lg px-2.5 py-2 text-xs font-mono focus:outline-none focus:border-[#00ffcc] ${
                        shippingScope === 'Local Pick-up Only' ? 'text-zinc-600 opacity-50' : 'text-zinc-200'
                      }`}
                    />
                  </div>
                </div>

                <div className="flex flex-wrap gap-4 pt-1 border-t border-zinc-800/80">
                  <label className="flex items-center gap-2 cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={allowLocalPickup || shippingScope === 'Local Pick-up Only'}
                      onChange={(e) => setAllowLocalPickup(e.target.checked)}
                      className="accent-[#00ffcc] w-3.5 h-3.5 rounded"
                    />
                    <span className="text-[11px] font-bold text-zinc-300 uppercase tracking-wide">
                      Allow Local Pickup
                    </span>
                  </label>
                  <label className="flex items-center gap-2 cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={allowOffers}
                      onChange={(e) => setAllowOffers(e.target.checked)}
                      className="accent-[#A855F7] w-3.5 h-3.5 rounded"
                    />
                    <span className="text-[11px] font-bold text-zinc-300 uppercase tracking-wide">
                      Accept Offers
                    </span>
                  </label>
                </div>
              </div>
            </form>
          </div>

          {/* Footer */}
          <div className="p-4 border-t border-zinc-800 bg-[#09090b] flex items-center justify-end gap-3 shrink-0">
            <button
              type="button"
              onClick={onClose}
              disabled={isSubmitting}
              className="px-4 py-2 text-xs font-bold text-zinc-400 hover:text-white uppercase tracking-wider transition-colors"
            >
              Cancel
            </button>
            <button
              type="submit"
              form="closet-listing-form"
              disabled={isSubmitting}
              className="px-6 py-2.5 bg-purple-600 hover:bg-purple-500 disabled:opacity-50 text-white text-xs font-black uppercase tracking-widest rounded-lg transition-colors flex items-center gap-2 border border-purple-400/30"
            >
              {isSubmitting ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  Publishing...
                </>
              ) : (
                <>
                  <CheckCircle2 className="w-4 h-4 text-[#00ffcc]" />
                  Publish to Closet
                </>
              )}
            </button>
          </div>
        </motion.div>
      </motion.div>
    </AnimatePresence>
  );

  if (typeof document === 'undefined') return modalContent;
  return createPortal(modalContent, document.body);
}
