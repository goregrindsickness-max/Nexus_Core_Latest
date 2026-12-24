import React, { useState, useRef, useEffect } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import QRCode from 'react-qr-code';
import { 
  ArrowLeft, ChevronLeft, Share2, Download, Image as ImageIcon, Sparkles, 
  Trash2, RotateCw, Type, Palette, Star, Smartphone, HelpCircle, 
  AlertTriangle, Flame, ShieldAlert, Award, Hash, Check,
  QrCode, UserPlus, Users, CheckCircle2, Ticket, FileText, Copy, Plus, Search,
  ChevronDown, ChevronUp, ShoppingBag, Globe, MapPin,
  Maximize2, X, SlidersHorizontal, Phone, Mail, FileSpreadsheet, Percent, Shield
} from 'lucide-react';
import { Band, InventoryItem, LoyaltyMember, StagedDistroItem } from '../../../types';
import { enqueueOfflineAction, generateUUID, getSupabase } from '../../../supabase';
import DevBandDistroDeck from './DevBandDistroDeck';
import { authFetch, getApiEndpoint } from '../../../utils/apiConfig';
import { StreetTeamHub } from '../../streetTeam/StreetTeamHub';
import {
  BandVipOfferConfig,
  VIP_LIFETIME_OPTIONS,
  VIP_OFFER_CONFIG_EVENT,
  VIP_WELCOME_OPTIONS,
  buildVipKioskUrl,
  buildVipVoucherCode,
  getDeterministicMemberPassNumber,
  readBandVipOfferConfig,
  verifyVipVoucherCode,
  writeBandVipOfferConfig,
} from '../../../utils/salesPosHelpers';
import { useLocalePreferences } from '../../../utils/localePreferences';

interface PromoHubViewProps {
  inventory: InventoryItem[];
  onBack: () => void;
  triggerNotification: (msg: string) => void;
  addLog: (msg: string) => void;
  activeBandId?: string;
  activeBandName: string;
  loyaltyMembers?: LoyaltyMember[];
  setLoyaltyMembers?: React.Dispatch<React.SetStateAction<LoyaltyMember[]>>;
  initialSubTab?: 'distro' | 'stories' | 'loyalty' | 'street_team';
  shows?: any[];
  initialSelectedItemId?: string;
  onNavigateToTab?: (tab: string) => void;
  stagedDistroItems: StagedDistroItem[];
  setStagedDistroItems: React.Dispatch<React.SetStateAction<StagedDistroItem[]>>;
  subTabMode?: 'stories_only' | 'loyalty_only' | 'all';
  onCollapse?: () => void;
  activeBand?: Band | null;
}

export default function PromoHubView({
  inventory,
  onBack,
  triggerNotification,
  addLog,
  activeBandId,
  activeBandName,
  loyaltyMembers: propLoyaltyMembers,
  setLoyaltyMembers: propSetLoyaltyMembers,
  initialSubTab,
  shows = [],
  initialSelectedItemId,
  onNavigateToTab,
  stagedDistroItems,
  setStagedDistroItems,
  subTabMode = 'all',
  onCollapse,
  activeBand,
}: PromoHubViewProps) {
  const { preferences: localePrefs, formatCurrency: formatBandCurrency } = useLocalePreferences(activeBand);
  // Setup loyalty backups if undefined & scope strictly to activeBandId
  const [internalLoyaltyMembers, setInternalLoyaltyMembers] = useState<LoyaltyMember[]>([]);
  const rawLoyaltyMembers = propLoyaltyMembers || internalLoyaltyMembers;
  const loyaltyMembers = activeBandId
    ? rawLoyaltyMembers.filter((m) => !m.band_id || m.band_id === activeBandId)
    : rawLoyaltyMembers;
  const setLoyaltyMembers = propSetLoyaltyMembers || setInternalLoyaltyMembers;
  const [confirmingDeleteId, setConfirmingDeleteId] = useState<string | null>(null);

  const [vipOfferConfig, setVipOfferConfig] = useState<BandVipOfferConfig>(() =>
    readBandVipOfferConfig(activeBandId, activeBand)
  );
  const [showFullscreenQr, setShowFullscreenQr] = useState(false);
  const [isExportingTent, setIsExportingTent] = useState(false);
  const qrBannerRef = useRef<HTMLDivElement>(null);

  // Quick Add inline fan enrollment state
  const [showQuickAdd, setShowQuickAdd] = useState(false);
  const [quickName, setQuickName] = useState('');
  const [quickEmail, setQuickEmail] = useState('');
  const [quickPhone, setQuickPhone] = useState('');
  const [quickPin, setQuickPin] = useState('');
  const [quickOptIn, setQuickOptIn] = useState(true);

  useEffect(() => {
    setVipOfferConfig(readBandVipOfferConfig(activeBandId, activeBand));
  }, [activeBandId, activeBand?.vip_welcome_discount_pct, activeBand?.vip_lifetime_discount_pct]);

  useEffect(() => {
    const handleConfigEvent = (e: Event) => {
      const detail = (e as CustomEvent<{ bandId?: string; config?: BandVipOfferConfig }>).detail;
      if (!detail || !detail.config) return;
      if (!activeBandId || detail.bandId === activeBandId || detail.bandId === 'default') {
        setVipOfferConfig(detail.config);
      }
    };
    window.addEventListener(VIP_OFFER_CONFIG_EVENT, handleConfigEvent);
    return () => window.removeEventListener(VIP_OFFER_CONFIG_EVENT, handleConfigEvent);
  }, [activeBandId]);

  const handleUpdateVipOfferConfig = async (patch: Partial<BandVipOfferConfig>) => {
    const next = writeBandVipOfferConfig(activeBandId, { ...vipOfferConfig, ...patch });
    setVipOfferConfig(next);
    triggerNotification(
      `VIP offers updated: ${next.welcomeDiscountPct}% Welcome / ${next.lifetimeDiscountPct}% Lifetime`
    );
    const supabase = getSupabase();
    if (supabase && activeBandId && navigator.onLine) {
      try {
        const { error } = await supabase
          .from('bands')
          .update({
            vip_welcome_discount_pct: next.welcomeDiscountPct,
            vip_lifetime_discount_pct: next.lifetimeDiscountPct,
          })
          .eq('id', activeBandId);
        if (error && !/column/i.test(String(error.message || ''))) {
          console.warn('[PromoHubView] Band VIP config sync warning:', error.message);
        }
      } catch {
        // Optional column fallback already preserved in band-scoped localStorage
      }
    }
  };

  const vipKioskUrl = buildVipKioskUrl(window.location.origin, {
    bandId: activeBandId,
    bandName: activeBandName,
    welcomeDiscountPct: vipOfferConfig.welcomeDiscountPct,
    lifetimeDiscountPct: vipOfferConfig.lifetimeDiscountPct,
  });

  const [activeSubTab, setActiveSubTab] = useState<'distro' | 'stories' | 'loyalty' | 'street_team'>(() => {
    if (subTabMode === 'stories_only') return 'stories';
    if (subTabMode === 'loyalty_only') return 'loyalty';
    return initialSubTab || 'distro';
  });

  useEffect(() => {
    if (subTabMode === 'stories_only') {
      setActiveSubTab('stories');
    } else if (subTabMode === 'loyalty_only') {
      setActiveSubTab('loyalty');
    } else if (initialSubTab) {
      setActiveSubTab(initialSubTab);
    }
  }, [initialSubTab, subTabMode]);

  // Reset scroll on inner elements of sub-tab change within PromoHubView (without scrolling the main window)
  useEffect(() => {
    const scrollableDivs = document.querySelectorAll('.promo-hub-scrollable');
    scrollableDivs.forEach(div => {
      div.scrollTop = 0;
    });
  }, [activeSubTab]);

  // Find urgent alert-worthy items
  const urgentItems = inventory.filter(item => item.van_stock < 10 || item.is_exclusive);

  // Selected item to promote
  const [selectedItem, setSelectedItem] = useState<InventoryItem | null>(() => {
    if (initialSelectedItemId) {
      const found = inventory.find(i => i.id === initialSelectedItemId);
      if (found) return found;
    }
    return urgentItems.length > 0 ? urgentItems[0] : (inventory.length > 0 ? inventory[0] : null);
  });

  useEffect(() => {
    if (initialSelectedItemId) {
      const found = inventory.find(i => i.id === initialSelectedItemId);
      if (found) {
        setSelectedItem(found);
      }
    }
  }, [initialSelectedItemId, inventory]);

  // Story state controls
  const [headline, setHeadline] = useState('LIMITED RUN EXCLUSIVE');
  const [customPrice, setCustomPrice] = useState(
    selectedItem ? formatBandCurrency(selectedItem.price) : formatBandCurrency(25)
  );
  const [bottomCallToAction, setBottomCallToAction] = useState('TAP CARD / ASK AT BOX OFFICE');
  const [stickerType, setStickerType] = useState<'LOW_STOCK' | 'TOUR_ONLY' | 'LAST_CHANCE' | 'NONE'>('LOW_STOCK');
  const [linkSticker, setLinkSticker] = useState(true);
  
  // Custom image background upload
  const [bgImage, setBgImage] = useState<string | null>(null);
  const [bgType, setBgType] = useState<'gradient' | 'image'>('gradient');
  const [activeGradient, setActiveGradient] = useState<number>(0);

  // Captions AI-simulate generator
  const [captionVibe, setCaptionVibe] = useState<'hype' | 'heavy-metal' | 'minimal' | 'cryptic'>('hype');
  const [generatedCaption, setGeneratedCaption] = useState('');

  // --- COMPLETE SOCIAL PROMO UPGRADES ---
  const [promoType, setPromoType] = useState<'merch' | 'shows' | 'custom'>('merch');
  
  // Format preset ratios
  const [storyFormat, setStoryFormat] = useState<'story' | 'feed' | 'landscape'>('story');

  // Interactive Theme Overlay Color Filters
  const [colorFilter, setColorFilter] = useState<'none' | 'toxic-acid' | 'crimson' | 'cyberpunk' | 'monochrome' | 'sepia'>('none');

  // Text adjustments:
  const [fontTheme, setFontTheme] = useState<'sans' | 'mono' | 'serif' | 'display' | 'heavy'>('mono');
  const [textAlignment, setTextAlignment] = useState<'left' | 'center' | 'right'>('center');
  const [textColor, setTextColor] = useState<'white' | 'teal' | 'red' | 'purple' | 'yellow' | 'green'>('white');
  const [textPosition, setTextPosition] = useState<'top' | 'middle' | 'bottom' | 'split'>('split');
  const [fontScale, setFontScale] = useState<number>(14); // in px
  const [textShadowStyle, setTextShadowStyle] = useState<'none' | 'black-glow' | 'block-shadow' | 'stencil'>('black-glow');

  // Custom multi-line text boxes
  const [line1CustomText, setLine1CustomText] = useState('TOUR FLYER DROP');
  const [line2CustomText, setLine2CustomText] = useState('ALONG WITH SUPPORT BANDS');
  const [line3CustomText, setLine3CustomText] = useState('TICKETS ON LEASH NOW');

  // QR Code Overlay
  const [showQrOverlay, setShowQrOverlay] = useState(false);
  const [qrOverlayPosition, setQrOverlayPosition] = useState<'bottom-right' | 'bottom-left' | 'center-bottom'>('bottom-right');
  const [qrOverlayScale, setQrOverlayScale] = useState<number>(45); // width in pixels
  const [qrOverlayUrl, setQrOverlayUrl] = useState('');

  // Sourced Shows lists (with simulated fallback if empty)
  const defaultSimulatedShows = [
    { id: 'sim-1', date: '2026-06-12', venue_name: 'The Skull Casket', city: 'Cudahy', state_province: 'WI', capacity: 350, support_artists: 'Internal Bleeding' },
    { id: 'sim-2', date: '2026-06-15', venue_name: 'Sub-Zero Terminal', city: 'Detroit', state_province: 'MI', capacity: 700, support_artists: 'Cryptopsy' },
    { id: 'sim-3', date: '2026-06-19', venue_name: 'Saint Vitus Bar', city: 'Brooklyn', state_province: 'NY', capacity: 250, support_artists: 'Skinless' },
  ];
  
  const activeShowsList = (shows && shows.length > 0) ? shows : defaultSimulatedShows;
  const [selectedShow, setSelectedShow] = useState<any>(activeShowsList[0] || null);
  const [showBadge, setShowBadge] = useState<'NONE' | 'SELLING_FAST' | 'LOW_TICKETS' | 'TONIGHT' | 'SOLD_OUT'>('SELLING_FAST');
  const [showTicketPrice, setShowTicketPrice] = useState(
    `${formatBandCurrency(15)} ADV / ${formatBandCurrency(20)} DOS`
  );
  const [isCopywriterOpen, setIsCopywriterOpen] = useState(false);

  // Text formatting dynamic classes and inline styles helper
  const getCustomLineClass = () => {
    let fontClass = 'font-mono font-bold';
    if (fontTheme === 'sans') fontClass = 'font-sans font-bold';
    if (fontTheme === 'serif') fontClass = 'font-serif italic font-bold';
    if (fontTheme === 'display') fontClass = 'font-display font-black tracking-tight uppercase';
    if (fontTheme === 'heavy') fontClass = 'font-sans font-extrabold tracking-tighter uppercase leading-none';

    let colorClass = 'text-white';
    if (textColor === 'teal') colorClass = 'text-teal-400';
    if (textColor === 'red') colorClass = 'text-red-500';
    if (textColor === 'purple') colorClass = 'text-purple-400';
    if (textColor === 'yellow') colorClass = 'text-yellow-400';
    if (textColor === 'green') colorClass = 'text-emerald-400';

    let alignClass = 'text-center';
    if (textAlignment === 'left') alignClass = 'text-left';
    if (textAlignment === 'right') alignClass = 'text-right';

    return `${fontClass} ${colorClass} ${alignClass} block break-words w-full`;
  };

  const getCustomLineStyle = () => {
    const style: React.CSSProperties = {
      fontSize: `${fontScale}px`,
    };

    if (textShadowStyle === 'black-glow') {
      style.textShadow = '0 2px 8px rgba(0,0,0,0.95), 0 0 4px rgba(0,0,0,0.85)';
    } else if (textShadowStyle === 'block-shadow') {
      style.textShadow = '3px 3px 0px rgba(0,0,0,1)';
    } else if (textShadowStyle === 'stencil') {
      style.textShadow = '-1.5px -1.5px 0 #000, 1.5px -1.5px 0 #000, -1.5px 1.5px 0 #000, 1.5px 1.5px 0 #000';
    }

    return style;
  };

  const renderCustomTextLines = () => {
    return (
      <div className="space-y-2 px-2">
        {line1CustomText && (
          <span style={getCustomLineStyle()} className={getCustomLineClass()}>
            {line1CustomText}
          </span>
        )}
        {line2CustomText && (
          <span style={getCustomLineStyle()} className={getCustomLineClass()}>
            {line2CustomText}
          </span>
        )}
        {line3CustomText && (
          <span style={getCustomLineStyle()} className={getCustomLineClass()}>
            {line3CustomText}
          </span>
        )}
      </div>
    );
  };

  // Loyalty states
  const [loyaltySearch, setLoyaltySearch] = useState('');
  const [showSignupKiosk, setShowSignupKiosk] = useState(false);
  const [submittedFanCard, setSubmittedFanCard] = useState<LoyaltyMember | null>(null);
  const [selectedScannerMemberId, setSelectedScannerMemberId] = useState('');
  const [scannedSuccessOverlay, setScannedSuccessOverlay] = useState<LoyaltyMember | null>(null);
  const [manualTicketIdInput, setManualTicketIdInput] = useState('');

  // Form states for signup
  const [fanName, setFanName] = useState('');
  const [fanEmail, setFanEmail] = useState('');
  const [fanPhone, setFanPhone] = useState('');
  const [fanCity, setFanCity] = useState('');
  const [fanState, setFanState] = useState('');
  const [fanCountry, setFanCountry] = useState('United States');
  const [fanPin, setFanPin] = useState('');
  const [fanOptIn, setFanOptIn] = useState(true);

  // Caption Generator library
  const generateCaption = () => {
    if (promoType === 'merch') {
      const itemName = selectedItem ? selectedItem.name : "Exclusive Band Merch";
      const itemStock = selectedItem ? selectedItem.van_stock : 5;
      
      const hypeCaptions = [
        `🔥 URGENT ALERT: The official ${itemName} has hit critical low stock on the current tour! Grab yours at the merch corner before we run dry tonight. Price: ${customPrice}! 🚀`,
        `📦 RESTOCK COUNTDOWN: Limited units left of the ${itemName}! Do not wait, once these go they are gone forever. See you under the stage lights! ⚡`,
        `🏆 SECURE THE DRIP: ${activeBandName} tour exclusive edition ${itemName} is moving fast. Meet us at the booth post-set to grab one. ${customPrice} flat.`
      ];

      const metalCaptions = [
        `🤘 THE RITUAL REMAINS UNCOMPLETED WITHOUT THE SEAR. The exclusive "${itemName}" is summoning you tonight. Under ${itemStock} units remain in our heavy casket! 💀💀`,
        `😈 BLOOD, SWEAT, AND EXCLUSIVE DRIP. The ${itemName} is running critically low. First come, first ravaged. Grab yours at tonight's ritual. Price: ${customPrice}. 🔥`,
        `☠️ DECREPIT STOCK ALERT! Our official ${itemName} is down to single digits. Lay waste to your bank account and secure yours before tomorrow's fallout.`
      ];

      const minimalCaptions = [
        `${activeBandName} — ${itemName}. ${customPrice}.\nAvailable tonight at the venue table. Minimal stock remains.`,
        `${itemName} • Only a few remain.\nGrab yours at the merch desk tonight.`,
        `Tour exclusive ${itemName}. ${customPrice}.\nEnd of run stock levels current.`
      ];

      const crypticCaptions = [
        `👁️ The prophecy foretold only a few would wear the ${itemName}. Only ${itemStock} items remain in this dimension. ${customPrice}.`,
        `⏳ TIME IS RUNNING THIN. The physical embodiment of ${itemName} is decaying. Secure the rare relic tonight under the shadows...`,
        `🔮 Some items are worth the devotion. The tour-exclusive ${itemName} is waiting.`
      ];

      let pool = hypeCaptions;
      if (captionVibe === 'heavy-metal') pool = metalCaptions;
      if (captionVibe === 'minimal') pool = minimalCaptions;
      if (captionVibe === 'cryptic') pool = crypticCaptions;

      const randomChoice = pool[Math.floor(Math.random() * pool.length)];
      setGeneratedCaption(randomChoice);
    } else if (promoType === 'shows') {
      const venue = selectedShow ? selectedShow.venue_name : "Local Tomb";
      const city = selectedShow ? selectedShow.city : "TBA";
      const date = selectedShow ? selectedShow.date : "Sometime soon";
      const support = selectedShow?.support_artists ? ` w/ support from ${selectedShow.support_artists}` : "";

      const hypeCaptions = [
        `📢 PIT INBOUND: ${activeBandName} is invading ${venue} in ${city} on ${date}!${support}. Ticket rates: ${showTicketPrice}. Snag yours now! 🚀`,
        `🚨 LOW TICKETS: Resident audio hazard ${activeBandName} locks down ${city} on ${date} at ${venue}. Grab tickets now before they completely clear out!`,
        `🎟️ READY THE DECIBELS! ${activeBandName} makes waves at ${venue} (${city}) this coming ${date}. Don't sleep on tickets, they are flying!`
      ];

      const metalCaptions = [
        `💀 CAVALRY OF DESTRUCTION COMING TO ${city.toUpperCase()}! ${activeBandName} will desecrate ${venue} on ${date}${support}. Lay witness to the absolute fallout. 🤘🔥`,
        `🔥 CRUELEST DESOLATION: Join the wreckage in ${city} at ${venue} on ${date}. Support is heavy and the pit is mandatory. Cost: ${showTicketPrice}.`,
        `☠️ SACRAMENTAL BLOODSHED! ${activeBandName} brings unrelenting chaos to ${venue} on ${date}. Cleanse your ears with premium high-intensity noise.`
      ];

      const minimalCaptions = [
        `${activeBandName} live in ${city} at ${venue}.\nDate: ${date}.\nPrice: ${showTicketPrice}.\nLink in bio.`,
        `Show Announcement: ${city} • ${date} at ${venue}.\nTickets available now.`,
        `${activeBandName} tour stops: ${city} • ${venue} • ${date}.`
      ];

      const crypticCaptions = [
        `👁️ The next gathering of the acoustic cult is set for ${date} in ${city}. Meet us at ${venue}. Do not be late.`,
        `🌌 Cosmic alignment approaching: ${activeBandName} descends upon ${venue} (${city}) on the date of ${date}. Open your senses.`,
        `🎭 A rare ritual of sound. ${activeBandName} at ${venue}, ${city}. ${date}. Price of entry: ${showTicketPrice}.`
      ];

      let pool = hypeCaptions;
      if (captionVibe === 'heavy-metal') pool = metalCaptions;
      if (captionVibe === 'minimal') pool = minimalCaptions;
      if (captionVibe === 'cryptic') pool = crypticCaptions;

      const randomChoice = pool[Math.floor(Math.random() * pool.length)];
      setGeneratedCaption(randomChoice);
    } else {
      const textSample = `${line1CustomText} • ${line2CustomText} • ${line3CustomText}`;
      const hypeCaptions = [
        `📢 NEW UPDATE from ${activeBandName}: "${textSample}". Check out our custom flyers and don't miss a beat! 🚀`,
        `🔊 SPREAD THE GOSPEL: Custom announcement inside! Swipe, like, share, and stay loaded for the current tour season!`,
        `💎 SPECIAL DESIGNS: Check tonight's look. Tap on the flyer sticker to see the full announcement.`
      ];

      const metalCaptions = [
        `💀 WRITTEN IN ASHES: ${line1CustomText.toUpperCase()} // ${line2CustomText.toUpperCase()}. The heavy ritual continues. 🤘💀`,
        `🔥 DARK MATTER FORCE: Let the world burn. Custom updates released from the core terminal: ${textSample}.`,
        `☠️ DEVOID OF HOPE: Join the absolute wreckage. View tonight's poster art and align your consciousness.`
      ];

      const minimalCaptions = [
        `${activeBandName}:\n${line1CustomText}\n${line2CustomText}\n${line3CustomText}`,
        `Broadcast announcement • ${activeBandName}.\nCheck details on custom flyer layout.`,
        `Custom band release. Available now.`
      ];

      const crypticCaptions = [
        `👁️ The truth is inscribed: ${line1CustomText}. Do you hear the summons?`,
        `🔮 Deciphering the symbols... "${textSample}". The ancient runes align in tonight's poster.`,
        `⏳ The hour is near. Read the custom inscription and remember the date.`
      ];

      let pool = hypeCaptions;
      if (captionVibe === 'heavy-metal') pool = metalCaptions;
      if (captionVibe === 'minimal') pool = minimalCaptions;
      if (captionVibe === 'cryptic') pool = crypticCaptions;

      const randomChoice = pool[Math.floor(Math.random() * pool.length)];
      setGeneratedCaption(randomChoice);
    }
  };

  // Run initial caption populate
  useEffect(() => {
    generateCaption();
  }, [selectedItem, captionVibe, promoType, selectedShow, showTicketPrice, line1CustomText, line2CustomText, line3CustomText]);

  // Update item price when product selection changes
  useEffect(() => {
    if (selectedItem) {
      setCustomPrice(formatBandCurrency(selectedItem.price));
    }
  }, [selectedItem, formatBandCurrency]);

  // Background presets
  const gradients = [
    'from-neutral-950 via-zinc-900 to-neutral-900', // Classic Heavy Charcoal
    'from-[#0c0e12] via-[#102421] to-[#070b10]', // Cyber Emerald
    'from-[#0d0a0b] via-[#351010] to-[#0d0a0b]', // Hellish Crimson
    'from-[#05060f] via-[#21023a] to-[#04050a]', // Galactic Amethyst
    'from-[#130702] via-[#481f08] to-[#120601]', // Amber Smolder
  ];

  const presetTexts = [
    'LOW STOCK - BUY NOW',
    'TOUR LIMITED EDITION',
    'LAST CHANCE TO BUY',
    'LIMITED EDITION',
  ];

  // Handles local custom image background upload
  const fileInputRef = useRef<HTMLInputElement>(null);
  const handleImageUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      const reader = new FileReader();
      reader.onload = (uploadEvent) => {
        if (uploadEvent.target?.result) {
          setBgImage(uploadEvent.target.result as string);
          setBgType('image');
          addLog(`Uploaded custom social story background image (${file.name})`);
        }
      };
      reader.readAsDataURL(file);
    }
  };

  // Quick export function as dummy/mock file or compiled image trigger
  const handleExport = () => {
    if (!selectedItem) return;
    addLog(`[STORY_EXPORTER] Exported 1080x1920 Instagram Story JPG for ${selectedItem.name}`);
    triggerNotification('📲 Compiled & saved Instagram Story to device gallery!');
  };

  const copyTextWithFallback = async (text: string): Promise<boolean> => {
    if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
      try {
        await navigator.clipboard.writeText(text);
        return true;
      } catch {
        // Fallback below for sandboxed WebViews / iframes
      }
    }
    try {
      const textarea = document.createElement('textarea');
      textarea.value = text;
      textarea.setAttribute('readonly', '');
      textarea.style.position = 'fixed';
      textarea.style.opacity = '0';
      document.body.appendChild(textarea);
      textarea.select();
      const ok = document.execCommand('copy');
      document.body.removeChild(textarea);
      return ok;
    } catch {
      return false;
    }
  };

  const formatMemberJoinDate = (createdAt?: string): string => {
    if (!createdAt) return 'Recent';
    const d = new Date(createdAt);
    if (Number.isNaN(d.getTime())) return 'Recent';
    try {
      return new Intl.DateTimeFormat(undefined, {
        timeZone: localePrefs.timezone,
        year: 'numeric',
        month: 'short',
        day: 'numeric',
      }).format(d);
    } catch {
      return d.toLocaleDateString();
    }
  };

  const handleRegisterFan = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!fanName.trim() || !fanEmail.trim() || !fanPhone.trim() || !fanCity.trim() || !fanPin.trim()) {
      triggerNotification('Please fill in all requested contact fields!');
      return;
    }
    const cleanPhone = fanPhone.replace(/\D/g, '');
    if (cleanPhone.length < 7) {
      triggerNotification('Please enter a valid telephone number (at least 7 digits)!');
      return;
    }
    if (fanPin.length !== 4 || isNaN(Number(fanPin))) {
      triggerNotification('Choose an easy-to-remember 4-digit PIN!');
      return;
    }

    const immediateCode = buildVipVoucherCode(fanName, fanPin, vipOfferConfig.welcomeDiscountPct);

    let savedMember: LoyaltyMember = {
      id: generateUUID(),
      band_id: activeBandId || undefined,
      created_at: new Date().toISOString(),
      name: fanName.trim(),
      city: fanCity.trim(),
      state: fanState.trim(),
      country: fanCountry.trim(),
      email: fanEmail.trim().toLowerCase(),
      phone: cleanPhone,
      pin: fanPin,
      opt_in_promotions: fanOptIn,
      lifetime_discount_uses: 0,
      scans_count: 1,
      points: 100,
      scanned_shows: [],
      welcome_discount_pct: vipOfferConfig.welcomeDiscountPct,
      lifetime_discount_pct: vipOfferConfig.lifetimeDiscountPct,
    };

    // Persist band-scoped VIP registration on backend
    let syncedRemote = false;
    if (activeBandId && navigator.onLine) {
      try {
        const signupResp = await fetch(getApiEndpoint('/api/vip/public-signup'), {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            bandId: activeBandId,
            name: savedMember.name,
            email: savedMember.email,
            phone: cleanPhone,
            city: savedMember.city,
            state: savedMember.state,
            country: savedMember.country,
            pin: fanPin,
            optInPromotions: fanOptIn,
            welcomeDiscountPct: vipOfferConfig.welcomeDiscountPct,
          }),
        });
        const signupData = await signupResp.json().catch(() => null);
        if (signupResp.ok && signupData?.member) {
          syncedRemote = true;
          savedMember = {
            ...savedMember,
            ...signupData.member,
            band_id: signupData.member.band_id || activeBandId,
          };
        }
      } catch (err) {
        console.warn('[PromoHubView] VIP backend sync fallback to offline queue:', err);
      }
    }

    if (!syncedRemote && activeBandId) {
      const { welcome_discount_pct: _w, lifetime_discount_pct: _l, ...dbSafeMember } = savedMember;
      enqueueOfflineAction({
        id: `vip_upsert_${savedMember.id}_${Date.now()}`,
        table: 'loyalty_members',
        action: 'insert',
        payload: dbSafeMember,
        eqFilters: [],
        timestamp: new Date().toISOString(),
      });
    }

    if (navigator.onLine) {
      try {
        const response = await authFetch('/api/emails/vip-loyalty', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json'
          },
          body: JSON.stringify({
            bandId: activeBandId,
            email: savedMember.email,
            fanName: savedMember.name,
            bandName: activeBandName,
            discountCode: immediateCode
          })
        });

        const result = await response.json().catch(() => ({}));
        if (!response.ok) {
          console.error('Failed to send VIP welcome email:', result?.error);
          triggerNotification(`Email warning: ${result?.error?.message || result?.error || 'Failed to send welcome email'}`);
        } else if (!result?.simulated) {
          triggerNotification(`Sent welcome email to ${savedMember.email}!`);
        }
      } catch (e) {
        console.error('Error calling VIP email API:', e);
      }
    }

    setLoyaltyMembers(prev => {
      const deduped = prev.filter(
        (m) => m.id !== savedMember.id && !(m.phone === savedMember.phone && (!activeBandId || !m.band_id || m.band_id === activeBandId))
      );
      return [savedMember, ...deduped];
    });
    addLog(`Loyalty signup: ${savedMember.name} joined the club! Received discount code ${immediateCode}`);
    triggerNotification(
      syncedRemote
        ? `VIP Card Registered for ${savedMember.name} (${immediateCode})`
        : `VIP Card saved offline for ${savedMember.name} (${immediateCode}) — queued to sync`
    );
    setSubmittedFanCard(savedMember);

    // Clear main inputs except location for layout ease
    setFanName('');
    setFanEmail('');
    setFanPhone('');
    setFanPin('');
  };

  const handleQuickAddFan = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmedName = quickName.trim();
    const trimmedEmail = quickEmail.trim().toLowerCase();
    const cleanPhone = quickPhone.replace(/\D/g, '');
    const cleanPin = quickPin.replace(/\D/g, '');

    if (!trimmedName) {
      triggerNotification('Enter a fan name to quick-add.');
      return;
    }
    if (!trimmedEmail && cleanPhone.length < 7) {
      triggerNotification('Provide an email address or a valid phone number (7+ digits).');
      return;
    }
    if (trimmedEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmedEmail)) {
      triggerNotification('Please enter a valid email address.');
      return;
    }
    if (cleanPin && cleanPin.length !== 4) {
      triggerNotification('Custom PIN must be exactly 4 digits (or leave blank to auto-generate).');
      return;
    }

    const finalPin = cleanPin || String(Math.floor(1000 + Math.random() * 9000));
    const voucherCode = buildVipVoucherCode(trimmedName, finalPin, vipOfferConfig.welcomeDiscountPct);
    const nowIso = new Date().toISOString();

    let newMember: LoyaltyMember = {
      id: generateUUID(),
      band_id: activeBandId || undefined,
      created_at: nowIso,
      name: trimmedName,
      city: localePrefs.country || '',
      state: '',
      country: localePrefs.country || '',
      email: trimmedEmail,
      phone: cleanPhone,
      pin: finalPin,
      opt_in_promotions: quickOptIn,
      lifetime_discount_uses: 0,
      scans_count: 1,
      points: 100,
      scanned_shows: [],
      welcome_discount_pct: vipOfferConfig.welcomeDiscountPct,
      lifetime_discount_pct: vipOfferConfig.lifetimeDiscountPct,
    };

    let syncedRemote = false;
    if (activeBandId && navigator.onLine) {
      if (trimmedEmail && cleanPhone.length >= 7) {
        try {
          const resp = await fetch(getApiEndpoint('/api/vip/public-signup'), {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              bandId: activeBandId,
              name: newMember.name,
              email: newMember.email,
              phone: newMember.phone,
              city: newMember.city,
              state: newMember.state,
              country: newMember.country,
              pin: finalPin,
              optInPromotions: quickOptIn,
              welcomeDiscountPct: vipOfferConfig.welcomeDiscountPct,
            }),
          });
          const data = await resp.json().catch(() => null);
          if (resp.ok && data?.member) {
            syncedRemote = true;
            newMember = {
              ...newMember,
              ...data.member,
              band_id: data.member.band_id || activeBandId,
            };
          }
        } catch {
          // Fallback to Supabase / offline queue below
        }
      }

      if (!syncedRemote) {
        const supabase = getSupabase();
        if (supabase) {
          try {
            const { welcome_discount_pct: _w, lifetime_discount_pct: _l, ...dbRow } = newMember;
            const { error } = await supabase.from('loyalty_members').insert([dbRow]);
            if (!error) {
              syncedRemote = true;
            }
          } catch {
            // Queue offline below
          }
        }
      }
    }

    if (!syncedRemote && activeBandId) {
      const { welcome_discount_pct: _w, lifetime_discount_pct: _l, ...dbRow } = newMember;
      enqueueOfflineAction({
        id: `vip_quickadd_${newMember.id}_${Date.now()}`,
        table: 'loyalty_members',
        action: 'insert',
        payload: dbRow,
        eqFilters: [],
        timestamp: nowIso,
      });
    }

    setLoyaltyMembers((prev) => {
      const deduped = prev.filter(
        (m) =>
          m.id !== newMember.id &&
          !(
            cleanPhone &&
            m.phone === cleanPhone &&
            (!activeBandId || !m.band_id || m.band_id === activeBandId)
          )
      );
      return [newMember, ...deduped];
    });

    addLog(`Quick-added VIP fan ${newMember.name} (${voucherCode}, PIN ${finalPin})`);
    triggerNotification(
      syncedRemote
        ? `Added ${newMember.name} · PIN ${finalPin} · ${voucherCode}`
        : `Saved ${newMember.name} offline (PIN ${finalPin}) — queued to sync`
    );

    setQuickName('');
    setQuickEmail('');
    setQuickPhone('');
    setQuickPin('');
    setQuickOptIn(true);
    setShowQuickAdd(false);
  };

  const handleConfirmDeleteLoyaltyMember = async (id: string, name: string) => {
    setConfirmingDeleteId(null);
    setLoyaltyMembers(prev => prev.filter(m => m.id !== id));
    const supabase = getSupabase();
    let deletedRemotely = false;
    if (supabase && navigator.onLine) {
      try {
        const { error } = await supabase.from('loyalty_members').delete().eq('id', id);
        if (!error) {
          deletedRemotely = true;
        } else {
          console.error('Failed to remote remove loyalty member:', error);
        }
      } catch (e) {
        console.error('Failed to remote remove loyalty member:', e);
      }
    }
    if (!deletedRemotely) {
      enqueueOfflineAction({
        id: `vip_delete_${id}_${Date.now()}`,
        table: 'loyalty_members',
        action: 'delete',
        payload: {},
        eqFilters: [{ column: 'id', value: id }],
        timestamp: new Date().toISOString(),
      });
      triggerNotification(`Removed ${name} locally — cloud delete queued for sync`);
    } else {
      triggerNotification(`Removed ${name} from VIP roster`);
    }
    addLog(`Removed loyalty VIP register for ${name}`);
  };

  const handleExportEmails = async () => {
    const optInList = loyaltyMembers.filter(m => m.opt_in_promotions && Boolean(m.email && m.email.trim()));
    if (optInList.length === 0) {
      triggerNotification('No opt-in VIP email addresses found!');
      return;
    }
    const emailStr = optInList.map(m => `"${m.name}" <${m.email}>`).join(', ');
    const copied = await copyTextWithFallback(emailStr);
    if (copied) {
      addLog(`Copied ${optInList.length} promotional club emails for newsletter broadcast.`);
      triggerNotification(`Copied ${optInList.length} opt-in VIP emails to clipboard`);
    } else {
      triggerNotification('Clipboard access blocked — use Export CSV to download member contacts.');
    }
  };

  const handleExportPhones = async () => {
    const optInPhones = loyaltyMembers.filter(m => m.opt_in_promotions && Boolean(m.phone && m.phone.trim()));
    if (optInPhones.length === 0) {
      triggerNotification('No opt-in VIP phone numbers found!');
      return;
    }
    const phoneStr = optInPhones.map(m => m.phone.trim()).join(', ');
    const copied = await copyTextWithFallback(phoneStr);
    if (copied) {
      addLog(`Copied ${optInPhones.length} opt-in VIP phone numbers.`);
      triggerNotification(`Copied ${optInPhones.length} opt-in VIP phone numbers`);
    } else {
      triggerNotification('Clipboard access blocked — use Export CSV to download member contacts.');
    }
  };

  const handleExportCsv = () => {
    if (loyaltyMembers.length === 0) {
      triggerNotification('No VIP members to export yet.');
      return;
    }
    const sanitizeCsvCell = (raw: unknown): string => {
      let str = String(raw ?? '').replace(/\r?\n/g, ' ').trim();
      if (/^[=+\-@\t\r]/.test(str)) {
        str = `'${str}`;
      }
      return `"${str.replace(/"/g, '""')}"`;
    };
    const headers = [
      'Name',
      'Email',
      'Phone',
      'City',
      'State',
      'Country',
      'OptIn',
      'Scans',
      'Points',
      'VoucherCode',
      'JoinedDate',
    ];
    const rows = loyaltyMembers.map((m) =>
      [
        m.name,
        m.email,
        m.phone,
        m.city,
        m.state,
        m.country,
        m.opt_in_promotions ? 'Yes' : 'No',
        m.scans_count || 1,
        m.points || 0,
        buildVipVoucherCode(m.name, m.pin, vipOfferConfig.welcomeDiscountPct),
        formatMemberJoinDate(m.created_at),
      ]
        .map(sanitizeCsvCell)
        .join(',')
    );
    const csvContent = [headers.join(','), ...rows].join('\n');
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    const bandSlug = (activeBandName || 'band').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'band';
    link.href = url;
    link.download = `${bandSlug}-vip-roster.csv`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
    addLog(`Exported ${loyaltyMembers.length} VIP members to CSV.`);
    triggerNotification(`Exported ${loyaltyMembers.length} VIP members to CSV`);
  };

  const handleDownloadTableTent = async () => {
    const svgEl = qrBannerRef.current?.querySelector('svg');
    if (!svgEl) {
      triggerNotification('QR code preview is not ready yet.');
      return;
    }
    setIsExportingTent(true);
    try {
      const svgData = new XMLSerializer().serializeToString(svgEl);
      const svgBlob = new Blob([svgData], { type: 'image/svg+xml;charset=utf-8' });
      const svgUrl = URL.createObjectURL(svgBlob);

      const qrImg = await new Promise<HTMLImageElement>((resolve, reject) => {
        const img = new Image();
        img.onload = () => resolve(img);
        img.onerror = (err) => reject(err);
        img.src = svgUrl;
      });

      const canvas = document.createElement('canvas');
      canvas.width = 1000;
      canvas.height = 1400;
      const ctx = canvas.getContext('2d');
      if (!ctx) throw new Error('Canvas unsupported');

      // Dark obsidian card
      ctx.fillStyle = '#090a0f';
      ctx.fillRect(0, 0, canvas.width, canvas.height);

      // Outer border & top accent bar
      ctx.strokeStyle = '#6d28d9';
      ctx.lineWidth = 8;
      ctx.strokeRect(36, 36, canvas.width - 72, canvas.height - 72);

      const accentGrad = ctx.createLinearGradient(80, 0, canvas.width - 80, 0);
      accentGrad.addColorStop(0, '#8b5cf6');
      accentGrad.addColorStop(0.5, '#10b981');
      accentGrad.addColorStop(1, '#8b5cf6');
      ctx.fillStyle = accentGrad;
      ctx.fillRect(80, 80, canvas.width - 160, 8);

      // Band header
      ctx.textAlign = 'center';
      ctx.fillStyle = '#a78bfa';
      ctx.font = 'bold 28px monospace';
      ctx.fillText('OFFICIAL MERCH TABLE VIP CLUB', canvas.width / 2, 160);

      ctx.fillStyle = '#ffffff';
      ctx.font = '900 56px sans-serif';
      ctx.fillText((activeBandName || 'BAND').toUpperCase().slice(0, 26), canvas.width / 2, 240);

      // Dynamic discount headline
      ctx.fillStyle = '#10b981';
      ctx.font = 'bold 42px monospace';
      ctx.fillText(
        `SCAN FOR ${vipOfferConfig.welcomeDiscountPct}% OFF TONIGHT`,
        canvas.width / 2,
        325
      );
      ctx.fillStyle = '#d4d4d8';
      ctx.font = '26px sans-serif';
      ctx.fillText(
        `Plus ${vipOfferConfig.lifetimeDiscountPct}% Lifetime VIP Discount on Future Tour Dates`,
        canvas.width / 2,
        378
      );

      // White QR card backing
      const qrBoxSize = 560;
      const qrBoxX = (canvas.width - qrBoxSize) / 2;
      const qrBoxY = 445;
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(qrBoxX, qrBoxY, qrBoxSize, qrBoxSize);
      ctx.drawImage(qrImg, qrBoxX + 36, qrBoxY + 36, qrBoxSize - 72, qrBoxSize - 72);
      URL.revokeObjectURL(svgUrl);

      // Instructions footer
      ctx.fillStyle = '#c4b5fd';
      ctx.font = 'bold 30px monospace';
      ctx.fillText('POINT CAMERA TO JOIN IN 30 SECONDS', canvas.width / 2, 1085);

      ctx.fillStyle = '#a1a1aa';
      ctx.font = '24px monospace';
      ctx.fillText('SHOW YOUR PASS AT THE MERCH COUNTER TO REDEEM', canvas.width / 2, 1140);

      ctx.fillStyle = '#52525b';
      ctx.font = '20px monospace';
      ctx.fillText(vipKioskUrl.slice(0, 74), canvas.width / 2, 1280);

      const pngUrl = canvas.toDataURL('image/png');
      const link = document.createElement('a');
      const bandSlug = (activeBandName || 'band').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'band';
      link.href = pngUrl;
      link.download = `${bandSlug}-vip-table-tent.png`;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);

      addLog(`Downloaded printable VIP table tent PNG for ${activeBandName}`);
      triggerNotification('Downloaded printable VIP table tent PNG');
    } catch (err) {
      console.error('Table tent export failed:', err);
      triggerNotification('Unable to render table tent PNG in this browser.');
    } finally {
      setIsExportingTent(false);
    }
  };

  const handleSimulateTicketScan = async (memberIdOrCode: string) => {
    if (!memberIdOrCode) {
      triggerNotification('Please select a loyalty member or enter coupon code.');
      return;
    }
    
    // Check direct id/phone first, then strict voucher verification (VIP<pct>-NAME-PIN / QUIZ50-*)
    let matched = loyaltyMembers.find(m => m.id === memberIdOrCode || m.phone === memberIdOrCode.replace(/\D/g, ''));
    if (!matched) {
      const check = verifyVipVoucherCode(memberIdOrCode, loyaltyMembers, activeBandId);
      if (check.matched && check.member) {
        matched = check.member;
      }
    }

    if (!matched) {
      triggerNotification('TICKET SCAN ERROR: Profile lookup mismatch.');
      return;
    }

    // Success check-in! Let's update scans count & points
    const nextScans = (matched.scans_count || 1) + 1;
    const nextPoints = (matched.points || 150) + 100; // scan bonus is +100 points!

    const updated: LoyaltyMember = {
      ...matched,
      scans_count: nextScans,
      points: nextPoints
    };

    setLoyaltyMembers(prev => prev.map(m => m.id === matched!.id ? updated : m));
    setScannedSuccessOverlay(updated);
    triggerNotification(`FOH Scanner validated ticket for ${matched.name}!`);
    addLog(`FOH Ticket validated for ${matched.name}. XP: ${nextPoints}, Gigs: ${nextScans}`);

    // Update database with offline fallback
    const supabase = getSupabase();
    let syncedRemote = false;
    if (supabase && navigator.onLine) {
      try {
        const { error } = await supabase.from('loyalty_members').update({
          scans_count: nextScans,
          points: nextPoints
        }).eq('id', matched.id);
        if (!error) {
          syncedRemote = true;
        }
      } catch (e) {
        console.error('Failed to sync ticket validation checkpoint:', e);
      }
    }
    if (!syncedRemote) {
      enqueueOfflineAction({
        id: `vip_scan_${matched.id}_${Date.now()}`,
        table: 'loyalty_members',
        action: 'update',
        payload: { scans_count: nextScans, points: nextPoints },
        eqFilters: [{ column: 'id', value: matched.id }],
        timestamp: new Date().toISOString(),
      });
    }
  };

  // Filter list
  const filteredMembers = loyaltyMembers.filter(m => {
    const query = loyaltySearch.toLowerCase();
    return (
      m.name.toLowerCase().includes(query) ||
      m.phone.includes(query) ||
      m.email.toLowerCase().includes(query) ||
      m.city.toLowerCase().includes(query)
    );
  });

  return (
    <div className="p-4 md:p-6 max-w-4xl mx-auto space-y-6 text-left">
      
      {/* HUB HEADER */}
      {subTabMode === 'all' ? (
        <div className="relative border-b border-zinc-900 pb-3 pt-4 md:pt-12 md:pb-10 flex flex-col items-center justify-center text-center sticky top-0 z-40 gap-2 bg-[#0c0e12]/95 backdrop-blur-md">
          {/* Centered Title Lockup */}
          <div className="flex flex-col items-center text-center max-w-2xl mx-auto gap-2">
            <motion.div
              initial={{ opacity: 0, y: -10 }}
              animate={{ opacity: 1, y: 0 }}
              className="flex flex-col items-center"
            >
              <motion.h1 
                animate={{ 
                  textShadow: [
                    '0 0 12px rgba(0, 255, 204, 0.4), 0 0 25px rgba(0, 255, 204, 0.2), 0 0 50px rgba(0, 255, 204, 0.1)',
                    '0 0 24px rgba(0, 255, 204, 0.9), 0 0 45px rgba(0, 255, 204, 0.6), 0 0 80px rgba(0, 255, 204, 0.35)',
                    '0 0 12px rgba(0, 255, 204, 0.4), 0 0 25px rgba(0, 255, 204, 0.2), 0 0 50px rgba(0, 255, 204, 0.1)'
                  ] 
                }}
                transition={{
                  duration: 2.2,
                  repeat: Infinity,
                  ease: "easeInOut"
                }}
                className="text-3xl md:text-5xl font-display font-medium tracking-tight text-white uppercase text-center select-text leading-none"
                style={{
                  letterSpacing: '0.1em',
                  fontWeight: 950,
                  fontSize: '26px',
                  marginLeft: '0px',
                  marginTop: '0px'
                }}
              >
                Fan Alliance & Distro Hub
              </motion.h1>
            </motion.div>
            <p 
              className="text-xs md:text-sm text-zinc-400 font-mono tracking-wide max-w-xl leading-relaxed text-center"
              style={{ marginTop: '-4px', fontSize: '11px' }}
            >
              {activeSubTab === 'distro' 
                ? 'Establish direct fan merchandise pipelines and secure follow networks. Post band updates, customize storefront layouts, manage staged items, and connect with your local follower base.' 
                : activeSubTab === 'loyalty' 
                  ? 'A centralized fan rewards console. Track repeat attendee history, distribute exclusive merch discount codes, manage fan-tier list profiles, and issue early ticket presale access links.' 
                  : activeSubTab === 'street_team'
                    ? 'Post funded street team flyer runs, review 3-checkpoint timestamped photo proof, and release direct 92.23% Stripe Connect payouts to local runners.'
                    : 'Generate customized promotional flyers, custom art with customizable text positions, choose upcoming gig alert schedules, overlay theme-vibe filter masks, generate live companion QR scan widgets, and launch outreach campaigns.'
              }
            </p>
          </div>

          {/* Action Button positioned under the header text, centered */}
          {activeSubTab === 'loyalty' && (
            <div className="flex flex-wrap justify-center gap-2 z-20 mt-2">
              <button
                type="button"
                onClick={handleExportEmails}
                className="bg-purple-600 hover:bg-purple-500 text-white text-xs font-mono font-bold py-2 px-3.5 rounded-xl transition duration-150 uppercase tracking-wider flex items-center gap-2 cursor-pointer min-h-[38px] shadow-[0_0_20px_rgba(147,51,234,0.15)] active:scale-95"
              >
                <Mail className="w-3.5 h-3.5" />
                Copy Emails
              </button>
              <button
                type="button"
                onClick={handleExportPhones}
                className="bg-zinc-900 hover:bg-zinc-800 border border-purple-500/30 text-purple-200 text-xs font-mono font-bold py-2 px-3.5 rounded-xl transition duration-150 uppercase tracking-wider flex items-center gap-2 cursor-pointer min-h-[38px] active:scale-95"
              >
                <Phone className="w-3.5 h-3.5" />
                Copy Phones
              </button>
              <button
                type="button"
                onClick={handleExportCsv}
                className="bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/35 text-emerald-300 text-xs font-mono font-bold py-2 px-3.5 rounded-xl transition duration-150 uppercase tracking-wider flex items-center gap-2 cursor-pointer min-h-[38px] active:scale-95"
              >
                <FileSpreadsheet className="w-3.5 h-3.5" />
                Export CSV
              </button>
            </div>
          )}
        </div>
      ) : activeSubTab === 'loyalty' ? (
        <div className="flex flex-wrap gap-2.5 z-20 mb-4 bg-zinc-950/60 p-3 rounded-xl border border-zinc-800/80 items-center justify-between">
          <span className="text-[11px] font-mono text-zinc-400 uppercase tracking-wider flex items-center gap-1.5">
            <Copy className="w-3.5 h-3.5 text-purple-400" />
            Roster Exports
          </span>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleExportEmails}
              className="bg-purple-600 hover:bg-purple-500 text-white text-[10px] font-mono font-bold py-2 px-3 rounded-lg transition duration-150 uppercase tracking-wider flex items-center gap-1.5 cursor-pointer min-h-[36px] active:scale-95"
            >
              <Mail className="w-3 h-3" />
              Copy Emails
            </button>
            <button
              type="button"
              onClick={handleExportPhones}
              className="bg-zinc-900 hover:bg-zinc-800 border border-purple-500/30 text-purple-200 text-[10px] font-mono font-bold py-2 px-3 rounded-lg transition duration-150 uppercase tracking-wider flex items-center gap-1.5 cursor-pointer min-h-[36px] active:scale-95"
            >
              <Phone className="w-3 h-3" />
              Copy Phones
            </button>
            <button
              type="button"
              onClick={handleExportCsv}
              className="bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/35 text-emerald-300 text-[10px] font-mono font-bold py-2 px-3 rounded-lg transition duration-150 uppercase tracking-wider flex items-center gap-1.5 cursor-pointer min-h-[36px] active:scale-95"
            >
              <FileSpreadsheet className="w-3 h-3" />
              Export CSV
            </button>
          </div>
        </div>
      ) : null}

      {/* SUB-TABS INTERACTION SELECTOR */}
      {subTabMode === 'all' && (
        <div className="flex border border-zinc-850 p-1 bg-zinc-950/80 rounded-2xl gap-1 flex-wrap md:flex-nowrap">
          <button
            onClick={() => setActiveSubTab('distro')}
            className={`flex-1 flex items-center justify-center gap-2 py-3 px-4 rounded-xl text-xs font-mono font-bold uppercase transition-all cursor-pointer ${
              activeSubTab === 'distro' 
                ? 'bg-[#102421] text-[#39ff14] border border-[#39ff14]/30 font-black shadow-[0_0_15px_rgba(57,255,20,0.1)]' 
                : 'text-zinc-400 hover:text-white hover:bg-zinc-900/30'
            }`}
          >
            <ShoppingBag className="w-4 h-4 text-[#39ff14]" />
            Band Distro & Follow Network
          </button>
          <button
            onClick={() => setActiveSubTab('stories')}
            className={`flex-1 flex items-center justify-center gap-2 py-3 px-4 rounded-xl text-xs font-mono font-bold uppercase transition-all cursor-pointer ${
              activeSubTab === 'stories' 
                ? 'bg-[#161a24] text-[#00ffcc] border border-[#00ffcc]/30' 
                : 'text-zinc-400 hover:text-white hover:bg-zinc-900/30'
            }`}
          >
            <ImageIcon className="w-4 h-4" />
            Social Story Creator
          </button>
          <button
            onClick={() => setActiveSubTab('loyalty')}
            className={`flex-1 flex items-center justify-center gap-2 py-3 px-4 rounded-xl text-xs font-mono font-bold uppercase transition-all cursor-pointer ${
              activeSubTab === 'loyalty' 
                ? 'bg-[#1c122e] text-purple-300 border border-purple-900/50' 
                : 'text-zinc-400 hover:text-white hover:bg-zinc-900/30'
            }`}
          >
            <QrCode className="w-4 h-4 text-purple-400" />
            VIP Loyalty Club & Kiosk
          </button>
          <button
            onClick={() => setActiveSubTab('street_team')}
            className={`flex-1 flex items-center justify-center gap-2 py-3 px-4 rounded-xl text-xs font-mono font-bold uppercase transition-all cursor-pointer ${
              activeSubTab === 'street_team' 
                ? 'bg-[#18181b] text-[#00ffcc] border border-[#00ffcc]/40 font-black' 
                : 'text-zinc-400 hover:text-white hover:bg-zinc-900/30'
            }`}
          >
            <MapPin className="w-4 h-4 text-[#00ffcc]" />
            Street Team
          </button>
        </div>
      )}

      {/* TAB RENDERING BRANCH */}
      {activeSubTab === 'distro' ? (
        <div className="space-y-4 animate-fadeIn" id="distro-subtab-container">
          <DevBandDistroDeck 
            inventory={inventory}
            triggerNotification={triggerNotification}
            onNavigateToTab={onNavigateToTab}
            stagedDistroItems={stagedDistroItems}
            setStagedDistroItems={setStagedDistroItems}
          />
        </div>
      ) : activeSubTab === 'stories' ? (
        <div className="space-y-8" id="stories-subtab-container">
          
          {/* SECTION 1: HERO SMARTPHONE STORY PREVIEW (CENTERED HERO STAGE) */}
          <div className="bg-[#12141c]/30 border border-zinc-850 rounded-[28px] p-6 lg:p-8 flex flex-col items-center justify-center relative overflow-hidden" id="story-hero-stage">
            {/* Subtle decorative background laser/glow line */}
            <div className="absolute top-0 left-1/2 -translate-x-1/2 w-48 h-[2px] bg-gradient-to-r from-transparent via-[#00ffcc]/30 to-transparent" />
            
            <div className="flex items-center gap-1.5 mb-2 select-none">
              <Smartphone className="w-4 h-4 text-teal-400" />
              <span className="text-[10px] uppercase text-[#00ffcc] font-mono tracking-widest font-black">
                LIVE DIGITAL PREVIEW PROMO STAGE
              </span>
            </div>

            {/* QUICK CAMPAIGN & FORMAT SELECTOR TABS ALIGNED TO HERO ZONE */}
            <div className="flex flex-col sm:flex-row gap-3 mb-6 z-10 w-full max-w-2xl items-center justify-center" id="quick-promo-bar">
              {/* Campaign Type Selectors */}
              <div className="flex bg-zinc-950 rounded-xl p-1 border border-zinc-850 w-full sm:w-auto gap-0.5">
                {[
                  { id: 'merch', label: '👕 Merch' },
                  { id: 'shows', label: '🎟️ Gig Alert' },
                  { id: 'custom', label: '🎨 Custom Flyer' }
                ].map((mode, idx) => (
                  <button
                    key={`${mode.id}-${idx}`}
                    type="button"
                    onClick={() => {
                      setPromoType(mode.id as any);
                    }}
                    className={`flex-1 sm:flex-initial text-[10px] font-mono uppercase px-3.5 py-1.5 rounded-lg transition-all font-black cursor-pointer ${
                      promoType === mode.id ? 'bg-[#00ffcc] text-black shadow-[0_0_15px_rgba(0,255,204,0.3)]' : 'text-zinc-400 hover:text-white hover:bg-zinc-900/30'
                    }`}
                  >
                    {mode.label}
                  </button>
                ))}
              </div>

              {/* Aspect Ratio Format Selectors */}
              <div className="flex bg-zinc-950 rounded-xl p-1 border border-zinc-850 w-full sm:w-auto gap-0.5">
                {[
                  { id: 'story', label: '📱 Story (9:16)' },
                  { id: 'feed', label: '🔳 Post (1:1)' },
                  { id: 'landscape', label: '🗺️ Wide (16:9)' }
                ].map((format, idx) => (
                  <button
                    key={`${format.id}-${idx}`}
                    type="button"
                    onClick={() => setStoryFormat(format.id as any)}
                    className={`flex-1 sm:flex-initial text-[10px] font-mono uppercase px-3 py-1.5 rounded-lg transition-all font-black cursor-pointer ${
                      storyFormat === format.id ? 'bg-purple-600 text-white shadow-md' : 'text-zinc-500 hover:text-white hover:bg-zinc-900/30'
                    }`}
                  >
                    {format.label}
                  </button>
                ))}
              </div>
            </div>

            {/* DYNAMIC CARD HOLDER FRAME */}
            <div className="relative p-1 rounded-[42px] bg-gradient-to-b from-zinc-800 via-zinc-900 to-black shadow-2xl transition-all duration-300">
              <div 
                id="instagram-story-canvas"
                className="relative overflow-hidden flex flex-col justify-between p-6 select-none transition-all duration-300"
                style={{
                  backgroundImage: bgType === 'image' && bgImage ? `url(${bgImage})` : 'none',
                  backgroundPosition: 'center',
                  backgroundSize: 'cover',
                  width: storyFormat === 'story' ? '280px' : storyFormat === 'feed' ? '290px' : '350px',
                  height: storyFormat === 'story' ? '498px' : storyFormat === 'feed' ? '290px' : '197px',
                  borderRadius: storyFormat === 'story' ? '38px' : storyFormat === 'feed' ? '24px' : '16px',
                }}
              >
                {/* Grid or custom gradient treatment */}
                {bgType === 'gradient' && (
                  <div className={`absolute inset-0 bg-gradient-to-b ${gradients[activeGradient]} z-0`} />
                )}

                {/* Color Overlay Filter Mask Layers */}
                {colorFilter !== 'none' && (
                  <div 
                    className={`absolute inset-0 z-5 pointer-events-none ${
                      colorFilter === 'toxic-acid' ? 'bg-yellow-400/30 mix-blend-color-burn' :
                      colorFilter === 'crimson' ? 'bg-red-700/40 mix-blend-multiply' :
                      colorFilter === 'cyberpunk' ? 'bg-gradient-to-tr from-cyan-400/30 via-purple-500/20 to-pink-500/35 mix-blend-color-dodge' :
                      colorFilter === 'monochrome' ? 'bg-white/10 backdrop-grayscale backdrop-contrast-125' :
                      colorFilter === 'sepia' ? 'bg-[#704214]/20 backdrop-sepia backdrop-brightness-95 backdrop-saturate-125' :
                      ''
                    }`} 
                  />
                )}

                {/* Ambient vignette background shadow overlay */}
                <div className="absolute inset-0 bg-gradient-to-b from-black/50 via-transparent to-black/85 z-4" />

                {/* Content Layer (z-10) */}
                <div className={`relative z-10 flex flex-col justify-between h-full text-center ${
                  storyFormat === 'landscape' ? 'py-1.5 px-1' : 'py-3 px-2'
                }`}>
                  
                  {/* Top Headline Banner (Compressed on short layouts) */}
                  <div className={`bg-black/60 border border-white/10 rounded-2xl backdrop-blur-md ${
                    storyFormat === 'landscape' ? 'p-1.5' : 'p-2.5'
                  }`}>
                    <span className={`font-mono uppercase tracking-widest text-[#00ffcc] font-bold block ${
                      storyFormat === 'landscape' ? 'text-[8.5px]' : 'text-[10px]'
                    }`}>
                      {headline}
                    </span>
                  </div>

                  {/* PROMO TYPE: MERCHANDISE */}
                  {promoType === 'merch' && (
                    selectedItem ? (
                      <div className={`space-y-3 ${storyFormat === 'landscape' ? 'flex items-center gap-4 text-left my-auto' : ''}`}>
                        <div className={`relative mx-auto rounded-[24px] overflow-hidden border-[3px] border-white/30 shadow-[0_20px_50px_rgba(0,0,0,0.6)] bg-black flex items-center justify-center shrink-0 ${
                          storyFormat === 'landscape' ? 'w-20 h-20 rounded-xl border-2' : storyFormat === 'feed' ? 'w-24 h-24' : 'w-42 h-42'
                        }`}>
                          <img 
                            src={selectedItem.image_url} 
                            className="w-full h-full object-cover scale-105" 
                            alt={selectedItem.name} 
                            referrerPolicy="no-referrer"
                          />
                          
                          {stickerType !== 'NONE' && (
                            <div className={`absolute top-1.5 right-1.5 px-2 py-0.5 text-[8px] font-mono font-black uppercase rounded shadow-lg backdrop-blur-sm ${
                              stickerType === 'LOW_STOCK' ? 'bg-red-500/90 text-white' : 
                              stickerType === 'TOUR_ONLY' ? 'bg-yellow-500/90 text-black' : 
                              'bg-[#00ffcc]/90 text-black'
                            }`}>
                              {stickerType === 'LOW_STOCK' ? 'LOW' : stickerType === 'TOUR_ONLY' ? 'TOUR' : 'LAST'}
                            </div>
                          )}
                        </div>

                        <div className="space-y-1.5 flex-1">
                          <h2 className={`font-display font-black text-white uppercase tracking-tight leading-none mix-blend-overlay text-shadow-sm line-clamp-2 ${
                            storyFormat === 'landscape' ? 'text-xs text-left' : storyFormat === 'feed' ? 'text-sm' : 'text-xl'
                          }`}>
                            {selectedItem.name}
                          </h2>
                          
                          <div className={`flex items-center gap-2 ${storyFormat === 'landscape' ? 'justify-start' : 'justify-center flex-wrap'}`}>
                             <span className="inline-block bg-white text-black font-mono font-black text-[10px] sm:text-xs px-2.5 py-1 rounded-full shadow-lg">
                               {customPrice}
                             </span>
                             {linkSticker && (
                               <div className="bg-zinc-100/95 text-blue-600 font-sans font-bold text-[8px] px-2 py-0.5 rounded-full flex items-center gap-0.5 shadow-xl uppercase">
                                 🔗 tap shop
                               </div>
                             )}
                          </div>
                        </div>
                      </div>
                    ) : (
                      <div className="text-zinc-500 font-mono text-xs my-auto">No items in stock. Add items to inventory.</div>
                    )
                  )}

                  {/* PROMO TYPE: SHOW / TOUR DATES */}
                  {promoType === 'shows' && (
                    selectedShow ? (
                      <div className={`my-auto space-y-2.5 ${storyFormat === 'landscape' ? 'grid grid-cols-2 gap-4 text-left items-center' : ''}`}>
                        <div className="space-y-1.5">
                          {showBadge !== 'NONE' && (
                            <span className={`inline-block text-[8px] font-mono font-black tracking-wider px-2 py-0.5 rounded-md ${
                              showBadge === 'SOLD_OUT' ? 'bg-red-500 text-white' :
                              showBadge === 'TONIGHT' ? 'bg-green-500 text-black' :
                              showBadge === 'LOW_TICKETS' ? 'bg-orange-500 text-white' :
                              'bg-yellow-400 text-black'
                            }`}>
                              {showBadge === 'SELLING_FAST' ? '🔥 SELLING FAST' :
                               showBadge === 'LOW_TICKETS' ? '🚨 LOW TICKETS' :
                               showBadge === 'TONIGHT' ? '⚡ TONIGHT' :
                               showBadge === 'SOLD_OUT' ? '❌ SOLD OUT' : ''}
                            </span>
                          )}
                          
                          <div className="text-zinc-400 font-mono text-[9px] uppercase tracking-wider block">{selectedShow.date}</div>
                          
                          <h2 className={`font-display font-black text-white uppercase tracking-tight leading-none ${
                            storyFormat === 'landscape' ? 'text-sm' : storyFormat === 'feed' ? 'text-base' : 'text-xl'
                          }`}>
                            {selectedShow.city ? selectedShow.city.toUpperCase() : 'TBA'}
                          </h2>
                          
                          <p className="text-[10px] font-mono text-teal-400 font-bold uppercase truncate">{selectedShow.venue_name}</p>
                          {selectedShow.support_artists && storyFormat !== 'landscape' && (
                            <p className="text-[8.5px] text-zinc-500 font-sans truncate">w/ {selectedShow.support_artists}</p>
                          )}
                        </div>

                        <div className="space-y-2 text-center flex flex-col items-center">
                          <div className="bg-black/40 border border-white/5 py-1 px-3 rounded-lg max-w-[150px] mx-auto backdrop-blur-sm">
                            <span className="text-[7.5px] text-zinc-500 font-mono block uppercase">ENTRY TICKET</span>
                            <span className="text-xs font-mono font-black text-white block">{showTicketPrice}</span>
                          </div>

                          {linkSticker && (
                            <div className="bg-yellow-400 text-black font-sans font-extrabold text-[8px] px-3 py-1 rounded-full flex items-center justify-center gap-0.5 shadow-lg uppercase tracking-wider w-max">
                              🎟️ GET TICKETS
                            </div>
                          )}
                        </div>
                      </div>
                    ) : (
                      <div className="text-zinc-500 font-mono text-xs my-auto">No shows listed in active tour roster.</div>
                    )
                  )}

                  {/* PROMO TYPE: CUSTOM ART / BAND PHOTOS */}
                  {promoType === 'custom' && (
                    <div className="flex-1 flex flex-col justify-between py-4" id="custom-photo-text-container">
                      {textPosition === 'top' && (
                        <div className="space-y-1.5 mt-2">
                          {renderCustomTextLines()}
                        </div>
                      )}

                      {textPosition === 'middle' && (
                        <div className="space-y-1.5 my-auto">
                          {renderCustomTextLines()}
                        </div>
                      )}

                      {textPosition === 'bottom' && (
                        <div className="space-y-1.5 mb-2">
                          {renderCustomTextLines()}
                        </div>
                      )}

                      {textPosition === 'split' && (
                        <div className="flex-1 flex flex-col justify-between py-2">
                          <div style={getCustomLineStyle()} className={getCustomLineClass()}>
                            {line1CustomText}
                          </div>
                          <div style={getCustomLineStyle()} className={`${getCustomLineClass()} px-1`}>
                            {line2CustomText}
                          </div>
                          <div style={getCustomLineStyle()} className={getCustomLineClass()}>
                            {line3CustomText}
                          </div>
                        </div>
                      )}

                      {textPosition !== 'split' && <div />}
                    </div>
                  )}

                  {/* QR Code Graphic element overlayed */}
                  {showQrOverlay && (
                    <div className={`absolute ${
                      qrOverlayPosition === 'bottom-right' ? 'bottom-2 right-2' :
                      qrOverlayPosition === 'bottom-left' ? 'bottom-2 left-2' :
                      'bottom-4 left-1/2 -translate-x-1/2'
                    } z-20 bg-white p-1 rounded-lg border border-black/20 shadow-md`}>
                      <QRCode 
                        value={qrOverlayUrl || vipKioskUrl} 
                        size={storyFormat === 'landscape' ? Math.min(30, qrOverlayScale) : qrOverlayScale} 
                        bgColor="#ffffff" 
                        fgColor="#000000" 
                      />
                    </div>
                  )}

                  {/* Footer call to action */}
                  <div className="space-y-1">
                    <div className="w-10 h-0.5 bg-teal-400 mx-auto" />
                    <p className={`font-mono uppercase tracking-widest text-white/90 font-black ${
                      storyFormat === 'landscape' ? 'text-[7.5px]' : 'text-[9px]'
                    }`}>
                      {bottomCallToAction}
                    </p>
                  </div>

                </div>
              </div>
            </div>

            {/* Bottom Panel Export button action trigger */}
            <div className="mt-6 flex justify-center z-10 w-full">
              <button
                type="button"
                onClick={handleExport}
                className="bg-[#00ffcc] hover:bg-teal-400 text-black text-xs font-mono font-bold py-2.5 px-6 rounded-full transition duration-150 uppercase tracking-widest flex items-center gap-2 cursor-pointer h-10 shadow-[0_0_20px_rgba(0,255,204,0.3)] hover:shadow-[0_0_25px_rgba(0,255,204,0.55)] active:scale-[0.98] outline-none"
              >
                <Download className="w-4 h-4 stroke-[2.5]" />
                Export Story to device
              </button>
            </div>

          </div>

          {/* SECTION 2: GRAPHICAL EDIT CONTROLS */}
          <div className="bg-[#12141c]/50 border border-[#00ffcc]/35 shadow-[0_0_15px_rgba(0,255,204,0.05)] rounded-[24px] p-4 md:p-5 space-y-4" id="story-creative-controls-card">
            <h3 className="text-sm font-mono font-bold text-white uppercase tracking-wider flex items-center gap-2 pb-2.5 border-b border-zinc-900">
              <Palette className="w-4 h-4 text-[#00ffcc]" /> 1. Social Creative Panel
            </h3>

            {/* SEGMENTED FORM FIELDS DEPENDING ON PROMO TYPE */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">

              {/* 1.1 MERCHANDISE ACTIVE FORM */}
              {promoType === 'merch' && (
                <>
                  {/* Product selector dropdown */}
                  <div className="space-y-1">
                    <label className="text-[10px] uppercase text-zinc-400 font-mono tracking-wider block font-bold">🎯 Merch Relic to Highlight</label>
                    <select
                      value={selectedItem ? selectedItem.id : ''}
                      onChange={(e) => {
                        const item = inventory.find(i => i.id === e.target.value);
                        if (item) setSelectedItem(item);
                      }}
                      className="w-full bg-zinc-950 p-2.5 border border-[#00ffcc]/35 hover:border-[#00ffcc]/60 focus:border-[#00ffcc] rounded-xl text-xs text-white focus:outline-none focus:ring-1 focus:ring-[#00ffcc]/25 font-mono transition-all"
                    >
                      {inventory.map((item, idx) => (
                        <option key={`${item.id}-${idx}`} value={item.id}>
                          {item?.name} (${item.price} ea) • Stock: {item.van_stock}
                        </option>
                      ))}
                    </select>
                  </div>

                  {/* Price control */}
                  <div className="space-y-1">
                    <label className="text-[10px] uppercase text-zinc-400 font-mono tracking-wider block font-bold">💰 Promotional Tagged Price</label>
                    <input 
                      type="text"
                      value={customPrice}
                      onChange={(e) => setCustomPrice(e.target.value)}
                      placeholder="e.g. $25.00"
                      className="w-full bg-zinc-950 p-2.5 border border-[#00ffcc]/35 hover:border-[#00ffcc]/60 focus:border-[#00ffcc] rounded-xl text-xs text-white focus:outline-none focus:ring-1 focus:ring-[#00ffcc]/25 font-mono transition-all"
                    />
                  </div>

                  {/* Badges / Sticker Overlay styles */}
                  <div className="space-y-1 md:col-span-2">
                    <label className="text-[10px] uppercase text-zinc-400 font-mono tracking-wider block font-bold">🏷️ Dynamic Visual Badging Overlay</label>
                    <div className="grid grid-cols-4 gap-2">
                      {[
                        { id: 'LOW_STOCK', label: 'CRITICAL' },
                        { id: 'TOUR_ONLY', label: 'TOUR-ONLY' },
                        { id: 'LAST_CHANCE', label: 'CLOSING' },
                        { id: 'NONE', label: 'BLANK' }
                      ].map((item, idx) => (
                        <button
                          key={`${item.id}-${idx}`}
                          type="button"
                          onClick={() => setStickerType(item.id as any)}
                          className={`py-1.5 text-[9px] font-mono rounded-lg border text-center transition-all cursor-pointer ${
                            stickerType === item.id 
                              ? 'bg-[#00ffcc]/10 border-[#00ffcc] text-[#00ffcc]' 
                              : 'bg-zinc-950/60 border-zinc-850 text-zinc-400 hover:border-zinc-800'
                          }`}
                        >
                          <span>{item.label}</span>
                        </button>
                      ))}
                    </div>
                  </div>
                </>
              )}

              {/* 1.2 TOUR DATE ALERT ACTIVE FORM */}
              {promoType === 'shows' && (
                <>
                  {/* Show dropdown selector */}
                  <div className="space-y-1">
                    <label className="text-[10px] uppercase text-zinc-400 font-mono tracking-wider block font-bold">🗺️ Select Show from Schedule</label>
                    <select
                      value={selectedShow ? selectedShow.id : ''}
                      onChange={(e) => {
                        const showInst = activeShowsList.find(s => s.id === e.target.value);
                        if (showInst) setSelectedShow(showInst);
                      }}
                      className="w-full bg-zinc-950 p-2.5 border border-[#00ffcc]/35 hover:border-[#00ffcc]/60 focus:border-[#00ffcc] rounded-xl text-xs text-white focus:outline-none focus:ring-1 focus:ring-[#00ffcc]/25 font-mono transition-all"
                    >
                      {activeShowsList.map((s, sIdx) => (
                        <option key={`${s.id}-${sIdx}`} value={s.id}>
                          {s.city}, {s.state_province} • {s.venue_name} ({s.date})
                        </option>
                      ))}
                    </select>
                  </div>

                  {/* Show entrance ticket rates edit box */}
                  <div className="space-y-1">
                    <label className="text-[10px] uppercase text-zinc-400 font-mono tracking-wider block font-bold">🎫 Door / Online Ticket Price</label>
                    <input 
                      type="text"
                      value={showTicketPrice}
                      onChange={(e) => setShowTicketPrice(e.target.value)}
                      placeholder="e.g. $15 ADV / $20 DOS"
                      className="w-full bg-zinc-950 p-2.5 border border-[#00ffcc]/35 hover:border-[#00ffcc]/60 focus:border-[#00ffcc] rounded-xl text-xs text-white focus:outline-none focus:ring-1 focus:ring-[#00ffcc]/25 font-mono transition-all"
                    />
                  </div>

                  {/* Show badge alert tag */}
                  <div className="space-y-1 md:col-span-2">
                    <label className="text-[10px] uppercase text-zinc-400 font-mono tracking-wider block font-bold">🚨 Promotional Status Badge</label>
                    <div className="grid grid-cols-5 gap-2">
                      {[
                        { id: 'SELLING_FAST', label: 'SELLING FAST' },
                        { id: 'LOW_TICKETS', label: 'LOW TIX' },
                        { id: 'TONIGHT', label: 'TONIGHT' },
                        { id: 'SOLD_OUT', label: 'SOLD OUT' },
                        { id: 'NONE', label: 'BLANK' }
                      ].map((item, idx) => (
                        <button
                          key={`${item.id}-${idx}`}
                          type="button"
                          onClick={() => {
                            setShowBadge(item.id as any);
                          }}
                          className={`py-1.5 text-[9px] font-mono rounded-lg border text-center transition-all cursor-pointer ${
                            showBadge === item.id 
                              ? 'bg-purple-950/40 border-purple-500 text-purple-300' 
                              : 'bg-zinc-950/60 border-zinc-850 text-zinc-400 hover:border-zinc-800'
                          }`}
                        >
                          <span>{item.label}</span>
                        </button>
                      ))}
                    </div>
                  </div>
                </>
              )}

              {/* 1.3 CUSTOM BAND ART / PHOTO CREATIVE FORM WITH CUSTOM PLACEMENTS */}
              {promoType === 'custom' && (
                <>
                  {/* Custom Row 1 Input */}
                  <div className="space-y-1">
                    <label className="text-[10px] uppercase text-zinc-400 font-mono tracking-wider block font-bold">✏️ Headline Line 1</label>
                    <input 
                      type="text"
                      value={line1CustomText}
                      onChange={(e) => setLine1CustomText(e.target.value)}
                      placeholder="Headline or primary note"
                      className="w-full bg-zinc-950 p-2.5 border border-[#00ffcc]/35 hover:border-[#00ffcc]/60 focus:border-[#00ffcc] rounded-xl text-xs text-white focus:outline-none focus:ring-1 focus:ring-[#00ffcc]/25 font-mono transition-all"
                    />
                  </div>

                  {/* Custom Row 2 Input */}
                  <div className="space-y-1">
                    <label className="text-[10px] uppercase text-zinc-400 font-mono tracking-wider block font-bold">✏️ Supporting Line 2</label>
                    <input 
                      type="text"
                      value={line2CustomText}
                      onChange={(e) => setLine2CustomText(e.target.value)}
                      placeholder="Additional details..."
                      className="w-full bg-zinc-950 p-2.5 border border-[#00ffcc]/35 hover:border-[#00ffcc]/60 focus:border-[#00ffcc] rounded-xl text-xs text-white focus:outline-none focus:ring-1 focus:ring-[#00ffcc]/25 font-mono transition-all"
                    />
                  </div>

                  {/* Custom Row 3 Input */}
                  <div className="space-y-1">
                    <label className="text-[10px] uppercase text-zinc-400 font-mono tracking-wider block font-bold">✏️ Details / Footer Line 3</label>
                    <input 
                      type="text"
                      value={line3CustomText}
                      onChange={(e) => setLine3CustomText(e.target.value)}
                      placeholder="Dates, links, door instructions"
                      className="w-full bg-zinc-950 p-2.5 border border-[#00ffcc]/35 hover:border-[#00ffcc]/60 focus:border-[#00ffcc] rounded-xl text-xs text-white focus:outline-none focus:ring-1 focus:ring-[#00ffcc]/25 font-mono transition-all"
                    />
                  </div>

                  {/* Font Scale & Anchor Alignment */}
                  <div className="space-y-1">
                    <label className="text-[10px] uppercase text-zinc-400 font-mono tracking-wider block font-bold">📏 Text Font Size ({fontScale}px)</label>
                    <input 
                      type="range"
                      min="10"
                      max="32"
                      value={fontScale}
                      onChange={(e) => setFontScale(Number(e.target.value))}
                      className="w-full accent-[#00ffcc] py-1.5 cursor-pointer bg-transparent"
                    />
                  </div>

                  {/* Font Theme */}
                  <div className="space-y-1">
                    <label className="text-[10px] uppercase text-zinc-400 font-mono tracking-wider block font-bold">🔠 Typography Family Style</label>
                    <div className="grid grid-cols-5 gap-1.5">
                      {[
                        { id: 'sans', label: 'SANS' },
                        { id: 'mono', label: 'MONO' },
                        { id: 'serif', label: 'SERIF' },
                        { id: 'display', label: 'DISP' },
                        { id: 'heavy', label: 'HEAVY' }
                      ].map((item, idx) => (
                        <button
                          key={`${item.id}-${idx}`}
                          type="button"
                          onClick={() => setFontTheme(item.id as any)}
                          className={`py-1 text-[8px] font-mono rounded border text-center transition-all cursor-pointer ${
                            fontTheme === item.id 
                              ? 'bg-purple-950/40 border-purple-500 text-purple-300' 
                              : 'bg-zinc-950 border-zinc-850 text-zinc-500 hover:border-zinc-800'
                          }`}
                        >
                          <span>{item.label}</span>
                        </button>
                      ))}
                    </div>
                  </div>

                  {/* Horizontal Alignment */}
                  <div className="space-y-1">
                    <label className="text-[10px] uppercase text-zinc-400 font-mono tracking-wider block font-bold">↔️ Line Alignment</label>
                    <div className="grid grid-cols-3 gap-1.5">
                      {[
                        { id: 'left', label: 'LEFT' },
                        { id: 'center', label: 'CENTER' },
                        { id: 'right', label: 'RIGHT' }
                      ].map((item, idx) => (
                        <button
                          key={`${item.id}-${idx}`}
                          type="button"
                          onClick={() => setTextAlignment(item.id as any)}
                          className={`py-1.5 text-[8.5px] font-mono rounded border text-center transition-all cursor-pointer ${
                            textAlignment === item.id 
                              ? 'bg-emerald-950/30 border-emerald-500 text-emerald-400' 
                              : 'bg-zinc-950 border-zinc-850 text-zinc-500 hover:border-zinc-800'
                          }`}
                        >
                          <span>{item.label}</span>
                        </button>
                      ))}
                    </div>
                  </div>

                  {/* Text Placement Layout Row */}
                  <div className="space-y-1">
                    <label className="text-[10px] uppercase text-zinc-400 font-mono tracking-wider block font-bold">↕️ Text Placement Position</label>
                    <div className="grid grid-cols-4 gap-1.5">
                      {[
                        { id: 'top', label: 'TOP' },
                        { id: 'middle', label: 'MID' },
                        { id: 'bottom', label: 'BOT' },
                        { id: 'split', label: 'SPLIT' }
                      ].map((item, idx) => (
                        <button
                          key={`${item.id}-${idx}`}
                          type="button"
                          onClick={() => setTextPosition(item.id as any)}
                          className={`py-1 text-[8.5px] font-mono rounded border text-center transition-all cursor-pointer ${
                            textPosition === item.id 
                              ? 'bg-teal-950/30 border-teal-500 text-teal-400' 
                              : 'bg-zinc-950 border-zinc-850 text-zinc-500 hover:border-zinc-800'
                          }`}
                        >
                          <span>{item.label}</span>
                        </button>
                      ))}
                    </div>
                  </div>

                  {/* Inline Color Preset Options */}
                  <div className="space-y-1">
                    <label className="text-[10px] uppercase text-zinc-400 font-mono tracking-wider block font-bold">🎨 Color Theme Preset</label>
                    <div className="grid grid-cols-6 gap-1">
                      {[
                        { id: 'white', label: 'WHITE', bg: 'bg-white' },
                        { id: 'teal', label: 'TEAL', bg: 'bg-teal-400' },
                        { id: 'red', label: 'RED', bg: 'bg-red-550' },
                        { id: 'purple', label: 'PURPLE', bg: 'bg-purple-400' },
                        { id: 'yellow', label: 'YELLOW', bg: 'bg-yellow-400' },
                        { id: 'green', label: 'GREEN', bg: 'bg-emerald-400' }
                      ].map((item, idx) => (
                        <button
                          key={`${item.id}-${idx}`}
                          type="button"
                          onClick={() => setTextColor(item.id as any)}
                          className={`p-1 border rounded transition-all cursor-pointer flex flex-col items-center gap-1 ${
                            textColor === item.id ? 'border-[#00ffcc] bg-zinc-900/60' : 'border-zinc-850 hover:border-zinc-800'
                          }`}
                        >
                          <div className={`w-3.5 h-3.5 rounded-full ${item.bg}`} />
                          <span className="text-[7.5px] font-mono scale-90">{item.label}</span>
                        </button>
                      ))}
                    </div>
                  </div>

                  {/* Backdrop Shadow Styles */}
                  <div className="space-y-1">
                    <label className="text-[10px] uppercase text-zinc-400 font-mono tracking-wider block font-bold">🕶️ Text Outline & Shadow Effects</label>
                    <div className="grid grid-cols-4 gap-1.5">
                      {[
                        { id: 'none', label: 'PLAIN' },
                        { id: 'black-glow', label: 'GLOW' },
                        { id: 'block-shadow', label: 'BLOCK' },
                        { id: 'stencil', label: 'STROKE' }
                      ].map((item, idx) => (
                        <button
                          key={`${item.id}-${idx}`}
                          type="button"
                          onClick={() => setTextShadowStyle(item.id as any)}
                          className={`py-1 text-[8.5px] font-mono rounded border text-center transition-all cursor-pointer ${
                            textShadowStyle === item.id 
                              ? 'bg-[#00ffcc]/10 border-[#00ffcc] text-[#00ffcc]' 
                              : 'bg-zinc-950 border-zinc-850 text-zinc-500 hover:border-zinc-800'
                          }`}
                        >
                          <span>{item.label}</span>
                        </button>
                      ))}
                    </div>
                  </div>
                </>
              )}

              {/* Headline (Common to all modes) */}
              <div className="space-y-1">
                <label className="text-[10px] uppercase text-zinc-400 font-mono tracking-wider block font-bold">⚡ Catchy Top Banner Headline</label>
                <input 
                  type="text"
                  value={headline}
                  onChange={(e) => setHeadline(e.target.value)}
                  placeholder="e.g. TOUR EXCLUSIVE / LIMITED DROP"
                  className="w-full bg-zinc-950 p-2.5 border border-[#00ffcc]/35 hover:border-[#00ffcc]/60 focus:border-[#00ffcc] rounded-xl text-xs text-white focus:outline-none focus:ring-1 focus:ring-[#00ffcc]/25 font-mono transition-all"
                />
              </div>

              {/* Footer CTA (Common to all modes) */}
              <div className="space-y-1">
                <label className="text-[10px] uppercase text-zinc-400 font-mono tracking-wider block font-bold">📢 Bottom Call To Action Footer</label>
                <input 
                  type="text"
                  value={bottomCallToAction}
                  onChange={(e) => setBottomCallToAction(e.target.value)}
                  placeholder="e.g. GET IT AT THE BOOTH / CASH OR CARD"
                  className="w-full bg-zinc-950 p-2.5 border border-[#00ffcc]/35 hover:border-[#00ffcc]/60 focus:border-[#00ffcc] rounded-xl text-xs text-white focus:outline-none focus:ring-1 focus:ring-[#00ffcc]/25 font-mono transition-all"
                />
              </div>

              {/* STATIC/LIVE THEME DECORATIVE OVERLAY FILTERS */}
              <div className="space-y-1 md:col-span-2 pt-3 border-t border-zinc-850/80">
                <label className="text-[10px] uppercase text-zinc-400 font-mono tracking-wider block font-bold mb-2">🎭 Theme-Vibe Overlay Filters (Aesthetic Masks)</label>
                <div className="grid grid-cols-6 gap-2">
                  {[
                    { id: 'none', label: 'PLAIN', color: 'bg-zinc-900 border-zinc-700' },
                    { id: 'toxic-acid', label: 'ACID', color: 'bg-gradient-to-tr from-yellow-500 to-green-500' },
                    { id: 'crimson', label: 'BLOOD', color: 'bg-gradient-to-b from-red-950 to-red-800' },
                    { id: 'cyberpunk', label: 'NEON', color: 'bg-gradient-to-tr from-cyan-400/60 via-purple-500 to-pink-500' },
                    { id: 'monochrome', label: 'MONO', color: 'bg-white opacity-40' },
                    { id: 'sepia', label: 'SEPIA', color: 'bg-[#704214] opacity-50' }
                  ].map((item, idx) => (
                    <button
                      key={`${item.id}-${idx}`}
                      type="button"
                      onClick={() => {
                        setColorFilter(item.id as any);
                      }}
                      className={`p-2 border rounded-xl flex flex-col items-center gap-1.5 transition cursor-pointer select-none ${
                        colorFilter === item.id ? 'border-[#00ffcc] bg-[#1a2130]' : 'border-zinc-850 bg-zinc-950/60'
                      }`}
                    >
                      <div className={`w-5 h-5 rounded-lg border border-black/30 shadow-inner ${item.color}`} />
                      <span className="text-[8px] font-mono tracking-tighter block">{item.label}</span>
                    </button>
                  ))}
                </div>
              </div>

              {/* Background controls */}
              <div className="space-y-3 md:col-span-2 pt-4 border-t border-zinc-850/80">
                <div className="flex flex-wrap justify-between items-center gap-2">
                  <label className="text-[10px] uppercase text-zinc-400 font-mono tracking-wider block font-bold">🎨 Background Theme Context</label>
                  
                  <div className="flex bg-zinc-950 rounded-lg p-0.5 border border-zinc-850">
                    <button 
                      type="button"
                      onClick={() => setBgType('gradient')}
                      className={`text-[9px] font-mono uppercase px-3 py-1 rounded-md transition cursor-pointer ${bgType === 'gradient' ? 'bg-teal-400 text-black font-bold' : 'text-zinc-400 hover:text-white'}`}
                    >
                      Gradients
                    </button>
                    <button 
                      type="button"
                      onClick={() => {
                        if (bgImage) {
                          setBgType('image');
                        } else {
                          fileInputRef.current?.click();
                        }
                      }}
                      className={`text-[9px] font-mono uppercase px-3 py-1 rounded-md transition cursor-pointer ${bgType === 'image' ? 'bg-teal-400 text-black font-bold' : 'text-zinc-400 hover:text-white'}`}
                    >
                      Custom Photo
                    </button>
                  </div>
                </div>

                {/* Always mount the file input, just keep it hidden so ref works when gradient is active */}
                <input 
                  type="file" 
                  ref={fileInputRef} 
                  onChange={handleImageUpload} 
                  accept="image/*" 
                  className="sr-only" 
                />

                {bgType === 'gradient' ? (
                  <div className="flex flex-wrap gap-2 pt-1">
                    {gradients.map((grad, i) => (
                      <button
                        key={`promo-asset-${i}`}
                        type="button"
                        onClick={() => setActiveGradient(i)}
                        className={`w-9 h-9 rounded-xl bg-gradient-to-br ${grad} border-2 transition-transform duration-150 cursor-pointer ${
                          activeGradient === i ? 'ring-2 ring-teal-400 border-teal-400 scale-105' : 'border-zinc-800 opacity-80 hover:scale-105'
                        }`}
                      />
                    ))}
                  </div>
                ) : (
                  <div className="flex items-center gap-3 pt-1">
                    <button
                      type="button"
                      onClick={() => fileInputRef.current?.click()}
                      className="flex-1 bg-zinc-950/80 hover:bg-zinc-900 focus:ring-1 focus:ring-[#00ffcc] p-3 rounded-xl border border-zinc-800 text-xs text-zinc-300 font-mono flex items-center justify-center gap-2 cursor-pointer transition active:scale-[0.99] shadow-inner"
                    >
                      <ImageIcon className="w-5 h-5 text-teal-400" />
                      {bgImage ? 'Swap Cover Photo...' : 'Device Gallery: Select Cover Photo / Flyer Poster...'}
                    </button>
                    {bgImage && (
                      <button
                        type="button"
                        onClick={() => { setBgImage(null); setBgType('gradient'); }}
                        title="Remove Photo"
                        className="p-3.5 rounded-xl bg-red-950/30 hover:bg-red-900/50 border border-red-900/40 text-red-400 transition cursor-pointer"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    )}
                  </div>
                )}
                
                {/* Additional Optional Toggles */}
                <div className="flex flex-wrap gap-3 pt-3 border-t border-zinc-900 justify-between items-center bg-black/20 p-3 rounded-xl" id="extra-features-promo">
                  <div className="flex flex-wrap gap-3">
                     <button
                       onClick={() => setLinkSticker(!linkSticker)}
                       type="button"
                       className={`flex items-center gap-2 px-3 py-1.5 rounded-lg border text-[9px] uppercase font-mono font-bold transition-colors cursor-pointer ${linkSticker ? 'bg-blue-500/20 text-blue-400 border-blue-500/40' : 'bg-zinc-900/50 text-zinc-500 border-zinc-800 hover:text-zinc-300'}`}
                     >
                       <div className={`w-1.5 h-1.5 rounded-full ${linkSticker ? 'bg-blue-400 animate-pulse' : 'bg-zinc-700'}`} />
                       TAP STICKER
                     </button>

                     <button
                       onClick={() => {
                         setShowQrOverlay(!showQrOverlay);
                         if (!showQrOverlay && !qrOverlayUrl) {
                           setQrOverlayUrl(`${window.location.origin}`);
                         }
                       }}
                       type="button"
                       className={`flex items-center gap-2 px-3 py-1.5 rounded-lg border text-[9px] uppercase font-mono font-bold transition-colors cursor-pointer ${showQrOverlay ? 'bg-[#00ffcc]/20 text-[#00ffcc] border-[#00ffcc]/40' : 'bg-zinc-900/50 text-zinc-500 border-zinc-800 hover:text-zinc-300'}`}
                     >
                       <div className={`w-1.5 h-1.5 rounded-full ${showQrOverlay ? 'bg-[#00ffcc] animate-pulse' : 'bg-zinc-700'}`} />
                       EMBED SCAN QR CODE
                     </button>
                  </div>

                  {showQrOverlay && (
                    <div className="flex gap-2 items-center bg-[#0d1017] p-2 rounded-lg border border-zinc-850 w-full sm:w-auto mt-2 sm:mt-0">
                      <span className="text-[8px] uppercase font-mono text-zinc-500 block shrink-0">QR TARGET</span>
                      <select
                        value={qrOverlayUrl.includes('signup') ? 'vip' : 'site'}
                        onChange={(e) => {
                          const val = e.target.value;
                          if (val === 'vip') {
                            setQrOverlayUrl(vipKioskUrl);
                          } else {
                            setQrOverlayUrl(`${window.location.origin}`);
                          }
                        }}
                        className="bg-zinc-950 p-1 border border-zinc-850 rounded text-[9px] text-white focus:outline-none focus:border-teal-400 font-mono w-full"
                      >
                        <option value="vip">VIP KIOSK SIGNUP</option>
                        <option value="site">MAIN BAND COGNISANCE</option>
                      </select>
                    </div>
                  )}
                </div>
              </div>

            </div>
          </div>

          {/* SECTION 3: SOCIAL CAPTIONS REGENERATOR */}
          <div className="bg-[#12141c]/50 border border-zinc-850 rounded-[24px] p-5 md:p-6 space-y-4">
            <div className="flex flex-wrap justify-between items-center gap-3 pb-1">
              <button
                type="button"
                onClick={() => setIsCopywriterOpen(!isCopywriterOpen)}
                className="text-sm font-mono font-bold text-white uppercase tracking-wider flex items-center gap-2 cursor-pointer group hover:text-[#00ffcc] transition-colors"
              >
                <Sparkles className="w-4 h-4 text-[#00ffcc]" /> 
                <span>2. Smart Social Media Copywriter</span>
                {isCopywriterOpen ? <ChevronUp className="w-4 h-4 text-zinc-400 group-hover:text-[#00ffcc] transition-transform" /> : <ChevronDown className="w-4 h-4 text-zinc-400 group-hover:text-[#00ffcc] transition-transform" />}
              </button>
              
              {isCopywriterOpen && (
                <div className="flex bg-zinc-950 rounded-lg p-0.5 border border-zinc-850">
                  {[
                    { id: 'hype', label: '📣 HYPE' },
                    { id: 'heavy-metal', label: '💀 METAL' },
                    { id: 'minimal', label: '🔮 MINIMAL' }
                  ].map((v, vIdx) => (
                    <button
                      key={`${v.id}-${vIdx}`}
                      type="button"
                      onClick={() => setCaptionVibe(v.id as any)}
                      className={`px-2.5 py-1 rounded text-[8.5px] font-mono uppercase tracking-wider transition ${
                        captionVibe === v.id ? 'bg-zinc-800 font-bold text-[#00ffcc]' : 'text-zinc-500 hover:text-white'
                      }`}
                    >
                      {v.label}
                    </button>
                  ))}
                </div>
              )}
            </div>

            {isCopywriterOpen && (
              <div className="bg-black/40 border border-zinc-900 rounded-2xl p-4 md:p-5 space-y-4 relative text-left">
                <p className="text-xs md:text-sm text-zinc-300 font-mono leading-relaxed whitespace-pre-wrap select-all bg-black/30 p-3 rounded-lg border border-zinc-900">
                  {generatedCaption}
                </p>
                
                <div className="flex flex-wrap gap-2.5 items-center justify-between border-t border-zinc-900 pt-3">
                  <span className="text-[9px] font-mono text-zinc-500 block">
                    🚀 TAILORED FOR RAPID INSTAGRAM/TWITTER DRIP ADVERTISING
                  </span>
                  
                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={generateCaption}
                      className="bg-zinc-900 hover:bg-zinc-850 border border-zinc-800 hover:border-zinc-700 text-zinc-300 hover:text-white transition px-3 py-1.5 rounded-lg text-[10px] uppercase font-mono tracking-wider font-bold cursor-pointer"
                    >
                      Regenerate
                    </button>
                    <button
                      type="button"
                      onClick={async () => {
                        const copied = await copyTextWithFallback(generatedCaption);
                        triggerNotification(copied ? 'Caption copied to clipboard' : 'Select caption text to copy');
                      }}
                      className="bg-indigo-600 hover:bg-indigo-505 text-white transition px-3 py-1.5 rounded-lg text-[10px] uppercase font-mono tracking-wider font-bold cursor-pointer hover:shadow-[0_0_15px_rgba(79,70,229,0.3)]"
                    >
                      Copy Captions
                    </button>
                  </div>
                </div>
              </div>
            )}
          </div>

          {subTabMode === 'stories_only' && onCollapse && (
            <div className="flex justify-center pt-2 pb-6">
              <button
                type="button"
                onClick={onCollapse}
                className="bg-[#39ff14]/10 hover:bg-[#39ff14]/20 border border-[#39ff14]/30 text-[#39ff14] text-[10px] font-mono font-bold uppercase tracking-widest px-4 py-2 rounded-full transition-colors flex items-center gap-2 cursor-pointer"
              >
                Close Story Creator <ChevronUp className="w-3 h-3" />
              </button>
            </div>
          )}

        </div>
      ) : activeSubTab === 'street_team' ? (
        <div className="space-y-4 animate-fadeIn" id="street-team-subtab-container">
          <StreetTeamHub
            mode="promoter"
            shows={shows}
            entityName={activeBandName}
            posterEntityType="band"
            onNotify={triggerNotification}
          />
        </div>
      ) : (
        <div className="space-y-6">
          
          {/* LOYALTY METRICS AND PROMO STAND SIGN */}
          <div className="flex flex-col gap-6">
            
            {/* Table QR sign preview (card on the table concept) */}
            <div className="bg-[#0d0e15] border border-purple-500/30 rounded-[24px] p-6 text-center flex flex-col justify-between items-center relative overflow-hidden">
              <div className="absolute top-0 right-0 w-24 h-24 bg-purple-500/10 rounded-full blur-2xl pointer-events-none" />
              
              <div className="space-y-2 mt-1 w-full text-center">
                <span className="text-[9px] font-mono font-bold text-purple-300 bg-purple-500/10 border border-purple-500/25 px-2.5 py-1 rounded-md uppercase tracking-widest inline-block">
                  TABLE MARKETING STAND BANNER
                </span>
                <h2 className="text-xl font-display font-black text-white tracking-tight uppercase">
                  JOIN the {activeBandName} VIP Merch Club
                </h2>
                <p className="text-xs text-zinc-300 font-sans max-w-md mx-auto">
                  Scan this table&apos;s QR code to enter your info. Instantly unlock a{' '}
                  <strong className="text-emerald-400">{vipOfferConfig.welcomeDiscountPct}% off</strong> merch code for tonight and get a lifetime{' '}
                  <strong className="text-purple-300">{vipOfferConfig.lifetimeDiscountPct}% off</strong> VIP checkout pass.
                </p>
              </div>

              {/* Large Code Graphic Card Mock */}
              <div
                ref={qrBannerRef}
                className="bg-zinc-950/90 border border-purple-500/35 p-5 rounded-2xl w-48 h-48 my-5 flex flex-col items-center justify-center space-y-2.5 shadow-inner relative"
              >
                <div
                  className="bg-white p-2 rounded-xl relative cursor-pointer"
                  onClick={() => {
                    setSubmittedFanCard(null);
                    setShowSignupKiosk(true);
                  }}
                >
                  <QRCode value={vipKioskUrl} size={135} bgColor="#ffffff" fgColor="#000000" />
                </div>
                <span className="text-[9px] font-mono text-purple-300 font-bold tracking-widest uppercase">
                  SCAN FOR VIP VOUCHERS
                </span>
              </div>

              {/* Primary + Merch Table Stand Actions */}
              <div className="w-full max-w-lg space-y-2.5">
                <button
                  type="button"
                  onClick={() => {
                    setSubmittedFanCard(null);
                    setShowSignupKiosk(true);
                  }}
                  className="w-full bg-purple-600 hover:bg-purple-500 text-white min-h-[44px] py-3 px-4 rounded-xl text-[11px] uppercase font-mono font-black tracking-wider flex items-center justify-center gap-2 cursor-pointer transition shadow-[0_4px_15px_rgba(147,51,234,0.3)]"
                >
                  <Smartphone className="w-4 h-4" />
                  Open Interactive Sign-Up Kiosk
                </button>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <button
                    type="button"
                    onClick={() => setShowFullscreenQr(true)}
                    className="min-h-[44px] px-4 py-2.5 rounded-xl bg-zinc-900 hover:bg-zinc-800 border border-purple-500/30 text-purple-200 text-[10px] font-mono font-bold uppercase tracking-wider flex items-center justify-center gap-2 cursor-pointer transition"
                  >
                    <Maximize2 className="w-3.5 h-3.5 text-purple-400" />
                    Fullscreen Table Display
                  </button>
                  <button
                    type="button"
                    onClick={handleDownloadTableTent}
                    disabled={isExportingTent}
                    className="min-h-[44px] px-4 py-2.5 rounded-xl bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/35 text-emerald-300 text-[10px] font-mono font-bold uppercase tracking-wider flex items-center justify-center gap-2 cursor-pointer transition disabled:opacity-50"
                  >
                    <Download className="w-3.5 h-3.5 text-emerald-400" />
                    {isExportingTent ? 'Rendering PNG...' : 'Download Table Tent'}
                  </button>
                </div>
              </div>
            </div>

            {/* Quick Metrics */}
            <div className="space-y-4">
              
              {/* SIDE BY SIDE METRICS */}
              <div className="grid grid-cols-2 gap-4">
                <div className="bg-zinc-950/80 border border-zinc-800/80 p-4 rounded-2xl flex flex-col justify-between">
                  <div className="flex justify-between items-center mb-2">
                    <span className="text-[9px] font-mono text-zinc-500 uppercase font-black">AUDIENCE</span>
                    <Users className="w-3.5 h-3.5 text-purple-400" />
                  </div>
                  <div>
                    <span className="text-2xl font-mono font-black text-white">{loyaltyMembers.length}</span>
                    <span className="block text-[8px] text-zinc-500 font-mono uppercase mt-0.5 leading-tight">Lifetime Members</span>
                  </div>
                </div>

                <div className="bg-zinc-950/80 border border-zinc-800/80 p-4 rounded-2xl flex flex-col justify-between">
                  <div className="flex justify-between items-center mb-2">
                    <span className="text-[9px] font-mono text-zinc-500 uppercase font-black">OPT-IN</span>
                    <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />
                  </div>
                  <div>
                    <span className="text-2xl font-mono font-black text-white">
                      {loyaltyMembers.length > 0
                        ? Math.round((loyaltyMembers.filter(m => m.opt_in_promotions).length / loyaltyMembers.length) * 100)
                        : 0}%
                    </span>
                    <span className="block text-[8px] text-zinc-500 font-mono uppercase mt-0.5 leading-tight">
                      Subscribed
                    </span>
                  </div>
                </div>
              </div>

              {/* LOYALTY FANS DIRECTORY TABLE */}
              <div className="bg-[#0c0e14] border border-purple-500/25 rounded-2xl p-4 flex flex-col min-h-[300px] max-h-[440px] overflow-hidden">
                <div className="flex flex-wrap items-center justify-between gap-2.5 border-b border-purple-900/30 pb-3 mb-3 shrink-0">
                  <div className="flex items-center gap-2">
                    <FileText className="w-4 h-4 text-purple-400" />
                    <h3 className="text-[11px] font-mono font-bold text-white uppercase tracking-wider">
                      Fan Roster
                    </h3>
                  </div>
                  
                  <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto justify-end">
                    <div className="relative bg-zinc-950 rounded-xl px-3 py-1.5 border border-purple-900/40 flex items-center gap-2 flex-1 sm:flex-initial sm:w-[190px]">
                      <Search className="w-3 h-3 text-purple-400/60 shrink-0" />
                      <input
                        type="text"
                        placeholder="Filter roster..."
                        value={loyaltySearch}
                        onChange={(e) => setLoyaltySearch(e.target.value)}
                        className="bg-transparent border-none text-[10px] font-mono text-zinc-200 placeholder-zinc-600 focus:outline-none w-full"
                      />
                    </div>
                    <button
                      type="button"
                      onClick={() => setShowQuickAdd((prev) => !prev)}
                      className={`min-h-[34px] px-3 py-1.5 rounded-xl text-[10px] font-mono font-bold uppercase tracking-wider flex items-center gap-1.5 cursor-pointer transition border ${
                        showQuickAdd
                          ? 'bg-purple-600 text-white border-purple-400'
                          : 'bg-purple-500/15 hover:bg-purple-500/25 text-purple-200 border-purple-500/35'
                      }`}
                    >
                      <UserPlus className="w-3.5 h-3.5" />
                      {showQuickAdd ? 'Close' : '+ Quick Add'}
                    </button>
                  </div>
                </div>

                {/* Inline + Quick Add Enrollment Bar */}
                {showQuickAdd && (
                  <form
                    onSubmit={handleQuickAddFan}
                    className="mb-3 p-3 rounded-xl bg-zinc-950 border border-purple-500/30 space-y-2.5 shrink-0"
                  >
                    <div className="flex items-center justify-between">
                      <span className="text-[9px] font-mono font-black text-purple-300 uppercase tracking-wider">
                        Fast Manual Enrollment (Offline Safe)
                      </span>
                      <span className="text-[8.5px] font-mono text-zinc-500">
                        Leave PIN blank to auto-generate
                      </span>
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2">
                      <input
                        type="text"
                        required
                        value={quickName}
                        onChange={(e) => setQuickName(e.target.value)}
                        placeholder="Fan name *"
                        className="bg-black border border-zinc-800 focus:border-purple-500 rounded-lg px-2.5 py-2 text-[11px] font-mono text-white placeholder-zinc-600 focus:outline-none"
                      />
                      <input
                        type="email"
                        value={quickEmail}
                        onChange={(e) => setQuickEmail(e.target.value)}
                        placeholder="Email (or phone below)"
                        className="bg-black border border-zinc-800 focus:border-purple-500 rounded-lg px-2.5 py-2 text-[11px] font-mono text-white placeholder-zinc-600 focus:outline-none"
                      />
                      <input
                        type="tel"
                        value={quickPhone}
                        onChange={(e) => setQuickPhone(e.target.value)}
                        placeholder="Phone (e.g. +44... or 312...)"
                        className="bg-black border border-zinc-800 focus:border-purple-500 rounded-lg px-2.5 py-2 text-[11px] font-mono text-white placeholder-zinc-600 focus:outline-none"
                      />
                      <input
                        type="text"
                        maxLength={4}
                        value={quickPin}
                        onChange={(e) => setQuickPin(e.target.value.replace(/\D/g, '').slice(0, 4))}
                        placeholder="4-digit PIN (auto)"
                        className="bg-black border border-zinc-800 focus:border-emerald-400 rounded-lg px-2.5 py-2 text-[11px] font-mono text-emerald-300 placeholder-zinc-600 focus:outline-none tracking-widest"
                      />
                    </div>
                    <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
                      <label className="flex items-center gap-2 text-[10px] font-mono text-zinc-400 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={quickOptIn}
                          onChange={(e) => setQuickOptIn(e.target.checked)}
                          className="rounded border-zinc-700 bg-black text-purple-600"
                        />
                        Opt-in to tour &amp; merch updates
                      </label>
                      <button
                        type="submit"
                        className="min-h-[36px] px-4 py-1.5 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-black text-[10px] font-mono font-black uppercase tracking-wider cursor-pointer transition"
                      >
                        Save Member
                      </button>
                    </div>
                  </form>
                )}

                <div className="overflow-x-auto overflow-y-auto flex-1 scrollbar-thin scrollbar-thumb-purple-900/50">
                  <table className="w-full text-left text-[10px] font-mono whitespace-nowrap">
                    <thead className="sticky top-0 bg-[#090a0f] z-10 text-[9px] uppercase tracking-wider text-purple-400 font-bold border-b border-purple-900/50">
                      <tr>
                        <th className="py-2.5 px-3">Member Name</th>
                        <th className="py-2.5 px-3">Contact Info</th>
                        <th className="py-2.5 px-2 text-center">Status</th>
                        <th className="py-2.5 px-2 text-right">Delete</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-purple-900/20">
                      {filteredMembers.length > 0 ? (
                        filteredMembers.map((member, idx) => (
                          <tr key={`${member.id}-${idx}`} className="hover:bg-purple-900/10 transition-colors">
                            <td className="py-2.5 px-3">
                              <span className="font-bold text-white block">{member?.name}</span>
                              <span className="text-[9px] text-purple-300">
                                Joined: {formatMemberJoinDate(member.created_at)}
                              </span>
                            </td>
                            <td className="py-2.5 px-3">
                              <span className="block text-zinc-300">{member.email || '—'}</span>
                              <span className="text-[9px] text-zinc-400">
                                {member.phone ? member.phone : '—'}
                              </span>
                            </td>
                            <td className="py-2.5 px-2 text-center">
                              {member.opt_in_promotions ? (
                                <span className="inline-block bg-emerald-500/10 border border-emerald-500/30 text-emerald-400 text-[8.5px] px-1.5 py-0.5 rounded-md uppercase font-bold">
                                  Opt-In
                                </span>
                              ) : (
                                <span className="inline-block bg-zinc-900 border border-zinc-800 text-zinc-500 text-[8.5px] px-1.5 py-0.5 rounded-md uppercase">
                                  Declined
                                </span>
                              )}
                            </td>
                            <td className="py-2.5 px-2 text-right">
                              {confirmingDeleteId === member.id ? (
                                <div className="inline-flex items-center gap-1">
                                  <button
                                    type="button"
                                    onClick={() => handleConfirmDeleteLoyaltyMember(member.id, member?.name)}
                                    className="px-2 py-1 bg-rose-600 hover:bg-rose-500 text-white text-[9px] font-mono font-bold uppercase rounded transition cursor-pointer"
                                  >
                                    Confirm
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => setConfirmingDeleteId(null)}
                                    className="px-1.5 py-1 bg-zinc-800 hover:bg-zinc-700 text-zinc-300 text-[9px] font-mono uppercase rounded transition cursor-pointer"
                                  >
                                    Cancel
                                  </button>
                                </div>
                              ) : (
                                <button
                                  type="button"
                                  onClick={() => setConfirmingDeleteId(member.id)}
                                  className="p-1.5 hover:bg-red-500/20 border border-transparent hover:border-red-900/60 text-zinc-500 hover:text-red-400 rounded transition cursor-pointer"
                                  title="Remove member"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              )}
                            </td>
                          </tr>
                        ))
                      ) : (
                        <tr>
                          <td colSpan={4} className="py-8 px-4 text-center">
                            <div className="flex flex-col items-center justify-center gap-3">
                              <p className="text-[11px] font-mono text-zinc-400">
                                {loyaltySearch.trim()
                                  ? 'No VIP members match your current filter.'
                                  : 'No VIP club members enrolled for this band yet.'}
                              </p>
                              <div className="flex flex-wrap items-center justify-center gap-2">
                                <button
                                  type="button"
                                  onClick={() => setShowQuickAdd(true)}
                                  className="min-h-[40px] px-3.5 py-2 rounded-xl bg-purple-600 hover:bg-purple-500 text-white text-[10px] font-mono font-bold uppercase tracking-wider flex items-center gap-1.5 cursor-pointer transition"
                                >
                                  <UserPlus className="w-3.5 h-3.5" />
                                  + Quick Add Fan
                                </button>
                                <button
                                  type="button"
                                  onClick={() => {
                                    setSubmittedFanCard(null);
                                    setShowSignupKiosk(true);
                                  }}
                                  className="min-h-[40px] px-3.5 py-2 rounded-xl bg-zinc-900 hover:bg-zinc-800 border border-zinc-700 text-zinc-200 text-[10px] font-mono font-bold uppercase tracking-wider flex items-center gap-1.5 cursor-pointer transition"
                                >
                                  <Smartphone className="w-3.5 h-3.5 text-emerald-400" />
                                  Open Kiosk
                                </button>
                              </div>
                            </div>
                          </td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                </div>
              </div>

            </div>
          </div>

          {/* COMPACT PER-BAND VIP OFFER SETTINGS PANEL */}
          <div className="bg-[#0d0e15] border border-purple-500/25 p-5 rounded-[20px] text-left space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-purple-900/30 pb-3">
              <div className="flex items-center gap-2">
                <SlidersHorizontal className="w-4 h-4 text-purple-400" />
                <h4 className="text-[11px] font-mono font-black text-purple-200 uppercase tracking-widest">
                  VIP Offer Settings
                </h4>
              </div>
              <span className="text-[9px] font-mono text-zinc-500 uppercase">
                Scoped to {activeBandName} · Syncs to QR &amp; POS
              </span>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div className="bg-zinc-950/90 border border-zinc-800/80 rounded-xl p-3.5 space-y-2.5">
                <div className="flex items-center justify-between">
                  <span className="text-[10px] font-mono font-bold text-white uppercase flex items-center gap-1.5">
                    <Ticket className="w-3.5 h-3.5 text-emerald-400" />
                    First-Order Welcome Discount
                  </span>
                  <span className="text-[11px] font-mono font-black text-emerald-400">
                    {vipOfferConfig.welcomeDiscountPct}% OFF
                  </span>
                </div>
                <div className="grid grid-cols-4 gap-1.5">
                  {VIP_WELCOME_OPTIONS.map((pct) => {
                    const active = vipOfferConfig.welcomeDiscountPct === pct;
                    return (
                      <button
                        key={pct}
                        type="button"
                        onClick={() => handleUpdateVipOfferConfig({ welcomeDiscountPct: pct })}
                        className={`min-h-[38px] rounded-lg text-[11px] font-mono font-black transition cursor-pointer border ${
                          active
                            ? 'bg-emerald-500 text-black border-emerald-400'
                            : 'bg-black/60 text-zinc-400 hover:text-white border-zinc-800 hover:border-zinc-700'
                        }`}
                      >
                        {pct}%
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="bg-zinc-950/90 border border-zinc-800/80 rounded-xl p-3.5 space-y-2.5">
                <div className="flex items-center justify-between">
                  <span className="text-[10px] font-mono font-bold text-white uppercase flex items-center gap-1.5">
                    <Sparkles className="w-3.5 h-3.5 text-purple-400" />
                    Lifetime VIP Return Discount
                  </span>
                  <span className="text-[11px] font-mono font-black text-purple-300">
                    {vipOfferConfig.lifetimeDiscountPct}% OFF
                  </span>
                </div>
                <div className="grid grid-cols-3 gap-1.5">
                  {VIP_LIFETIME_OPTIONS.map((pct) => {
                    const active = vipOfferConfig.lifetimeDiscountPct === pct;
                    return (
                      <button
                        key={pct}
                        type="button"
                        onClick={() => handleUpdateVipOfferConfig({ lifetimeDiscountPct: pct })}
                        className={`min-h-[38px] rounded-lg text-[11px] font-mono font-black transition cursor-pointer border ${
                          active
                            ? 'bg-purple-600 text-white border-purple-400'
                            : 'bg-black/60 text-zinc-400 hover:text-white border-zinc-800 hover:border-zinc-700'
                        }`}
                      >
                        {pct}%
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-4 pt-1 text-[10px] font-mono text-zinc-400">
              <span className="inline-flex items-center gap-1.5">
                <Shield className="w-3.5 h-3.5 text-purple-400" />
                4-Digit PIN &amp; Phone Lookup Security
              </span>
              <span className="inline-flex items-center gap-1.5">
                <Percent className="w-3.5 h-3.5 text-emerald-400" />
                Active Voucher Format: <strong className="text-zinc-200">VIP{vipOfferConfig.welcomeDiscountPct}-NAME-PIN</strong>
              </span>
            </div>
          </div>

        </div>
      )}

      {/* FULLSCREEN TABLE DISPLAY OVERLAY */}
      <AnimatePresence>
        {showFullscreenQr && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-[70] bg-[#090a0f] flex flex-col items-center justify-between p-6 md:p-10 text-center overflow-y-auto"
          >
            <div className="w-full max-w-2xl flex items-center justify-between">
              <span className="text-[10px] font-mono uppercase tracking-widest text-purple-300 font-bold">
                MERCH TABLE STANDEE MODE
              </span>
              <button
                type="button"
                onClick={() => setShowFullscreenQr(false)}
                className="min-h-[44px] px-4 py-2 rounded-xl bg-zinc-900 hover:bg-zinc-800 border border-zinc-700 text-zinc-200 text-xs font-mono font-bold uppercase flex items-center gap-1.5 cursor-pointer"
              >
                <X className="w-4 h-4" />
                Close
              </button>
            </div>

            <div className="my-auto py-6 flex flex-col items-center space-y-5 max-w-xl">
              <h2 className="text-3xl md:text-5xl font-display font-black text-white uppercase tracking-tight">
                {activeBandName}
              </h2>
              <p className="text-base md:text-xl font-mono font-bold text-emerald-400 uppercase tracking-wide">
                SCAN FOR {vipOfferConfig.welcomeDiscountPct}% OFF MERCH TONIGHT
              </p>

              <div className="bg-white p-5 rounded-3xl shadow-[0_0_50px_rgba(139,92,246,0.35)] border-4 border-purple-500/40">
                <QRCode value={vipKioskUrl} size={260} bgColor="#ffffff" fgColor="#000000" />
              </div>

              <div className="space-y-1.5">
                <p className="text-sm font-sans text-zinc-300">
                  Plus <strong className="text-purple-300">{vipOfferConfig.lifetimeDiscountPct}% Lifetime VIP Discount</strong> on future tour dates
                </p>
                <p className="text-[11px] font-mono text-zinc-500 uppercase tracking-widest">
                  Point your phone camera at the QR code to join in 30 seconds
                </p>
              </div>
            </div>

            <div className="text-[10px] font-mono text-zinc-600 uppercase tracking-widest">
              Active Band: {activeBandName}
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* REACTIONAL SIMULATED SIGNUP KIOSK CONTAINER MODAL */}
      <AnimatePresence>
        {showSignupKiosk && (
          <div className="fixed inset-0 bg-black/85 backdrop-blur-md z-50 flex items-center justify-center p-4">
            <motion.div
              initial={{ scale: 0.9, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 0.9, opacity: 0 }}
              className="bg-zinc-950 border-2 border-purple-900/80 rounded-[40px] w-full max-w-sm overflow-hidden shadow-2xl flex flex-col relative"
            >
              
              {/* Phone Status bar mock */}
              <div className="bg-black/90 px-6 py-2 flex justify-between items-center border-b border-purple-950 font-mono text-[9px] text-zinc-500">
                <span>VIP_KIOSK_MODE</span>
                <span className="w-16 h-3.5 bg-zinc-900 rounded-full border border-zinc-800" />
                <span>READY</span>
              </div>

              {/* Header inside phone mockup */}
              <div className="px-5 py-4 border-b border-purple-950/60 bg-gradient-to-r from-purple-950/20 to-[#120a1c] flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <div className="bg-purple-600/15 p-1.5 rounded-lg text-purple-400">
                    <Award className="w-4 h-4" />
                  </div>
                  <div>
                    <h3 className="text-xs font-mono font-black text-white uppercase tracking-tight">VIP Club Sign-up</h3>
                    <span className="text-[8.5px] font-mono text-purple-300 uppercase leading-none">{activeBandName}</span>
                  </div>
                </div>
                
                <button
                  type="button"
                  onClick={() => {
                    setShowSignupKiosk(false);
                    setSubmittedFanCard(null);
                  }}
                  className="bg-zinc-900 hover:bg-zinc-800 text-zinc-400 hover:text-white px-2.5 py-1 text-[9px] font-mono uppercase tracking-wider rounded border border-zinc-800 cursor-pointer"
                >
                  Exit
                </button>
              </div>

              {/* Scrollable phone viewport screen body */}
              <div className="p-5 flex-grow overflow-y-auto max-h-[70vh] scrollbar-thin space-y-4">
                
                {!submittedFanCard ? (
                  <form onSubmit={handleRegisterFan} className="space-y-4">
                    
                    <div className="text-center space-y-1.5 pb-2 border-b border-zinc-900">
                      <span className="text-[10px] font-mono text-purple-400 block font-bold uppercase tracking-widest select-none">30-Second Rapid Setup</span>
                      <h4 className="text-sm font-black text-white uppercase font-display leading-tight">Unlock Your Merch Savings</h4>
                      <p className="text-[10px] text-zinc-400 font-sans leading-relaxed">
                        Enter details to earn <strong>{vipOfferConfig.welcomeDiscountPct}% off merch</strong> tonight, plus{' '}
                        <strong>{vipOfferConfig.lifetimeDiscountPct}% lifetime off</strong> on future concert dates.
                      </p>
                    </div>

                    <div className="space-y-3 font-mono">
                      
                      <div className="space-y-1">
                        <label className="text-[9px] text-zinc-500 uppercase tracking-wide block">Contact Full Name</label>
                        <input
                          type="text"
                          required
                          value={fanName}
                          onChange={(e) => setFanName(e.target.value)}
                          placeholder="Elizabeth Bathory"
                          className="w-full bg-black/50 border border-purple-950/50 rounded-xl p-2.5 text-xs text-white focus:outline-none focus:border-purple-500 font-mono"
                        />
                      </div>

                      <div className="space-y-1">
                        <label className="text-[9px] text-zinc-500 uppercase tracking-wide block">Email Address</label>
                        <input
                          type="email"
                          required
                          value={fanEmail}
                          onChange={(e) => setFanEmail(e.target.value)}
                          placeholder="elizabeth@screams.com"
                          className="w-full bg-black/50 border border-purple-950/50 rounded-xl p-2.5 text-xs text-white focus:outline-none focus:border-purple-500 font-mono"
                        />
                      </div>

                      <div className="space-y-1">
                        <label className="text-[9px] text-zinc-500 uppercase tracking-wide block">Telephone Number</label>
                        <input
                          type="tel"
                          required
                          value={fanPhone}
                          onChange={(e) => setFanPhone(e.target.value)}
                          placeholder="2135552026"
                          className="w-full bg-black/50 border border-purple-950/50 rounded-xl p-2.5 text-xs text-white focus:outline-none focus:border-purple-500 font-mono"
                        />
                      </div>

                      <div className="grid grid-cols-2 gap-2">
                        <div className="space-y-1">
                          <label className="text-[9px] text-zinc-500 uppercase tracking-wide block">City</label>
                          <input
                            type="text"
                            required
                            value={fanCity}
                            onChange={(e) => setFanCity(e.target.value)}
                            placeholder="Budapest"
                            className="w-full bg-black/50 border border-purple-950/50 rounded-xl p-2.5 text-xs text-white focus:outline-none focus:border-purple-500 font-mono"
                          />
                        </div>
                        <div className="space-y-1">
                          <label className="text-[9px] text-zinc-500 uppercase tracking-wide block">State/Province (Optional)</label>
                          <input
                            type="text"
                            value={fanState}
                            onChange={(e) => setFanState(e.target.value)}
                            placeholder="Pest"
                            className="w-full bg-black/50 border border-purple-950/50 rounded-xl p-2.5 text-xs text-white focus:outline-none focus:border-purple-500 font-mono"
                          />
                        </div>
                      </div>

                      <div className="grid grid-cols-2 gap-2">
                        <div className="space-y-1">
                          <label className="text-[9px] text-zinc-500 uppercase tracking-wide block">Country</label>
                          <input
                            type="text"
                            required
                            value={fanCountry}
                            onChange={(e) => setFanCountry(e.target.value)}
                            placeholder="Hungary"
                            className="w-full bg-black/50 border border-purple-950/50 rounded-xl p-2.5 text-xs text-white focus:outline-none focus:border-purple-500 font-mono"
                          />
                        </div>
                        <div className="space-y-1">
                          <label className="text-[9px] text-purple-400 uppercase tracking-wide font-bold block">4-Digit Verification PIN</label>
                          <input
                            type="text"
                            required
                            maxLength={4}
                            value={fanPin}
                            onChange={(e) => setFanPin(e.target.value.replace(/\D/g, ''))}
                            placeholder="0000"
                            className="w-full bg-black/80 border-2 border-purple-900 rounded-xl p-2.5 text-xs text-center text-[#00ffcc] font-mono tracking-widest font-black focus:outline-none focus:border-teal-400"
                          />
                        </div>
                      </div>

                      <div className="flex items-start gap-2 pt-2 select-none">
                        <input
                          type="checkbox"
                          id="optin-promo-chk"
                          checked={fanOptIn}
                          onChange={(e) => setFanOptIn(e.target.checked)}
                          className="mt-0.5 rounded border-purple-950 bg-black text-purple-600 focus:ring-purple-500 cursor-pointer text-xs"
                        />
                        <label htmlFor="optin-promo-chk" className="text-[8.5px] text-zinc-500 hover:text-zinc-300 leading-tight cursor-pointer font-sans">
                          Yes! I explicitly agree to earn discounts in trade for subscribing to {activeBandName} newsletter emails, exclusive touring dates updates, and merch release alerts.
                        </label>
                      </div>

                    </div>

                    <button
                      type="submit"
                      className="w-full bg-gradient-to-r from-purple-600 to-indigo-600 hover:from-purple-500 hover:to-indigo-500 text-white font-mono text-xs uppercase font-bold py-3 rounded-xl tracking-wider cursor-pointer shadow-lg hover:shadow-purple-500/20 border border-purple-500/40"
                    >
                      Complete Sign-up &amp; Claim Code
                    </button>

                  </form>
                ) : (
                  <div className="text-center space-y-4">
                    
                    <div className="flex flex-col items-center gap-1.5 py-2">
                      <div className="bg-purple-900/40 text-purple-300 border border-purple-800 p-2.5 rounded-full inline-block">
                        <CheckCircle2 className="w-7 h-7 text-[#00ffcc]" />
                      </div>
                      <h4 className="text-sm font-black text-white uppercase tracking-tight">WELCOME TO THE INNER CIRCLE</h4>
                      <span className="text-[9px] font-mono text-[#00ffcc] uppercase leading-none">VIP LOYALTY CARD REGISTERED!</span>
                    </div>

                    {/* Member pass card */}
                    <div className="bg-gradient-to-b from-purple-950/60 to-zinc-950 p-5 rounded-2xl border border-purple-800 text-center space-y-4 relative overflow-hidden shadow-2xl">
                      <div className="absolute inset-0 bg-[linear-gradient(rgba(0,0,0,0)_95%,#000_100%)] pointer-events-none" />
                      
                      <div className="flex justify-between items-center border-b border-purple-900/60 pb-2">
                        <span className="text-[9px] font-mono text-zinc-500 uppercase">OFFICIAL VIP DRIP PASS</span>
                        <span className="text-[10px] font-mono font-black text-purple-400">
                          #NC-{getDeterministicMemberPassNumber(submittedFanCard.id)}
                        </span>
                      </div>

                      <div className="space-y-1">
                        <span className="text-[8px] font-mono text-zinc-400 uppercase tracking-widest block font-bold">MEMBER</span>
                        <div className="text-base font-display font-black text-white uppercase">{submittedFanCard.name}</div>
                        <span className="text-[9px] font-mono text-purple-300 font-medium">
                          Origin: {[submittedFanCard.city, submittedFanCard.state].filter(Boolean).join(', ') || submittedFanCard.country || 'VIP Guest'}
                        </span>
                      </div>

                      {/* Dynamic % Off coupon code block */}
                      <div className="bg-black/80 border border-[#00ffcc]/30 p-3 rounded-xl space-y-1 relative">
                        <span className="text-[9px] font-mono text-[#00ffcc] font-black uppercase tracking-widest block">
                          TONIGHT&apos;S {vipOfferConfig.welcomeDiscountPct}% COUPON
                        </span>
                        <div className="text-lg font-mono font-black text-white tracking-wider select-all">
                          {buildVipVoucherCode(
                            submittedFanCard.name,
                            submittedFanCard.pin,
                            vipOfferConfig.welcomeDiscountPct
                          )}
                        </div>
                        <span className="text-[8px] font-mono text-zinc-500 block leading-none">TAP CODE TO HIGHLIGHT / REVEAL DISCOUNTS</span>
                      </div>

                      <div className="space-y-2 border-t border-purple-900/40 pt-4 text-left">
                        <div className="flex gap-2 items-center text-[10px] text-zinc-300 font-sans leading-relaxed">
                          <div className="w-1.5 h-1.5 bg-purple-500 rounded-full shrink-0" />
                          <span>
                            Show this badge or supply your Telephone Number + PIN at checkout to apply{' '}
                            <strong>{vipOfferConfig.lifetimeDiscountPct}% Lifetime Off</strong> future merch table purchases.
                          </span>
                        </div>
                      </div>

                      <div className="text-[8px] font-mono text-zinc-600 text-center pt-2">
                        {submittedFanCard.email} opt-in consent recorded.
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={() => {
                        setSubmittedFanCard(null);
                      }}
                      className="w-full bg-zinc-900 hover:bg-zinc-800 text-zinc-300 font-mono text-xs uppercase py-2.5 rounded-xl border border-zinc-800 transition cursor-pointer"
                    >
                      Sign-Up Next Fan on Kiosk
                    </button>

                  </div>
                )}

              </div>

              {/* Pad block mock bottom */}
              <div className="bg-zinc-950 p-4 border-t border-purple-950/40 text-center">
                <span className="text-[8px] font-mono text-zinc-600 block uppercase font-bold">Nexus Core Loyalty Kiosk Station</span>
              </div>
              
            </motion.div>
          </div>
        )}
      </AnimatePresence>

    </div>
  );
}
