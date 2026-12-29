import React, { useState, useEffect, useMemo } from 'react';
import { motion } from 'motion/react';
import { 
  X, 
  Calendar, 
  MapPin, 
  DollarSign, 
  CheckCircle, 
  Send, 
  Mic2, 
  ShieldCheck, 
  Mail, 
  Radio
} from 'lucide-react';
import { getSupabase, generateUUID } from '../../../supabase';
import { pushManager } from '../../../lib/pushNotifications';
import {
  useLocalePreferences,
  SUPPORTED_CURRENCIES,
  getCurrencySymbol,
  normalizeCurrencyCode,
} from '../../../utils/localePreferences';
import { COUNTRIES, normalizeCountryCode } from '../../../constants/location';
import { resolveObsidianWorkspaceTheme } from '../../../utils/obsidianWorkspaceTheme';
import ObsidianToggleSwitch from '../../ui/ObsidianToggleSwitch';

export interface BandBookingModalProps {
  isOpen: boolean;
  onClose: () => void;
  targetProfile: any; // Band / Artist profile receiving the booking offer
  userProfile: any;   // Current user sending the booking request
  portalRole?: string;
  triggerNotification?: (msg: string) => void;
  onSuccess?: (bookingData: any) => void;
}

export interface BookingFormData {
  // Event & Routing
  eventName: string;
  eventType: string;
  performanceDate: string;
  doorTime: string;
  setDuration: string;
  venueName: string;
  venueCapacity: string;
  city: string;
  stateProvince: string;
  country: string;
  lineup: string;
  ageRestriction: string;

  // Compensation
  dealStructure: string;
  guaranteeAmount: string;
  currency: string;
  doorSplitPercentage: string;
  depositPercentage: string;
  merchCut: string;

  // Production & Hospitality
  backlineDrums: boolean;
  backlineGuitarCabs: boolean;
  backlineBassRig: boolean;
  backlineSoundTech: boolean;
  accommodations: string;
  hospitalityFood: string;
  hospitalityDrinks: boolean;
  hospitalityTowels: boolean;

  // Contact & Pitch
  promoterName: string;
  promoterOrg: string;
  promoterEmail: string;
  promoterPhone: string;
  customNotes: string;
}

export const BandBookingModal: React.FC<BandBookingModalProps> = ({
  isOpen,
  onClose,
  targetProfile,
  userProfile,
  portalRole,
  triggerNotification,
  onSuccess
}) => {
  const workspaceTheme = useMemo(
    () =>
      resolveObsidianWorkspaceTheme(
        userProfile?.active_workspace || userProfile?.account_type,
        portalRole
      ),
    [userProfile?.active_workspace, userProfile?.account_type, portalRole]
  );
  const { prefs: localePrefs } = useLocalePreferences();
  const [activeTab, setActiveTab] = useState<'logistics' | 'financial' | 'hospitality' | 'contact'>('logistics');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isSuccess, setIsSuccess] = useState(false);
  const [submittedData, setSubmittedData] = useState<any>(null);
  const [customAgePolicy, setCustomAgePolicy] = useState('');

  const bandName = targetProfile?.name || targetProfile?.band_name || targetProfile?.title || 'Artist';
  const bandLocation = targetProfile?.location || targetProfile?.city || targetProfile?.country || 'Earth';
  const bandAvatar = targetProfile?.avatar_url || targetProfile?.avatar || targetProfile?.image_url || targetProfile?.image || '';

  const initialPromoterName = userProfile?.name || userProfile?.username || '';
  const initialPromoterOrg = userProfile?.workspace_name || userProfile?.label || userProfile?.company || '';
  const initialPromoterEmail = userProfile?.email || '';
  const defaultCurrency = normalizeCurrencyCode(localePrefs.currency);
  const defaultCountry = normalizeCountryCode(userProfile?.country || localePrefs.country, 'US');

  const [formData, setFormData] = useState<BookingFormData>({
    eventName: '',
    eventType: 'Club Headline Show',
    performanceDate: '',
    doorTime: '19:00',
    setDuration: '45 Min',
    venueName: '',
    venueCapacity: '350',
    city: '',
    stateProvince: '',
    country: defaultCountry,
    lineup: '',
    ageRestriction: '18+',
    dealStructure: 'Guaranteed Flat Fee',
    guaranteeAmount: '500',
    currency: defaultCurrency,
    doorSplitPercentage: '70% after house nut',
    depositPercentage: '50% on signature',
    merchCut: '100% Artist Keep (0% Venue)',
    backlineDrums: true,
    backlineGuitarCabs: true,
    backlineBassRig: true,
    backlineSoundTech: true,
    accommodations: 'Hotel (2 Double Rooms)',
    hospitalityFood: `Hot Meal or ${getCurrencySymbol(defaultCurrency)}25/person Buyout`,
    hospitalityDrinks: true,
    hospitalityTowels: true,
    promoterName: initialPromoterName,
    promoterOrg: initialPromoterOrg,
    promoterEmail: initialPromoterEmail,
    promoterPhone: '',
    customNotes: ''
  });
  const activeCurrencySymbol = getCurrencySymbol(normalizeCurrencyCode(formData.currency));

  // Sync user profile details if loaded
  useEffect(() => {
    if (userProfile) {
      setFormData(prev => ({
        ...prev,
        promoterName: prev.promoterName || userProfile.name || userProfile.username || '',
        promoterOrg: prev.promoterOrg || userProfile.workspace_name || userProfile.company || '',
        promoterEmail: prev.promoterEmail || userProfile.email || ''
      }));
    }
  }, [userProfile?.id]);

  if (!isOpen) return null;

  const handleChange = (field: keyof BookingFormData, value: any) => {
    setFormData(prev => ({ ...prev, [field]: value }));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();

    if (!formData.eventName.trim()) {
      triggerNotification?.('⚠️ Please enter an event or tour title.');
      setActiveTab('logistics');
      return;
    }

    if (!formData.performanceDate) {
      triggerNotification?.('⚠️ Please select a proposed performance date.');
      setActiveTab('logistics');
      return;
    }

    if (!formData.venueName.trim() || !formData.city.trim()) {
      triggerNotification?.('⚠️ Please specify venue name and city.');
      setActiveTab('logistics');
      return;
    }

    if (!formData.promoterEmail.trim()) {
      triggerNotification?.('⚠️ Please provide a promoter contact email.');
      setActiveTab('contact');
      return;
    }

    setIsSubmitting(true);

    try {
      const bookingId = generateUUID();
      const timestamp = new Date().toISOString();

      const bookingRecord = {
        id: bookingId,
        band_id: targetProfile?.id || null,
        band_name: bandName,
        booker_id: userProfile?.id || null,
        booker_name: formData.promoterName || userProfile?.name || 'Promoter',
        booker_email: formData.promoterEmail,
        booker_org: formData.promoterOrg,
        event_name: formData.eventName,
        event_type: formData.eventType,
        performance_date: formData.performanceDate,
        venue_name: formData.venueName,
        city: formData.city,
        state_province: formData.stateProvince,
        country: normalizeCountryCode(formData.country, defaultCountry),
        venue_capacity: formData.venueCapacity,
        age_restriction: formData.ageRestriction === 'Custom' ? (customAgePolicy.trim() || 'All Ages') : formData.ageRestriction,
        deal_structure: formData.dealStructure,
        guarantee_amount: formData.guaranteeAmount,
        currency: normalizeCurrencyCode(formData.currency),
        door_split: formData.doorSplitPercentage,
        deposit_terms: formData.depositPercentage,
        merch_terms: formData.merchCut,
        lineup: formData.lineup,
        backline: {
          drums: formData.backlineDrums,
          cabs: formData.backlineGuitarCabs,
          bass: formData.backlineBassRig,
          sound_tech: formData.backlineSoundTech
        },
        hospitality: {
          accommodations: formData.accommodations,
          food: formData.hospitalityFood,
          drinks: formData.hospitalityDrinks,
          towels: formData.hospitalityTowels
        },
        custom_notes: formData.customNotes,
        status: 'pending',
        created_at: timestamp,
        updated_at: timestamp
      };

      // 1. Save locally to failover storage
      try {
        const existing = JSON.parse(localStorage.getItem('nexus_booking_requests') || '[]');
        existing.unshift(bookingRecord);
        localStorage.setItem('nexus_booking_requests', JSON.stringify(existing));
      } catch (e) {}

      // 2. Dispatch real notification to recipient band
      try {
        const supabase = getSupabase();
        if (supabase) {
          // Send notification entry
          const uuidRegex = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
          const targetUserId = targetProfile?.id && uuidRegex.test(targetProfile.id)
            ? targetProfile.id
            : '5403162d-1947-43aa-b5f6-38a1bd2a1b80';

          await supabase.from('nexus_notifications').insert([{
            id: generateUUID(),
            user_id: targetUserId,
            actor_id: (userProfile?.id && uuidRegex.test(userProfile.id)) ? userProfile.id : null,
            title: `📅 Booking Offer: ${formData.eventName}`,
            message: `${formData.promoterName} sent a formal offer for ${formData.venueName} in ${formData.city} on ${formData.performanceDate} (${formData.guaranteeAmount} ${formData.currency}).`,
            type: 'booking_offer',
            data: {
              ...bookingRecord,
              category: 'GIGS',
              sender_id: userProfile?.id || null,
              sender_name: formData.promoterName || 'Promoter / Booker',
              actor_email: userProfile?.email || null,
            },
            is_read: false,
            created_at: timestamp
          }]).select();

          // Try persisting in general bookings table if configured
          try {
            await supabase.from('nexus_booking_requests').insert([bookingRecord]).select();
          } catch (insertErr) {
            // Non-blocking if table is not yet provisioned
          }

          if (targetUserId && targetUserId !== userProfile?.id) {
            pushManager.sendPushToServer({
              userId: targetUserId,
              userEmail: targetProfile?.email,
              excludeUserId: userProfile?.id,
              excludeUserEmail: userProfile?.email,
              title: `📅 Booking Offer: ${formData.eventName}`,
              body: `${formData.promoterName} sent a formal offer for ${formData.venueName} in ${formData.city} (${formData.guaranteeAmount} ${formData.currency}).`,
              category: 'booking_deals',
              targetTab: 'social',
              priority: 'P0',
              data: { type: 'booking_offer', eventName: formData.eventName, promoterName: formData.promoterName },
            }).catch(() => {});
          }
        }
      } catch (err) {
        console.warn('[BandBookingModal] Supabase transmission notice (using local failover):', err);
      }

      setSubmittedData(bookingRecord);
      setIsSuccess(true);
      triggerNotification?.(`🤘 Formal booking offer dispatched to ${bandName}!`);
      if (onSuccess) onSuccess(bookingRecord);
    } catch (err) {
      console.error('[BandBookingModal] Error submitting booking:', err);
      triggerNotification?.('⚠️ Failed to transmit booking offer. Please check network.');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleClose = () => {
    setIsSuccess(false);
    onClose();
  };

  const fieldClass = `w-full px-3 py-2.5 bg-[#0d0d11] border border-white/[0.09] rounded-xl text-xs font-mono text-white placeholder-zinc-600 focus:outline-none ${workspaceTheme.focusBorder} transition-colors`;

  return (
    <div
      className="fixed inset-0 z-[10000000] flex items-center justify-center p-3 sm:p-4 bg-black/85 backdrop-blur-md overflow-y-auto"
      onClick={(e) => {
        e.stopPropagation();
        handleClose();
      }}
    >
      <motion.div
        initial={{ opacity: 0, scale: 0.96, y: 12 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        exit={{ opacity: 0, scale: 0.96, y: 12 }}
        transition={{ duration: 0.18 }}
        onClick={(e) => e.stopPropagation()}
        className="relative w-full max-w-2xl bg-[#070709] border border-white/[0.08] rounded-2xl shadow-2xl overflow-hidden flex flex-col my-auto max-h-[92vh] z-10"
      >
        {/* Modal Header */}
        <div className="p-4 sm:p-5 bg-[#0a0a0d] border-b border-white/[0.08] flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            {bandAvatar ? (
              <img
                src={bandAvatar}
                alt={bandName}
                referrerPolicy="no-referrer"
                className="w-11 h-11 rounded-xl object-cover border border-white/[0.1] shrink-0 bg-[#111116]"
              />
            ) : (
              <div className={`w-11 h-11 rounded-xl bg-[#111116] border ${workspaceTheme.border} flex items-center justify-center ${workspaceTheme.text} font-mono font-black text-lg shrink-0`}>
                {bandName.charAt(0).toUpperCase()}
              </div>
            )}
            <div className="min-w-0">
              <div className="flex items-center gap-2 text-[10px] font-mono text-zinc-400">
                <span className={`font-bold uppercase tracking-wider ${workspaceTheme.text}`}>
                  Booking Offer
                </span>
                <span aria-hidden="true">·</span>
                <span className="flex items-center gap-1 truncate text-zinc-400">
                  <MapPin className="w-3 h-3 text-zinc-500 shrink-0" />
                  <span className="truncate">{bandLocation}</span>
                </span>
              </div>
              <h2 className="text-base sm:text-lg font-display font-black text-white uppercase tracking-tight truncate mt-0.5">
                Book <span className={workspaceTheme.text}>{bandName}</span>
              </h2>
            </div>
          </div>

          <button
            type="button"
            onClick={handleClose}
            aria-label="Close booking modal"
            className="w-8 h-8 rounded-xl bg-[#111116] border border-white/[0.08] hover:bg-[#191922] text-zinc-400 hover:text-white flex items-center justify-center transition-colors cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {isSuccess ? (
          /* Confirmation State */
          <div className="p-6 sm:p-8 flex flex-col items-center text-center overflow-y-auto">
            <div className="w-14 h-14 rounded-2xl bg-[#111116] border border-emerald-500/35 flex items-center justify-center text-emerald-400 mb-4">
              <CheckCircle className="w-7 h-7" />
            </div>

            <h3 className="text-lg font-display font-black text-white uppercase tracking-tight mb-1">
              Booking Offer Transmitted
            </h3>
            <p className="text-xs font-mono text-zinc-400 max-w-md mb-6 leading-relaxed">
              Your formal performance memo has been dispatched to <strong className={workspaceTheme.text}>{bandName}</strong>. They will receive an in-app notification and booking record.
            </p>

            {/* Deal Summary Box */}
            <div className="w-full max-w-md bg-[#0d0d11] border border-white/[0.08] rounded-xl p-4 text-left font-mono text-xs space-y-2.5 mb-6">
              <div className="flex justify-between gap-3 border-b border-white/[0.06] pb-2">
                <span className="text-zinc-500 uppercase">Event</span>
                <span className="text-zinc-100 font-bold text-right">{submittedData?.event_name}</span>
              </div>
              <div className="flex justify-between gap-3 border-b border-white/[0.06] pb-2">
                <span className="text-zinc-500 uppercase">Date &amp; Venue</span>
                <span className="text-zinc-100 font-bold tabular-nums text-right">{submittedData?.performance_date} · {submittedData?.venue_name} ({submittedData?.city})</span>
              </div>
              <div className="flex justify-between gap-3 border-b border-white/[0.06] pb-2">
                <span className="text-zinc-500 uppercase">Offer Terms</span>
                <span className="text-emerald-400 font-black tabular-nums text-right">{submittedData?.guarantee_amount} {submittedData?.currency} ({submittedData?.deal_structure})</span>
              </div>
              <div className="flex justify-between gap-3">
                <span className="text-zinc-500 uppercase">Booker</span>
                <span className="text-zinc-300 text-right">{submittedData?.booker_name} ({submittedData?.booker_email})</span>
              </div>
            </div>

            <button
              type="button"
              onClick={handleClose}
              className={`px-6 py-2.5 rounded-xl ${workspaceTheme.ctaSolid} font-mono font-black text-xs uppercase tracking-wider transition-colors cursor-pointer`}
            >
              Done &amp; Return
            </button>
          </div>
        ) : (
          /* Main Tabbed Form */
          <form onSubmit={handleSubmit} className="flex flex-col flex-1 overflow-hidden">
            {/* Navigation Tabs */}
            <div
              role="tablist"
              aria-label="Booking offer steps"
              className="flex border-b border-white/[0.08] bg-[#0a0a0d] px-3 gap-1 overflow-x-auto no-scrollbar shrink-0"
            >
              <button
                type="button"
                role="tab"
                aria-selected={activeTab === 'logistics'}
                onClick={() => setActiveTab('logistics')}
                className={`px-3 py-2.5 text-xs font-mono font-bold uppercase tracking-wider border-b-2 transition-colors flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer ${
                  activeTab === 'logistics'
                    ? `${workspaceTheme.text} ${workspaceTheme.borderStrong} bg-white/[0.03]`
                    : 'text-zinc-500 border-transparent hover:text-zinc-200'
                }`}
              >
                <Calendar className="w-3.5 h-3.5 shrink-0" />
                <span>1. Logistics</span>
              </button>

              <button
                type="button"
                role="tab"
                aria-selected={activeTab === 'financial'}
                onClick={() => setActiveTab('financial')}
                className={`px-3 py-2.5 text-xs font-mono font-bold uppercase tracking-wider border-b-2 transition-colors flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer ${
                  activeTab === 'financial'
                    ? `${workspaceTheme.text} ${workspaceTheme.borderStrong} bg-white/[0.03]`
                    : 'text-zinc-500 border-transparent hover:text-zinc-200'
                }`}
              >
                <DollarSign className="w-3.5 h-3.5 shrink-0" />
                <span>2. Deal Terms</span>
              </button>

              <button
                type="button"
                role="tab"
                aria-selected={activeTab === 'hospitality'}
                onClick={() => setActiveTab('hospitality')}
                className={`px-3 py-2.5 text-xs font-mono font-bold uppercase tracking-wider border-b-2 transition-colors flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer ${
                  activeTab === 'hospitality'
                    ? `${workspaceTheme.text} ${workspaceTheme.borderStrong} bg-white/[0.03]`
                    : 'text-zinc-500 border-transparent hover:text-zinc-200'
                }`}
              >
                <Mic2 className="w-3.5 h-3.5 shrink-0" />
                <span>3. Backline &amp; Rider</span>
              </button>

              <button
                type="button"
                role="tab"
                aria-selected={activeTab === 'contact'}
                onClick={() => setActiveTab('contact')}
                className={`px-3 py-2.5 text-xs font-mono font-bold uppercase tracking-wider border-b-2 transition-colors flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer ${
                  activeTab === 'contact'
                    ? `${workspaceTheme.text} ${workspaceTheme.borderStrong} bg-white/[0.03]`
                    : 'text-zinc-500 border-transparent hover:text-zinc-200'
                }`}
              >
                <Mail className="w-3.5 h-3.5 shrink-0" />
                <span>4. Booker Info</span>
              </button>
            </div>

            {/* Scrollable Form Body */}
            <div className="p-4 sm:p-5 overflow-y-auto flex-1 space-y-4 max-h-[60vh] custom-scrollbar">
              {/* TAB 1: LOGISTICS */}
              {activeTab === 'logistics' && (
                <div className="space-y-4">
                  <div>
                    <label className="block text-[10px] font-mono font-bold uppercase tracking-wider text-zinc-400 mb-1.5">
                      Event / Tour Title *
                    </label>
                    <input
                      type="text"
                      required
                      placeholder="e.g. Midwest Necrosis Tour 2026 / Obscene Extreme Afterparty"
                      value={formData.eventName}
                      onChange={(e) => handleChange('eventName', e.target.value)}
                      className={fieldClass}
                    />
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-[10px] font-mono font-bold uppercase tracking-wider text-zinc-400 mb-1.5">
                        Event Type
                      </label>
                      <select
                        value={formData.eventType}
                        onChange={(e) => handleChange('eventType', e.target.value)}
                        className={fieldClass}
                      >
                        <option value="Club Headline Show">Club Headline Show</option>
                        <option value="Direct Support / Tour Package">Direct Support / Tour Package</option>
                        <option value="Festival Appearance">Festival Appearance</option>
                        <option value="DIY Underground Gig">DIY Underground Gig</option>
                        <option value="Private Showcase / Release Party">Private Showcase / Release Party</option>
                      </select>
                    </div>

                    <div>
                      <label className="block text-[10px] font-mono font-bold uppercase tracking-wider text-zinc-400 mb-1.5">
                        Proposed Performance Date *
                      </label>
                      <input
                        type="date"
                        required
                        value={formData.performanceDate}
                        onChange={(e) => handleChange('performanceDate', e.target.value)}
                        className={`${fieldClass} tabular-nums`}
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <div className="sm:col-span-2">
                      <label className="block text-[10px] font-mono font-bold uppercase tracking-wider text-zinc-400 mb-1.5">
                        Venue / Room Name *
                      </label>
                      <input
                        type="text"
                        required
                        placeholder="e.g. Reggies Rock Club / Subterranean"
                        value={formData.venueName}
                        onChange={(e) => handleChange('venueName', e.target.value)}
                        className={fieldClass}
                      />
                    </div>

                    <div>
                      <label className="block text-[10px] font-mono font-bold uppercase tracking-wider text-zinc-400 mb-1.5">
                        Capacity
                      </label>
                      <input
                        type="text"
                        placeholder="e.g. 400"
                        value={formData.venueCapacity}
                        onChange={(e) => handleChange('venueCapacity', e.target.value)}
                        className={`${fieldClass} tabular-nums`}
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <div>
                      <label className="block text-[10px] font-mono font-bold uppercase tracking-wider text-zinc-400 mb-1.5">
                        City *
                      </label>
                      <input
                        type="text"
                        required
                        placeholder="e.g. Chicago"
                        value={formData.city}
                        onChange={(e) => handleChange('city', e.target.value)}
                        className={fieldClass}
                      />
                    </div>

                    <div>
                      <label className="block text-[10px] font-mono font-bold uppercase tracking-wider text-zinc-400 mb-1.5">
                        State / Province / Region
                      </label>
                      <input
                        type="text"
                        placeholder="Optional (e.g. IL, Bavaria, NSW)"
                        value={formData.stateProvince}
                        onChange={(e) => handleChange('stateProvince', e.target.value)}
                        className={fieldClass}
                      />
                    </div>

                    <div>
                      <label className="block text-[10px] font-mono font-bold uppercase tracking-wider text-zinc-400 mb-1.5">
                        Country
                      </label>
                      <select
                        value={normalizeCountryCode(formData.country, defaultCountry)}
                        onChange={(e) => handleChange('country', e.target.value)}
                        className={fieldClass}
                      >
                        {COUNTRIES.map((c) => (
                          <option key={c.code} value={c.code}>
                            {c.name} ({c.code})
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <div>
                      <label className="block text-[10px] font-mono font-bold uppercase tracking-wider text-zinc-400 mb-1.5">
                        Door Time
                      </label>
                      <input
                        type="text"
                        placeholder="e.g. 19:00 (7:00 PM)"
                        value={formData.doorTime}
                        onChange={(e) => handleChange('doorTime', e.target.value)}
                        className={`${fieldClass} tabular-nums`}
                      />
                    </div>

                    <div>
                      <label className="block text-[10px] font-mono font-bold uppercase tracking-wider text-zinc-400 mb-1.5">
                        Set Duration
                      </label>
                      <input
                        type="text"
                        placeholder="e.g. 45 Min (9:30 PM)"
                        value={formData.setDuration}
                        onChange={(e) => handleChange('setDuration', e.target.value)}
                        className={`${fieldClass} tabular-nums`}
                      />
                    </div>

                    <div>
                      <label className="block text-[10px] font-mono font-bold uppercase tracking-wider text-zinc-400 mb-1.5">
                        Age Policy
                      </label>
                      <select
                        value={formData.ageRestriction}
                        onChange={(e) => handleChange('ageRestriction', e.target.value)}
                        className={fieldClass}
                      >
                        <option value="All Ages">All Ages</option>
                        <option value="14+">14+</option>
                        <option value="16+">16+</option>
                        <option value="18+">18+</option>
                        <option value="19+">19+</option>
                        <option value="20+">20+</option>
                        <option value="21+">21+</option>
                        <option value="Custom">Custom...</option>
                      </select>
                      {formData.ageRestriction === 'Custom' && (
                        <input
                          type="text"
                          value={customAgePolicy}
                          onChange={(e) => setCustomAgePolicy(e.target.value)}
                          placeholder="e.g. 16+ w/ Guardian"
                          className={`mt-1.5 ${fieldClass}`}
                        />
                      )}
                    </div>
                  </div>

                  <div>
                    <label className="block text-[10px] font-mono font-bold uppercase tracking-wider text-zinc-400 mb-1.5">
                      Lineup &amp; Support Bands
                    </label>
                    <input
                      type="text"
                      placeholder="e.g. Internal Bleeding, Bodybox, + Local Openers"
                      value={formData.lineup}
                      onChange={(e) => handleChange('lineup', e.target.value)}
                      className={fieldClass}
                    />
                  </div>
                </div>
              )}

              {/* TAB 2: FINANCIAL */}
              {activeTab === 'financial' && (
                <div className="space-y-4">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-[10px] font-mono font-bold uppercase tracking-wider text-zinc-400 mb-1.5">
                        Deal Structure
                      </label>
                      <select
                        value={formData.dealStructure}
                        onChange={(e) => handleChange('dealStructure', e.target.value)}
                        className={fieldClass}
                      >
                        <option value="Guaranteed Flat Fee">Guaranteed Flat Fee</option>
                        <option value="Percentage / Door Split">Percentage / Door Split</option>
                        <option value="Guarantee + Door Bonus Split">Guarantee + Door Bonus Split</option>
                        <option value="Gas / Travel Buyout Only">Gas / Travel Buyout Only</option>
                      </select>
                    </div>

                    <div>
                      <label className="block text-[10px] font-mono font-bold uppercase tracking-wider text-zinc-400 mb-1.5">
                        Currency
                      </label>
                      <select
                        value={normalizeCurrencyCode(formData.currency)}
                        onChange={(e) => handleChange('currency', e.target.value)}
                        className={fieldClass}
                      >
                        {SUPPORTED_CURRENCIES.map((c) => (
                          <option key={c.code} value={c.code}>
                            {c.code} ({c.symbol}) — {c.label}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-[10px] font-mono font-bold uppercase tracking-wider text-zinc-400 mb-1.5">
                        Guarantee / Offer Amount ({activeCurrencySymbol}) *
                      </label>
                      <div className="relative">
                        <span className={`absolute left-3 top-1/2 -translate-y-1/2 text-xs font-mono font-bold ${workspaceTheme.text}`}>
                          {activeCurrencySymbol}
                        </span>
                        <input
                          type="text"
                          required
                          placeholder="e.g. 500"
                          value={formData.guaranteeAmount}
                          onChange={(e) => handleChange('guaranteeAmount', e.target.value)}
                          className={`w-full pl-9 pr-3 py-2.5 bg-[#0d0d11] border border-white/[0.09] rounded-xl text-xs font-mono tabular-nums text-white font-bold focus:outline-none ${workspaceTheme.focusBorder} transition-colors`}
                        />
                      </div>
                    </div>

                    <div>
                      <label className="block text-[10px] font-mono font-bold uppercase tracking-wider text-zinc-400 mb-1.5">
                        Door Split Terms
                      </label>
                      <input
                        type="text"
                        placeholder={`e.g. 70% after ${activeCurrencySymbol}250 room nut`}
                        value={formData.doorSplitPercentage}
                        onChange={(e) => handleChange('doorSplitPercentage', e.target.value)}
                        className={`${fieldClass} tabular-nums`}
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-[10px] font-mono font-bold uppercase tracking-wider text-zinc-400 mb-1.5">
                        Deposit Terms
                      </label>
                      <select
                        value={formData.depositPercentage}
                        onChange={(e) => handleChange('depositPercentage', e.target.value)}
                        className={fieldClass}
                      >
                        <option value="50% on signature, 50% day of show">50% on signature, 50% day of show</option>
                        <option value="100% Cash/Wire Day of Show">100% Cash/Wire Day of Show</option>
                        <option value="30% Deposit upon routing lock">30% Deposit upon routing lock</option>
                      </select>
                    </div>

                    <div>
                      <label className="block text-[10px] font-mono font-bold uppercase tracking-wider text-zinc-400 mb-1.5">
                        Merchandise Sales Policy
                      </label>
                      <select
                        value={formData.merchCut}
                        onChange={(e) => handleChange('merchCut', e.target.value)}
                        className={fieldClass}
                      >
                        <option value="100% Artist Keep (0% Venue Cut)">100% Artist Keep (0% Venue Cut)</option>
                        <option value="85% Artist / 15% Venue Soft Merch">85% Artist / 15% Venue Soft Merch</option>
                        <option value="80% Artist / 20% Venue (Seller Provided)">80% Artist / 20% Venue (Seller Provided)</option>
                      </select>
                    </div>
                  </div>

                  <div className={`p-3.5 bg-[#0d0d11] border ${workspaceTheme.border} rounded-xl flex items-start gap-2.5`}>
                    <ShieldCheck className={`w-4 h-4 shrink-0 mt-0.5 ${workspaceTheme.text}`} />
                    <div className="text-[11px] font-mono text-zinc-300 leading-relaxed">
                      <strong className="text-white">Payout &amp; Settlement Guarantee:</strong> Verified promoter deals route through Nexus Tour &amp; Gig records with date lock protection.
                    </div>
                  </div>
                </div>
              )}

              {/* TAB 3: BACKLINE & HOSPITALITY */}
              {activeTab === 'hospitality' && (
                <div className="space-y-4">
                  <div>
                    <div className="text-[10px] font-mono font-bold uppercase tracking-wider text-zinc-400 mb-2">
                      Backline &amp; Technical Support Provided
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      <ObsidianToggleSwitch
                        checked={formData.backlineDrums}
                        onChange={(next) => handleChange('backlineDrums', next)}
                        label="Full Drum Shell Pack"
                        trackOnClassName={workspaceTheme.toggleTrackOn}
                      />
                      <ObsidianToggleSwitch
                        checked={formData.backlineGuitarCabs}
                        onChange={(next) => handleChange('backlineGuitarCabs', next)}
                        label="2x 4x12 Guitar Cabs"
                        trackOnClassName={workspaceTheme.toggleTrackOn}
                      />
                      <ObsidianToggleSwitch
                        checked={formData.backlineBassRig}
                        onChange={(next) => handleChange('backlineBassRig', next)}
                        label="Bass 8x10 / Head"
                        trackOnClassName={workspaceTheme.toggleTrackOn}
                      />
                      <ObsidianToggleSwitch
                        checked={formData.backlineSoundTech}
                        onChange={(next) => handleChange('backlineSoundTech', next)}
                        label="House FOH Sound Engineer"
                        trackOnClassName={workspaceTheme.toggleTrackOn}
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-[10px] font-mono font-bold uppercase tracking-wider text-zinc-400 mb-1.5">
                        Accommodations / Lodging
                      </label>
                      <input
                        type="text"
                        placeholder="e.g. Hotel (2 Double Rooms) / Band Crash Pad"
                        value={formData.accommodations}
                        onChange={(e) => handleChange('accommodations', e.target.value)}
                        className={fieldClass}
                      />
                    </div>

                    <div>
                      <label className="block text-[10px] font-mono font-bold uppercase tracking-wider text-zinc-400 mb-1.5">
                        Catering &amp; Food Buyout
                      </label>
                      <input
                        type="text"
                        placeholder={`e.g. Hot Meal or ${activeCurrencySymbol}25/person Buyout`}
                        value={formData.hospitalityFood}
                        onChange={(e) => handleChange('hospitalityFood', e.target.value)}
                        className={fieldClass}
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    <ObsidianToggleSwitch
                      checked={formData.hospitalityDrinks}
                      onChange={(next) => handleChange('hospitalityDrinks', next)}
                      label="Beverage / Drink Rider Included"
                      trackOnClassName={workspaceTheme.toggleTrackOn}
                    />
                    <ObsidianToggleSwitch
                      checked={formData.hospitalityTowels}
                      onChange={(next) => handleChange('hospitalityTowels', next)}
                      label="Stage Towels & Bottled Water"
                      trackOnClassName={workspaceTheme.toggleTrackOn}
                    />
                  </div>
                </div>
              )}

              {/* TAB 4: CONTACT & NOTES */}
              {activeTab === 'contact' && (
                <div className="space-y-4">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-[10px] font-mono font-bold uppercase tracking-wider text-zinc-400 mb-1.5">
                        Booker / Promoter Name *
                      </label>
                      <input
                        type="text"
                        required
                        placeholder="Your Name / Alias"
                        value={formData.promoterName}
                        onChange={(e) => handleChange('promoterName', e.target.value)}
                        className={fieldClass}
                      />
                    </div>

                    <div>
                      <label className="block text-[10px] font-mono font-bold uppercase tracking-wider text-zinc-400 mb-1.5">
                        Organization / Production Co.
                      </label>
                      <input
                        type="text"
                        placeholder="e.g. Abyssal Booking / Deathfest"
                        value={formData.promoterOrg}
                        onChange={(e) => handleChange('promoterOrg', e.target.value)}
                        className={fieldClass}
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-[10px] font-mono font-bold uppercase tracking-wider text-zinc-400 mb-1.5">
                        Primary Email *
                      </label>
                      <input
                        type="email"
                        required
                        placeholder="promoter@booking.com"
                        value={formData.promoterEmail}
                        onChange={(e) => handleChange('promoterEmail', e.target.value)}
                        className={fieldClass}
                      />
                    </div>

                    <div>
                      <label className="block text-[10px] font-mono font-bold uppercase tracking-wider text-zinc-400 mb-1.5">
                        Phone / Signal / WhatsApp
                      </label>
                      <input
                        type="text"
                        placeholder="+1 (555) 000-0000"
                        value={formData.promoterPhone}
                        onChange={(e) => handleChange('promoterPhone', e.target.value)}
                        className={`${fieldClass} tabular-nums`}
                      />
                    </div>
                  </div>

                  <div>
                    <label className="block text-[10px] font-mono font-bold uppercase tracking-wider text-zinc-400 mb-1.5">
                      Pitch, Routing Notes &amp; Special Instructions
                    </label>
                    <textarea
                      rows={3}
                      placeholder="Add any specific details regarding stage schedule, travel radius, ticket presale link, or hotel details..."
                      value={formData.customNotes}
                      onChange={(e) => handleChange('customNotes', e.target.value)}
                      className={`${fieldClass} resize-none`}
                    />
                  </div>
                </div>
              )}
            </div>

            {/* Modal Action Footer */}
            <div className="p-4 bg-[#0a0a0d] border-t border-white/[0.08] flex items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                {activeTab !== 'logistics' && (
                  <button
                    type="button"
                    onClick={() => {
                      if (activeTab === 'financial') setActiveTab('logistics');
                      if (activeTab === 'hospitality') setActiveTab('financial');
                      if (activeTab === 'contact') setActiveTab('hospitality');
                    }}
                    className="px-3 py-2 rounded-xl bg-[#111116] hover:bg-[#191922] border border-white/[0.08] text-zinc-300 hover:text-white font-mono text-xs font-bold transition-colors cursor-pointer whitespace-nowrap"
                  >
                    Back
                  </button>
                )}
                {activeTab !== 'contact' && (
                  <button
                    type="button"
                    onClick={() => {
                      if (activeTab === 'logistics') setActiveTab('financial');
                      if (activeTab === 'financial') setActiveTab('hospitality');
                      if (activeTab === 'hospitality') setActiveTab('contact');
                    }}
                    className="px-3.5 py-2 rounded-xl bg-[#16161f] hover:bg-[#1e1e2a] border border-white/[0.1] text-zinc-100 font-mono text-xs font-bold transition-colors cursor-pointer whitespace-nowrap"
                  >
                    Next Step
                  </button>
                )}
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={handleClose}
                  className="px-3.5 py-2 rounded-xl bg-[#111116] hover:bg-[#191922] border border-white/[0.08] text-zinc-400 hover:text-white font-mono text-xs font-bold transition-colors cursor-pointer whitespace-nowrap"
                >
                  Cancel
                </button>

                <button
                  type="submit"
                  disabled={isSubmitting}
                  className={`px-4 sm:px-5 py-2 rounded-xl ${workspaceTheme.ctaSolid} disabled:opacity-50 font-mono font-black text-xs uppercase tracking-wider flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap`}
                >
                  {isSubmitting ? (
                    <>
                      <Radio className="w-3.5 h-3.5 animate-spin" />
                      <span>Transmitting...</span>
                    </>
                  ) : (
                    <>
                      <Send className="w-3.5 h-3.5" />
                      <span>Transmit Booking Offer</span>
                    </>
                  )}
                </button>
              </div>
            </div>
          </form>
        )}
      </motion.div>
    </div>
  );
};

export default BandBookingModal;
