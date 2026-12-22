import React, { useState, useEffect, useMemo, useRef } from 'react';
import { 
  X, Trash, Copy, Activity, DollarSign, ArrowUp, ArrowDown, GripVertical, AlertTriangle, Clock, FileText, Receipt, ChevronDown, UserPlus, Users, Ticket, BookmarkCheck, Download, CopyPlus, ClipboardCheck, Megaphone
} from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';
import PromoterFinancials from './PromoterFinancials';
import type { TicketTier } from '../../../types';
import {
  normalizeScopeId,
  readScopedStorageItem,
  resolveActiveAuthScopeId,
  writeScopedStorageItem,
} from '../../../utils/scopedStorage';
import {
  useLocalePreferences,
  SUPPORTED_CURRENCIES,
  CurrencyCode,
  formatCurrency,
  getCurrencySymbol,
  normalizeCurrencyCode,
  formatDateWithPreference,
  formatTimeRangeWithPreference,
} from '../../../utils/localePreferences';
import {
  FavoriteRoomPreset,
  extractFavoriteRooms,
  resolvePromoterOperatingConfig,
  saveFavoriteRoom,
} from '../../../utils/promoterOperatingModel';

interface VenueDefaultTemplate {
  venueKey: string;
  venueName: string;
  capacity: number;
  doorsOpen: string;
  showStart: string;
  curfewTime: string;
  defaultStages: string[];
  defaultStage: string;
  expenses: Array<{ name: string; amount: string; category: string }>;
  updatedAt: string;
}

const VENUE_DEFAULTS_STORAGE_BASE = 'nexus_promoter_venue_defaults_v1';

interface TimePickerInputProps {
  value: string;
  onChange: (value: string) => void;
  ariaLabel: string;
  borderClass?: string;
}

const TimePickerInput: React.FC<TimePickerInputProps> = ({
  value,
  onChange,
  ariaLabel,
  borderClass = 'border-zinc-800 focus-within:border-amber-400/70',
}) => {
  const inputRef = useRef<HTMLInputElement>(null);

  const openNativePicker = () => {
    const el = inputRef.current;
    if (!el) return;
    try {
      if (typeof (el as any).showPicker === 'function') {
        (el as any).showPicker();
        return;
      }
    } catch {
      // Fallback for WebViews that restrict programmatic showPicker()
    }
    el.focus();
    el.click();
  };

  return (
    <div className={`flex items-center w-full min-w-0 bg-black border rounded-lg overflow-hidden transition-colors ${borderClass}`}>
      <input
        ref={inputRef}
        type="time"
        aria-label={ariaLabel}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        style={{ colorScheme: 'dark' }}
        className="nexus-time-input flex-1 min-w-0 w-full bg-transparent pl-2 pr-1 py-2 text-amber-300 focus:outline-none text-xs font-mono"
      />
      <button
        type="button"
        onClick={openNativePicker}
        aria-label={`Open clock picker for ${ariaLabel}`}
        title={`Pick ${ariaLabel}`}
        className="shrink-0 px-2 py-2 text-amber-400/85 hover:text-amber-300 hover:bg-amber-500/10 border-l border-zinc-800/80 transition-colors cursor-pointer flex items-center justify-center"
      >
        <Clock className="w-3.5 h-3.5" />
      </button>
    </div>
  );
};

export interface WorkspaceSubmitPayload {
  sessionDate: string;
  doorsOpen: string;
  showStart: string;
  curfewTime: string;
  manualCapacity: number;
  ticketPrice: number;
  ticketTiers?: TicketTier[];
  proposedBudget: number;
  currency?: CurrencyCode;
  selectedVenueIndex: number;
  venueName?: string;
  venueAddress?: string;
  venueCity?: string;
  venueState?: string;
  venueMode?: 'home' | 'offsite';
  isHomeVenue?: boolean;
  status: 'draft' | 'active';
}

interface EventWorkspaceViewProps {
  userProfile: any;
  calendarSelectedDate: Date;
  selectedVenueIndex: number;
  setSelectedVenueIndex: (idx: number) => void;
  activeAllVenues: any[];
  plannerShowType: 'standard' | 'festival';
  setPlannerShowType: (type: 'standard' | 'festival') => void;
  plannerEventName: string;
  setPlannerEventName: (name: string) => void;
  plannerNotes: string;
  setPlannerNotes: (notes: string) => void;
  plannerLineup: any[];
  setPlannerLineup: React.Dispatch<React.SetStateAction<any[]>>;
  bands: any[];
  onClose: () => void;
  triggerNotification?: (msg: string) => void;
  playLocalBeep: (freq?: number, type?: OscillatorType, duration?: number) => void;
  handleCalendarPlannerSubmit: (e: React.FormEvent, payload?: WorkspaceSubmitPayload) => void;
  plannerCostLedger: any[];
  setPlannerCostLedger: React.Dispatch<React.SetStateAction<any[]>>;
  festivalDuration: number;
  setFestivalDuration: (duration: number) => void;
  onNavigateToTab?: (tab: 'routing' | 'workspace' | 'offers' | 'sales') => void;
  promoterViewMode?: 'simple' | 'full';
  initialVenueIndex?: number;
  initialVenueName?: string;
  initialVenueAddress?: string;
  initialVenueCity?: string;
  initialVenueState?: string;
  initialVenueMode?: 'home' | 'offsite';
  initialDoorsOpen?: string;
  initialShowStart?: string;
  initialCurfew?: string;
  initialCapacity?: number;
  initialTicketPrice?: number;
  initialTicketTiers?: TicketTier[];
  initialBudget?: number;
  initialCurrency?: string;
  editingEventId?: string | null;
  previousShows?: any[];
  onOpenDaySheet?: (snapshot: {
    sessionDate: string;
    doorsOpen: string;
    showStart: string;
    curfewTime: string;
    capacity: number;
    selectedVenueIndex: number;
  }) => void;
  onOpenSettlement?: (snapshot: {
    sessionDate: string;
    doorsOpen: string;
    showStart: string;
    curfewTime: string;
    capacity: number;
    ticketPrice: number;
    proposedBudget: number;
    currency?: CurrencyCode;
    selectedVenueIndex: number;
    venueName?: string;
    venueMode?: 'home' | 'offsite';
    isHomeVenue?: boolean;
  }) => void;
  onOpenGuestList?: (snapshot: {
    sessionDate: string;
    doorsOpen: string;
    showStart: string;
    curfewTime: string;
    capacity: number;
    selectedVenueIndex: number;
  }) => void;
  onOpenAdvancing?: (snapshot: {
    sessionDate: string;
    doorsOpen: string;
    showStart: string;
    curfewTime: string;
    capacity: number;
    selectedVenueIndex: number;
  }) => void;
  onOpenPromoKit?: (snapshot: {
    sessionDate: string;
    doorsOpen: string;
    showStart: string;
    curfewTime: string;
    capacity: number;
    ticketPrice: number;
    selectedVenueIndex: number;
  }) => void;
}

export default function EventWorkspaceView({
  userProfile,
  calendarSelectedDate,
  selectedVenueIndex,
  setSelectedVenueIndex,
  activeAllVenues,
  plannerShowType,
  setPlannerShowType,
  plannerEventName,
  setPlannerEventName,
  plannerLineup,
  setPlannerLineup,
  bands,
  onClose,
  triggerNotification,
  playLocalBeep,
  handleCalendarPlannerSubmit,
  plannerCostLedger,
  setPlannerCostLedger,
  festivalDuration,
  setFestivalDuration,
  promoterViewMode = 'full',
  initialVenueIndex = -1,
  initialVenueName = '',
  initialVenueAddress = '',
  initialVenueCity = '',
  initialVenueState = '',
  initialVenueMode,
  initialDoorsOpen = '19:00',
  initialShowStart = '20:00',
  initialCurfew = '23:30',
  initialCapacity = 0,
  initialTicketPrice = 25,
  initialTicketTiers,
  initialBudget = 0,
  initialCurrency,
  editingEventId = null,
  previousShows = [],
  onOpenDaySheet,
  onOpenSettlement,
  onOpenGuestList,
  onOpenAdvancing,
  onOpenPromoKit,
}: EventWorkspaceViewProps) {
  const { prefs: localePrefs } = useLocalePreferences();
  const [opConfigRevision, setOpConfigRevision] = useState(0);
  useEffect(() => {
    const onOpChange = () => setOpConfigRevision((r) => r + 1);
    window.addEventListener('nexus_promoter_operating_model_changed', onOpChange);
    return () => window.removeEventListener('nexus_promoter_operating_model_changed', onOpChange);
  }, []);

  const operatingConfig = useMemo(
    () => resolvePromoterOperatingConfig(userProfile),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [userProfile, opConfigRevision]
  );
  const operatingModel = operatingConfig.operating_model;
  const homeDefaults = operatingConfig.home_venue;

  const [showCurrency, setShowCurrency] = useState<CurrencyCode>(() =>
    normalizeCurrencyCode(initialCurrency || localePrefs.currency)
  );
  useEffect(() => {
    if (initialCurrency) {
      setShowCurrency(normalizeCurrencyCode(initialCurrency));
    } else if (!editingEventId) {
      setShowCurrency(normalizeCurrencyCode(localePrefs.currency));
    }
  }, [initialCurrency, editingEventId, localePrefs.currency]);

  const activeCurrency = showCurrency;
  const currencySymbol = getCurrencySymbol(activeCurrency);
  const [activeStep, setActiveStep] = useState<1 | 2 | 3>(1);
  const [use24Hour, setUse24Hour] = useState<boolean>(() => localePrefs.timeFormat === '24h');
  useEffect(() => {
    setUse24Hour(localePrefs.timeFormat === '24h');
  }, [localePrefs.timeFormat]);

  const [venueMode, setVenueMode] = useState<'home' | 'offsite'>(() => {
    if (initialVenueMode) return initialVenueMode;
    return operatingModel === 'independent' ? 'offsite' : 'home';
  });

  const [venueNameInput, setVenueNameInput] = useState<string>(() => {
    if (editingEventId) return initialVenueName || '';
    if (operatingModel === 'venue' || operatingModel === 'hybrid') {
      return homeDefaults.home_venue_name || '';
    }
    return '';
  });
  const [venueAddressInput, setVenueAddressInput] = useState<string>(() => {
    if (editingEventId) return initialVenueAddress || '';
    if (operatingModel === 'venue' || operatingModel === 'hybrid') {
      return homeDefaults.home_address || '';
    }
    return '';
  });
  const [venueCityInput, setVenueCityInput] = useState<string>(() => {
    if (editingEventId) return initialVenueCity || '';
    if (operatingModel === 'venue' || operatingModel === 'hybrid') {
      return homeDefaults.home_city || '';
    }
    return '';
  });
  const [venueStateInput, setVenueStateInput] = useState<string>(() => {
    if (editingEventId) return initialVenueState || '';
    if (operatingModel === 'venue' || operatingModel === 'hybrid') {
      return homeDefaults.home_state || '';
    }
    return '';
  });
  const [favoriteRoomsTick, setFavoriteRoomsTick] = useState(0);

  const [workspaceVenueIndex, setWorkspaceVenueIndex] = useState<number>(() => {
    if (typeof initialVenueIndex === 'number' && initialVenueIndex >= 0 && activeAllVenues[initialVenueIndex] && !activeAllVenues[initialVenueIndex].isFallback) {
      return initialVenueIndex;
    }
    return -1;
  });
  const [manualCapacity, setManualCapacity] = useState<number>(() => {
    if (initialCapacity && initialCapacity > 0) return initialCapacity;
    if (!editingEventId && (operatingModel === 'venue' || operatingModel === 'hybrid')) {
      return homeDefaults.home_capacity || 0;
    }
    return 0;
  });
  
  const [ticketPrice, setTicketPrice] = useState<number>(initialTicketPrice || 25);
  const [useTicketTiers, setUseTicketTiers] = useState<boolean>(() =>
    Array.isArray(initialTicketTiers) && initialTicketTiers.length > 0
  );
  const [advancePrice, setAdvancePrice] = useState<number>(() => {
    const adv = initialTicketTiers?.find((t) => /adv|presale|early/i.test(t.name));
    return adv && adv.price > 0 ? adv.price : Math.max(5, (initialTicketPrice || 25) - 5);
  });
  const [vipPrice, setVipPrice] = useState<number>(() => {
    const vip = initialTicketTiers?.find((t) => /vip/i.test(t.name));
    return vip && vip.price > 0 ? vip.price : 0;
  });
  const [vipCap, setVipCap] = useState<number>(() => {
    const vip = initialTicketTiers?.find((t) => /vip/i.test(t.name));
    return vip && vip.capacity ? vip.capacity : 0;
  });
  const [proposedBudget, setProposedBudget] = useState<number>(initialBudget || 0);

  useEffect(() => {
    if (typeof initialVenueIndex === 'number' && initialVenueIndex >= 0 && activeAllVenues[initialVenueIndex] && !activeAllVenues[initialVenueIndex].isFallback) {
      setWorkspaceVenueIndex(initialVenueIndex);
    } else if (initialVenueIndex === -1 && !editingEventId) {
      setWorkspaceVenueIndex(-1);
    }
  }, [initialVenueIndex, editingEventId, activeAllVenues]);

  useEffect(() => {
    if (initialCapacity) setManualCapacity(initialCapacity);
  }, [initialCapacity]);

  useEffect(() => {
    if (initialTicketPrice) setTicketPrice(initialTicketPrice);
  }, [initialTicketPrice]);

  useEffect(() => {
    if (Array.isArray(initialTicketTiers) && initialTicketTiers.length > 0) {
      setUseTicketTiers(true);
      const adv = initialTicketTiers.find((t) => /adv|presale|early/i.test(t.name));
      const door = initialTicketTiers.find((t) => /door|ga|general/i.test(t.name));
      const vip = initialTicketTiers.find((t) => /vip/i.test(t.name));
      if (door && door.price > 0) setTicketPrice(door.price);
      if (adv && adv.price > 0) setAdvancePrice(adv.price);
      setVipPrice(vip && vip.price > 0 ? vip.price : 0);
      setVipCap(vip && vip.capacity ? vip.capacity : 0);
    } else if (!editingEventId) {
      setUseTicketTiers(false);
    }
  }, [initialTicketTiers, editingEventId]);

  useEffect(() => {
    if (initialBudget) setProposedBudget(initialBudget);
  }, [initialBudget]);

  const formatTimeStr = (timeStr: string) => {
    if (!timeStr) return 'TBA';
    return formatTimeRangeWithPreference(timeStr, use24Hour ? '24h' : '12h') || 'TBA';
  };
  
  // Step 1 local states
  const [sessionDate, setSessionDate] = useState(() => {
    const d = calendarSelectedDate || new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  });
  const [doorsOpen, setDoorsOpen] = useState(() => {
    if (editingEventId) return initialDoorsOpen || '19:00';
    if (operatingModel === 'venue' || operatingModel === 'hybrid') {
      return homeDefaults.doors_time || initialDoorsOpen || '19:00';
    }
    return initialDoorsOpen || '19:00';
  });
  const [showStart, setShowStart] = useState(initialShowStart || '20:00');
  const [curfewTime, setCurfewTime] = useState(initialCurfew || '23:30');

  // Hydrate adaptive venue fields when editing an event or when operating model changes for a new show
  const seededHomeProdRef = useRef<boolean>(false);
  useEffect(() => {
    if (editingEventId) {
      setVenueNameInput(initialVenueName || '');
      setVenueAddressInput(initialVenueAddress || '');
      setVenueCityInput(initialVenueCity || '');
      setVenueStateInput(initialVenueState || '');
      setVenueMode(initialVenueMode || (operatingModel === 'independent' ? 'offsite' : 'home'));
      return;
    }

    if (operatingModel === 'independent') {
      setVenueMode('offsite');
      setVenueNameInput('');
      setVenueAddressInput('');
      setVenueCityInput('');
      setVenueStateInput('');
      setWorkspaceVenueIndex(-1);
    } else {
      setVenueMode('home');
      setVenueNameInput(homeDefaults.home_venue_name || '');
      setVenueAddressInput(homeDefaults.home_address || '');
      setVenueCityInput(homeDefaults.home_city || '');
      setVenueStateInput(homeDefaults.home_state || '');
      if (homeDefaults.home_capacity > 0) {
        setManualCapacity(homeDefaults.home_capacity);
      }
      if (homeDefaults.doors_time) {
        setDoorsOpen(homeDefaults.doors_time);
      }
      if (
        !seededHomeProdRef.current &&
        homeDefaults.default_production_cost > 0 &&
        plannerCostLedger.length === 0
      ) {
        seededHomeProdRef.current = true;
        setPlannerCostLedger([
          {
            id: `home-prod-${Date.now()}`,
            name: 'House Room / Production Cost',
            amount: String(homeDefaults.default_production_cost),
            type: 'expense',
            category: 'Venue/Production',
          },
        ]);
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    editingEventId,
    initialVenueName,
    initialVenueAddress,
    initialVenueCity,
    initialVenueState,
    initialVenueMode,
    operatingModel,
    homeDefaults.home_venue_name,
    homeDefaults.home_address,
    homeDefaults.home_city,
    homeDefaults.home_state,
    homeDefaults.home_capacity,
    homeDefaults.doors_time,
  ]);

  useEffect(() => {
    if (calendarSelectedDate instanceof Date && !isNaN(calendarSelectedDate.getTime())) {
      const nextIso = `${calendarSelectedDate.getFullYear()}-${String(calendarSelectedDate.getMonth() + 1).padStart(2, '0')}-${String(calendarSelectedDate.getDate()).padStart(2, '0')}`;
      setSessionDate(nextIso);
    }
  }, [calendarSelectedDate]);

  useEffect(() => {
    if (initialDoorsOpen) setDoorsOpen(initialDoorsOpen);
  }, [initialDoorsOpen]);

  useEffect(() => {
    if (initialShowStart) setShowStart(initialShowStart);
  }, [initialShowStart]);

  useEffect(() => {
    if (initialCurfew) setCurfewTime(initialCurfew);
  }, [initialCurfew]);

  // Step 2 local states
  const [addBandId, setAddBandId] = useState('');
  const [isUnlistedAct, setIsUnlistedAct] = useState(false);
  const [unlistedActName, setUnlistedActName] = useState('');
  const [unlistedActContact, setUnlistedActContact] = useState('');
  const [addGuarantee, setAddGuarantee] = useState('');
  const [addDealType, setAddDealType] = useState<'flat_guarantee' | 'door_split' | 'guarantee_vs_split'>('flat_guarantee');
  const [addSplitPct, setAddSplitPct] = useState('70');
  const [addStage, setAddStage] = useState('Main Stage');
  const [customDefaultStages, setCustomDefaultStages] = useState<string[]>([]);
  const [addSetStart, setAddSetStart] = useState('21:00');
  const [addSetEnd, setAddSetEnd] = useState('22:00');
  const [addLoadIn, setAddLoadIn] = useState('18:00');
  const [addContractState, setAddContractState] = useState('Pending');
  const [addContactMethod, setAddContactMethod] = useState('Email');
  const [addAutoContract, setAddAutoContract] = useState(true);
  const [activeDayFilter, setActiveDayFilter] = useState('All Days');

  // Reverse set-time calculator controls
  const [changeoverMins, setChangeoverMins] = useState<number>(15);
  const [headlinerMins, setHeadlinerMins] = useState<number>(45);
  const [supportMins, setSupportMins] = useState<number>(30);
  const [openerMins, setOpenerMins] = useState<number>(25);
  const [autoRecalcReverse, setAutoRecalcReverse] = useState<boolean>(true);
  const [draggedActId, setDraggedActId] = useState<string | null>(null);

  // Step 3 local states
  const [newCostName, setNewCostName] = useState('');
  const [newCostAmount, setNewCostAmount] = useState('');
  const [newCostCategory, setNewCostCategory] = useState('Sound/Audio');

  // Quick-Clone & Venue Defaults menu state
  const [showDefaultsMenu, setShowDefaultsMenu] = useState(false);
  const defaultsMenuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!showDefaultsMenu) return;
    const handleOutside = (e: MouseEvent) => {
      if (defaultsMenuRef.current && !defaultsMenuRef.current.contains(e.target as Node)) {
        setShowDefaultsMenu(false);
      }
    };
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setShowDefaultsMenu(false);
    };
    document.addEventListener('mousedown', handleOutside);
    window.addEventListener('keydown', handleKey);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      window.removeEventListener('keydown', handleKey);
    };
  }, [showDefaultsMenu]);

  const activeVenue = workspaceVenueIndex >= 0 ? (activeAllVenues[workspaceVenueIndex] || null) : null;
  const venueCapacity =
    manualCapacity > 0
      ? manualCapacity
      : activeVenue
        ? (parseInt(activeVenue?.capacity || '0', 10) || 0)
        : 0;

  const promoterScopeId = useMemo(
    () =>
      normalizeScopeId(userProfile?.id || userProfile?.promoter_id) ||
      resolveActiveAuthScopeId(),
    [userProfile?.id, userProfile?.promoter_id]
  );

  const favoriteRooms = useMemo<FavoriteRoomPreset[]>(
    () => extractFavoriteRooms(previousShows, activeAllVenues, promoterScopeId),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [previousShows, activeAllVenues, promoterScopeId, favoriteRoomsTick]
  );

  const handleApplyFavoriteRoom = (room: FavoriteRoomPreset) => {
    setVenueNameInput(room.name);
    setVenueAddressInput(room.address || '');
    setVenueCityInput(room.city || '');
    setVenueStateInput(room.state || '');
    if (room.capacity > 0) setManualCapacity(room.capacity);
    if (room.doors_time) setDoorsOpen(room.doors_time);
    const matchedIdx = activeAllVenues.findIndex(
      (v) => !v?.isFallback && String(v?.name || '').trim().toLowerCase() === room.name.toLowerCase()
    );
    setWorkspaceVenueIndex(matchedIdx >= 0 ? matchedIdx : -1);
    if (matchedIdx >= 0) setSelectedVenueIndex(matchedIdx);
    playLocalBeep(720, 'sine', 0.02);
  };

  const handleSaveCurrentRoomAsFavorite = () => {
    if (!venueNameInput.trim()) return;
    saveFavoriteRoom(promoterScopeId, {
      name: venueNameInput.trim(),
      address: venueAddressInput.trim(),
      city: venueCityInput.trim(),
      state: venueStateInput.trim(),
      capacity: venueCapacity,
      doors_time: doorsOpen,
    });
    setFavoriteRoomsTick((t) => t + 1);
    playLocalBeep(820, 'sine', 0.025);
    triggerNotification?.(`Saved "${venueNameInput.trim()}" to Favorite Rooms.`);
  };

  const handleHybridVenueModeToggle = (nextMode: 'home' | 'offsite') => {
    setVenueMode(nextMode);
    playLocalBeep(nextMode === 'home' ? 760 : 540, 'sine', 0.02);
    if (nextMode === 'home') {
      setVenueNameInput(homeDefaults.home_venue_name || '');
      setVenueAddressInput(homeDefaults.home_address || '');
      setVenueCityInput(homeDefaults.home_city || '');
      setVenueStateInput(homeDefaults.home_state || '');
      if (homeDefaults.home_capacity > 0) setManualCapacity(homeDefaults.home_capacity);
      if (homeDefaults.doors_time) setDoorsOpen(homeDefaults.doors_time);
    } else {
      setWorkspaceVenueIndex(-1);
      setVenueNameInput('');
      setVenueAddressInput('');
      setVenueCityInput('');
      setVenueStateInput('');
      setManualCapacity(0);
    }
  };

  const normalizeVenueStorageKey = (venueObj?: any): string => {
    const rawId = venueObj?.id ? String(venueObj.id).trim() : '';
    const rawName = venueObj?.name ? String(venueObj.name).trim().toLowerCase() : '';
    const seed = rawId && rawId !== 'no-stages-placeholder' ? rawId : rawName || 'custom_room';
    return seed.replace(/[^a-z0-9_-]+/gi, '_').slice(0, 64);
  };

  const activeVenueStorageKey = useMemo(
    () => normalizeVenueStorageKey(activeVenue),
    [activeVenue]
  );

  const [savedVenueDefaults, setSavedVenueDefaults] = useState<Record<string, VenueDefaultTemplate>>(() => {
    const raw = readScopedStorageItem(VENUE_DEFAULTS_STORAGE_BASE, promoterScopeId);
    if (!raw) return {};
    try {
      const parsed = JSON.parse(raw);
      return parsed && typeof parsed === 'object' ? parsed : {};
    } catch {
      return {};
    }
  });

  useEffect(() => {
    const raw = readScopedStorageItem(VENUE_DEFAULTS_STORAGE_BASE, promoterScopeId);
    if (!raw) {
      setSavedVenueDefaults({});
      return;
    }
    try {
      const parsed = JSON.parse(raw);
      setSavedVenueDefaults(parsed && typeof parsed === 'object' ? parsed : {});
    } catch {
      setSavedVenueDefaults({});
    }
  }, [promoterScopeId]);

  const activeVenueDefault = savedVenueDefaults[activeVenueStorageKey] || null;

  const availableStages = useMemo(() => {
    const base = ['Main Stage'];
    if (Array.isArray(activeVenue?.stages) && activeVenue.stages.length > 0) {
      activeVenue.stages.forEach((st: any) => {
        const nm = typeof st === 'string' ? st : st?.name;
        if (nm && !base.includes(nm)) base.push(nm);
      });
    } else if (plannerShowType === 'festival') {
      base.push('Stage B', 'Acoustic / Side Stage');
    } else {
      base.push('Second Room / Side Stage');
    }
    customDefaultStages.forEach((st) => {
      if (st && !base.includes(st)) base.push(st);
    });
    return base;
  }, [activeVenue, plannerShowType, customDefaultStages]);

  // Time parsing utilities for Reverse Set-Time Calculator & Overlap Detection
  const parseTimeToMinutes = (raw?: string): number | null => {
    if (!raw) return null;
    const trimmed = String(raw).trim();
    const ampmMatch = trimmed.match(/^(\d{1,2}):(\d{2})\s*(AM|PM)$/i);
    if (ampmMatch) {
      let h = parseInt(ampmMatch[1], 10);
      const m = parseInt(ampmMatch[2], 10);
      const period = ampmMatch[3].toUpperCase();
      if (period === 'PM' && h < 12) h += 12;
      if (period === 'AM' && h === 12) h = 0;
      return h * 60 + m;
    }
    const hhmm = trimmed.match(/^(\d{1,2}):(\d{2})/);
    if (!hhmm) return null;
    const h = parseInt(hhmm[1], 10);
    const m = parseInt(hhmm[2], 10);
    if (Number.isNaN(h) || Number.isNaN(m)) return null;
    return h * 60 + m;
  };

  const minutesToHHMM = (mins: number): string => {
    const normalized = ((Math.round(mins) % 1440) + 1440) % 1440;
    const h = Math.floor(normalized / 60);
    const m = normalized % 60;
    return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
  };

  const parseSetRangeMinutes = (rangeStr?: string, anchorStartMins?: number | null): { start: number; end: number } | null => {
    if (!rangeStr || !String(rangeStr).includes('-')) return null;
    const parts = String(rangeStr).split('-').map((p) => p.trim());
    if (parts.length < 2) return null;
    let s = parseTimeToMinutes(parts[0]);
    let e = parseTimeToMinutes(parts[1]);
    if (s === null || e === null) return null;
    const anchor = anchorStartMins ?? 12 * 60;
    // Normalize post-midnight sets (e.g. 00:15 - 01:00) relative to evening show anchor
    if (s < anchor - 360) s += 1440;
    if (e <= s) e += 1440;
    return { start: s, end: e };
  };

  const computeReverseSchedule = (list: any[]): any[] => {
    if (!Array.isArray(list) || list.length === 0) return list;
    const anchorStart = parseTimeToMinutes(showStart) ?? parseTimeToMinutes(doorsOpen) ?? 20 * 60;
    let curfewMins = parseTimeToMinutes(curfewTime) ?? (23 * 60 + 30);
    if (curfewMins <= anchorStart) curfewMins += 1440;

    // Group indices by day + stage so multi-stage bills calculate independently per stage
    const groups = new Map<string, number[]>();
    list.forEach((act, idx) => {
      const key = `${act.day || 1}::${(act.stage || 'Main Stage').trim()}`;
      const arr = groups.get(key) || [];
      arr.push(idx);
      groups.set(key, arr);
    });

    const next = list.map((act) => ({ ...act }));
    groups.forEach((indices) => {
      let cursorEnd = curfewMins;
      // Walk backward: last index in group is Headliner, second-to-last is Direct Support, earlier are Openers
      for (let gPos = indices.length - 1; gPos >= 0; gPos--) {
        const listIdx = indices[gPos];
        const distFromHeadliner = indices.length - 1 - gPos;
        const duration =
          distFromHeadliner === 0
            ? Math.max(15, headlinerMins)
            : distFromHeadliner === 1
              ? Math.max(15, supportMins)
              : Math.max(15, openerMins);
        const startMins = cursorEnd - duration;
        const endMins = cursorEnd;
        const roleLabel =
          distFromHeadliner === 0
            ? 'Headliner'
            : distFromHeadliner === 1
              ? 'Direct Support'
              : `Opener ${gPos + 1}`;
        next[listIdx] = {
          ...next[listIdx],
          set_time: `${minutesToHHMM(startMins)} - ${minutesToHHMM(endMins)}`,
          set_duration_mins: duration,
          slot_role: roleLabel,
          stage: next[listIdx].stage || 'Main Stage',
        };
        cursorEnd = startMins - Math.max(0, changeoverMins);
      }
    });
    return next;
  };

  const handleRunReverseCalculator = () => {
    if (plannerLineup.length === 0) {
      triggerNotification?.('Add at least one act first to calculate reverse set times.');
      return;
    }
    const scheduled = computeReverseSchedule(plannerLineup);
    setPlannerLineup(scheduled);
    playLocalBeep(880, 'sine', 0.04);
    triggerNotification?.(`⏱️ Reverse set times calculated from ${formatTimeStr(curfewTime)} curfew (${changeoverMins}m changeovers).`);
  };

  const handleMoveBand = (actId: string, direction: -1 | 1) => {
    setPlannerLineup((prev) => {
      const idx = prev.findIndex((a) => a.id === actId);
      if (idx < 0) return prev;
      const targetIdx = idx + direction;
      if (targetIdx < 0 || targetIdx >= prev.length) return prev;
      const copy = [...prev];
      const [moved] = copy.splice(idx, 1);
      copy.splice(targetIdx, 0, moved);
      return autoRecalcReverse ? computeReverseSchedule(copy) : copy;
    });
    playLocalBeep(640, 'sine', 0.02);
  };

  const handleDropBand = (targetActId: string) => {
    if (!draggedActId || draggedActId === targetActId) {
      setDraggedActId(null);
      return;
    }
    setPlannerLineup((prev) => {
      const fromIdx = prev.findIndex((a) => a.id === draggedActId);
      const toIdx = prev.findIndex((a) => a.id === targetActId);
      if (fromIdx < 0 || toIdx < 0) return prev;
      const copy = [...prev];
      const [moved] = copy.splice(fromIdx, 1);
      copy.splice(toIdx, 0, moved);
      return autoRecalcReverse ? computeReverseSchedule(copy) : copy;
    });
    setDraggedActId(null);
    playLocalBeep(720, 'sine', 0.02);
  };

  const handleUpdateActSetTime = (actId: string, nextSetTime: string) => {
    setPlannerLineup((prev) =>
      prev.map((a) => (a.id === actId ? { ...a, set_time: nextSetTime } : a))
    );
  };

  const handleUpdateActStage = (actId: string, nextStage: string) => {
    setPlannerLineup((prev) => {
      const updated = prev.map((a) => (a.id === actId ? { ...a, stage: nextStage } : a));
      return autoRecalcReverse ? computeReverseSchedule(updated) : updated;
    });
  };

  // Same-stage overlap conflict & curfew analysis
  const scheduleAudit = useMemo(() => {
    const anchorStart = parseTimeToMinutes(showStart) ?? parseTimeToMinutes(doorsOpen) ?? 20 * 60;
    const doorsMins = parseTimeToMinutes(doorsOpen) ?? 19 * 60;
    let curfewMins = parseTimeToMinutes(curfewTime) ?? (23 * 60 + 30);
    if (curfewMins <= anchorStart) curfewMins += 1440;

    const conflictsByActId: Record<string, string[]> = {};
    const conflictPairs: Array<{ a: string; b: string; stage: string }> = [];
    let totalMusicMins = 0;
    let curfewExceededActs: string[] = [];
    let preShowStartActs: string[] = [];

    const parsed = plannerLineup.map((act) => ({
      act,
      name: act.band_name || act.custom_name || 'TBA Artist',
      stage: (act.stage || 'Main Stage').trim(),
      day: act.day || 1,
      range: parseSetRangeMinutes(act.set_time, anchorStart),
    }));

    parsed.forEach((item) => {
      if (item.range) {
        totalMusicMins += Math.max(0, item.range.end - item.range.start);
        if (item.range.end > curfewMins) {
          curfewExceededActs.push(item.name);
        }
        if (item.range.start < doorsMins) {
          preShowStartActs.push(item.name);
        }
      }
    });

    for (let i = 0; i < parsed.length; i++) {
      for (let j = i + 1; j < parsed.length; j++) {
        const pA = parsed[i];
        const pB = parsed[j];
        if (!pA.range || !pB.range) continue;
        if (pA.day !== pB.day) continue;
        if (pA.stage.toLowerCase() !== pB.stage.toLowerCase()) continue;
        if (pA.range.start < pB.range.end && pB.range.start < pA.range.end) {
          conflictsByActId[pA.act.id] = [...(conflictsByActId[pA.act.id] || []), pB.name];
          conflictsByActId[pB.act.id] = [...(conflictsByActId[pB.act.id] || []), pA.name];
          conflictPairs.push({ a: pA.name, b: pB.name, stage: pA.stage });
        }
      }
    }

    const totalChangeoverMins = Math.max(0, plannerLineup.length - 1) * Math.max(0, changeoverMins);
    return {
      conflictsByActId,
      conflictPairs,
      curfewExceededActs,
      preShowStartActs,
      totalRuntimeMins: totalMusicMins > 0 ? totalMusicMins + totalChangeoverMins : plannerLineup.length * 45,
    };
  }, [plannerLineup, showStart, doorsOpen, curfewTime, changeoverMins]);
  
  // Calculations (Single Door Price vs. Blended Advance / Door / VIP Tiers)
  const pricingProjection = useMemo(() => {
    const safeDoor = Math.max(0, Number(ticketPrice) || 0);
    const safeAdv = Math.max(0, Number(advancePrice) || 0);
    const safeVip = Math.max(0, Number(vipPrice) || 0);
    const safeVipCap = Math.max(0, Math.floor(Number(vipCap) || 0));

    if (!useTicketTiers) {
      const tix = safeDoor > 0 ? Math.ceil(proposedBudget / safeDoor) : 0;
      const pct = venueCapacity > 0 ? Math.round((tix / venueCapacity) * 100) : 0;
      return {
        effectiveAvgPrice: safeDoor,
        breakEvenTix: tix,
        breakEvenPercent: pct,
        advBreakEven: 0,
        doorBreakEven: tix,
        vipBreakEven: 0,
        hasVip: false,
      };
    }

    const activeAdv = safeAdv > 0 ? safeAdv : safeDoor;
    const activeDoor = safeDoor > 0 ? safeDoor : activeAdv;
    const hasVip = safeVip > 0;
    const gaBlended = activeAdv * 0.6 + activeDoor * 0.4;

    let effectiveAvgPrice = gaBlended;
    if (hasVip) {
      if (safeVipCap > 0 && venueCapacity > 0) {
        const clampedVip = Math.min(safeVipCap, venueCapacity);
        const remainingGa = Math.max(0, venueCapacity - clampedVip);
        effectiveAvgPrice = (clampedVip * safeVip + remainingGa * gaBlended) / venueCapacity;
      } else {
        effectiveAvgPrice = activeAdv * 0.55 + activeDoor * 0.35 + safeVip * 0.1;
      }
    }

    const breakEvenTix = effectiveAvgPrice > 0 ? Math.ceil(proposedBudget / effectiveAvgPrice) : 0;
    const breakEvenPercent = venueCapacity > 0 ? Math.round((breakEvenTix / venueCapacity) * 100) : 0;
    const advBreakEven = activeAdv > 0 ? Math.ceil(proposedBudget / activeAdv) : 0;
    const doorBreakEven = activeDoor > 0 ? Math.ceil(proposedBudget / activeDoor) : 0;
    const vipBreakEven = hasVip && safeVip > 0 ? Math.ceil(proposedBudget / safeVip) : 0;

    return {
      effectiveAvgPrice,
      breakEvenTix,
      breakEvenPercent,
      advBreakEven,
      doorBreakEven,
      vipBreakEven,
      hasVip,
    };
  }, [useTicketTiers, ticketPrice, advancePrice, vipPrice, vipCap, proposedBudget, venueCapacity]);

  const breakEvenTix = pricingProjection.breakEvenTix;
  const breakEvenPercent = pricingProjection.breakEvenPercent;
  
  const actualSpent = plannerCostLedger.reduce((sum, item) => sum + (parseFloat(item.amount ?? item.estimated_cost) || 0), 0) + 
                      plannerLineup.reduce((sum, item) => sum + (parseFloat(item.guarantee_amount ?? item.guarantee) || 0), 0);
  const remainingReserve = proposedBudget - actualSpent;

  const buildActiveTicketTiers = (): TicketTier[] | undefined => {
    if (!useTicketTiers) return undefined;
    const tiers: TicketTier[] = [];
    const safeAdv = Math.max(0, Number(advancePrice) || 0);
    const safeDoor = Math.max(0, Number(ticketPrice) || 0);
    const safeVip = Math.max(0, Number(vipPrice) || 0);
    const safeVipCap = Math.max(0, Math.floor(Number(vipCap) || 0));

    if (safeAdv > 0) {
      tiers.push({
        id: 'tier_advance',
        name: 'Advance / Presale',
        price: safeAdv,
        capacity: venueCapacity > 0 ? Math.max(0, venueCapacity - safeVipCap) : undefined,
        sold: 0,
        description: 'Early / advance online presale admission',
      });
    }
    if (safeDoor > 0) {
      tiers.push({
        id: 'tier_door',
        name: 'Door / General Admission',
        price: safeDoor,
        capacity: venueCapacity > 0 ? Math.max(0, venueCapacity - safeVipCap) : undefined,
        sold: 0,
        description: 'Day-of-show door ticket',
      });
    }
    if (safeVip > 0) {
      tiers.push({
        id: 'tier_vip',
        name: 'VIP Package',
        price: safeVip,
        capacity: safeVipCap > 0 ? safeVipCap : undefined,
        sold: 0,
        description: safeVipCap > 0 ? `Limited VIP allocation (${safeVipCap} cap)` : 'VIP upgrade & priority entry',
      });
    }
    return tiers.length > 0 ? tiers : undefined;
  };

  const handleSaveVenueDefault = () => {
    const venueName = activeVenue?.name || 'Custom Room';
    const template: VenueDefaultTemplate = {
      venueKey: activeVenueStorageKey,
      venueName,
      capacity: venueCapacity,
      doorsOpen,
      showStart,
      curfewTime,
      defaultStages: availableStages,
      defaultStage: addStage || 'Main Stage',
      expenses: plannerCostLedger.map((item) => ({
        name: String(item.name || 'Expense'),
        amount: String(item.amount ?? item.estimated_cost ?? '0'),
        category: String(item.category || 'Other'),
      })),
      updatedAt: new Date().toISOString(),
    };
    const nextMap = { ...savedVenueDefaults, [activeVenueStorageKey]: template };
    setSavedVenueDefaults(nextMap);
    const saved = writeScopedStorageItem(
      VENUE_DEFAULTS_STORAGE_BASE,
      promoterScopeId,
      JSON.stringify(nextMap)
    );
    playLocalBeep(820, 'sine', 0.03);
    setShowDefaultsMenu(false);
    triggerNotification?.(
      saved
        ? `Saved "${venueName}" venue default (${template.capacity} cap, ${template.expenses.length} expenses).`
        : `Saved "${venueName}" default for this session.`
    );
  };

  const handleLoadVenueDefault = (template: VenueDefaultTemplate) => {
    if (!template) return;
    const matchedIdx = activeAllVenues.findIndex((v) => !v?.isFallback && normalizeVenueStorageKey(v) === template.venueKey);
    if (matchedIdx >= 0) {
      setWorkspaceVenueIndex(matchedIdx);
      setSelectedVenueIndex(matchedIdx);
    } else if (template.capacity > 0) {
      setManualCapacity(template.capacity);
    }
    if (template.capacity > 0) setManualCapacity(template.capacity);
    if (template.doorsOpen) setDoorsOpen(template.doorsOpen);
    if (template.showStart) setShowStart(template.showStart);
    if (template.curfewTime) setCurfewTime(template.curfewTime);
    if (Array.isArray(template.defaultStages) && template.defaultStages.length > 0) {
      setCustomDefaultStages(template.defaultStages);
    }
    if (template.defaultStage) setAddStage(template.defaultStage);
    if (Array.isArray(template.expenses) && template.expenses.length > 0) {
      setPlannerCostLedger(
        template.expenses.map((exp, idx) => ({
          id: `vdef-${Date.now()}-${idx}`,
          name: exp.name,
          amount: exp.amount,
          type: 'expense',
          category: exp.category || 'Other',
        }))
      );
    }
    playLocalBeep(760, 'sine', 0.03);
    setShowDefaultsMenu(false);
    triggerNotification?.(`Loaded venue defaults for "${template.venueName}".`);
  };

  const cloneablePreviousShows = useMemo(() => {
    if (!Array.isArray(previousShows)) return [];
    return previousShows
      .filter((s) => s && s.id && s.id !== editingEventId)
      .slice(0, 6);
  }, [previousShows, editingEventId]);

  const handleClonePreviousShow = (show: any) => {
    if (!show) return;
    const orig = show.original || show;
    const targetVenueId = orig.venue_id;
    const targetVenueName = String(show.venueName || orig.venue_name || '').toLowerCase();
    const matchedVenueIdx = activeAllVenues.findIndex((v: any) => {
      if (v?.isFallback) return false;
      if (targetVenueId && v.id && String(v.id) === String(targetVenueId)) return true;
      const vn = String(v.name || '').toLowerCase();
      return Boolean(targetVenueName && vn && (vn.includes(targetVenueName) || targetVenueName.includes(vn)));
    });
    if (matchedVenueIdx >= 0) {
      setWorkspaceVenueIndex(matchedVenueIdx);
      setSelectedVenueIndex(matchedVenueIdx);
    }
    const clonedCap = Number(orig.capacity || 0) || 0;
    if (clonedCap > 0) setManualCapacity(clonedCap);

    const clonedDoors = show.times?.doors || orig.doors_time;
    const clonedStart = show.times?.set_time || orig.show_start || orig.set_time;
    const clonedCurfew = show.times?.curfew || orig.curfew_time;
    if (clonedDoors) setDoorsOpen(clonedDoors);
    if (clonedStart) setShowStart(clonedStart);
    if (clonedCurfew) setCurfewTime(clonedCurfew);

    const clonedPrice = Number(orig.ticket_price || 0);
    if (clonedPrice > 0) setTicketPrice(clonedPrice);

    const clonedBudget = Number(orig.proposed_budget || orig.breakeven_expenses || 0);
    if (clonedBudget > 0) setProposedBudget(clonedBudget);

    if (Array.isArray(orig.ticket_tiers) && orig.ticket_tiers.length > 0) {
      setUseTicketTiers(true);
      const adv = orig.ticket_tiers.find((t: any) => /adv|presale|early/i.test(String(t?.name || '')));
      const door = orig.ticket_tiers.find((t: any) => /door|ga|general/i.test(String(t?.name || '')));
      const vip = orig.ticket_tiers.find((t: any) => /vip/i.test(String(t?.name || '')));
      if (door?.price) setTicketPrice(Number(door.price));
      if (adv?.price) setAdvancePrice(Number(adv.price));
      setVipPrice(vip?.price ? Number(vip.price) : 0);
      setVipCap(vip?.capacity ? Number(vip.capacity) : 0);
    }

    if (Array.isArray(orig.cost_ledger) && orig.cost_ledger.length > 0) {
      setPlannerCostLedger(
        orig.cost_ledger.map((item: any, idx: number) => ({
          id: `clone-${Date.now()}-${idx}`,
          name: item.name || 'Expense',
          amount: String(item.amount ?? item.estimated_cost ?? '0'),
          type: item.type || 'expense',
          category: item.category || 'Other',
        }))
      );
    }

    if (Array.isArray(orig.lineup) && orig.lineup.length > 0) {
      const stages = Array.from(
        new Set(orig.lineup.map((a: any) => String(a?.stage || '').trim()).filter(Boolean))
      ) as string[];
      if (stages.length > 0) {
        setCustomDefaultStages(stages);
        setAddStage(stages[0]);
      }
    }

    playLocalBeep(860, 'sine', 0.03);
    setShowDefaultsMenu(false);
    triggerNotification?.(`Cloned logistics, pricing & expenses from "${show.name || orig.name || 'previous show'}".`);
  };

  const handleAddBand = () => {
    if (isUnlistedAct) {
      if (!unlistedActName.trim()) return;
    } else if (!addBandId && !addGuarantee) {
      return;
    }

    const band = !isUnlistedAct ? bands.find(b => b.id === addBandId) : null;
    const bandDisplayName = isUnlistedAct
      ? unlistedActName.trim()
      : (band ? band.name : 'TBA Artist');
    const numericGuarantee = parseFloat(addGuarantee) || 0;
    const numericSplit = Math.min(100, Math.max(0, parseFloat(addSplitPct) || 70));
    const normalizedStatus: 'pending' | 'accepted' | 'renegotiating' =
      addContractState === 'Signed'
        ? 'accepted'
        : addContractState === 'Issued'
          ? 'renegotiating'
          : 'pending';
    const normalizedContact: 'email' | 'text' | 'phone' =
      addContactMethod === 'SMS'
        ? 'text'
        : addContactMethod === 'Agent'
          ? 'phone'
          : 'email';
    const activeDayNum = activeDayFilter.startsWith('Day ')
      ? parseInt(activeDayFilter.replace('Day ', ''), 10) || 1
      : 1;
    const trimmedUnlistedContact = isUnlistedAct ? unlistedActContact.trim() : '';

    const newAct = {
      id: Date.now().toString(),
      band_id: isUnlistedAct ? `unlisted_${Date.now()}` : (addBandId || `external_${Date.now()}`),
      band_name: bandDisplayName,
      custom_name: bandDisplayName,
      is_unlisted: isUnlistedAct,
      unlisted_contact: trimmedUnlistedContact,
      guarantee: addGuarantee,
      guarantee_amount: numericGuarantee,
      deal_type: addDealType,
      door_split_percentage: addDealType === 'flat_guarantee' ? 0 : numericSplit,
      stage: addStage || 'Main Stage',
      set_time: `${addSetStart} - ${addSetEnd}`,
      load_in: addLoadIn,
      load_in_time: addLoadIn,
      day: activeDayNum,
      status: normalizedStatus,
      contract_state: addContractState,
      primary_contact_method: normalizedContact,
      contact_method: addContactMethod,
      auto_contract: addAutoContract,
      contact_details: trimmedUnlistedContact,
      travel: '',
      rider: '',
      notes: '',
    };

    const nextList = [...plannerLineup, newAct];
    setPlannerLineup(autoRecalcReverse ? computeReverseSchedule(nextList) : nextList);
    setAddBandId('');
    setUnlistedActName('');
    setUnlistedActContact('');
    setAddGuarantee('');
    setAddSetStart('21:00');
    setAddSetEnd('22:00');
    setAddLoadIn('18:00');
    playLocalBeep(800, 'sine', 0.02);
  };

  const handleRemoveBand = (id: string) => {
    const remaining = plannerLineup.filter(b => b.id !== id);
    setPlannerLineup(autoRecalcReverse ? computeReverseSchedule(remaining) : remaining);
    playLocalBeep(300, 'square', 0.05);
  };

  const handleAddCost = () => {
    if (!newCostName || !newCostAmount) return;
    setPlannerCostLedger([...plannerCostLedger, {
      id: Date.now().toString(),
      name: newCostName,
      amount: newCostAmount,
      type: 'expense',
      category: newCostCategory
    }]);
    setNewCostName('');
    setNewCostAmount('');
    playLocalBeep(700, 'sine', 0.02);
  };

  const handleRemoveCost = (id: string) => {
    setPlannerCostLedger(plannerCostLedger.filter(c => c.id !== id));
    playLocalBeep(300, 'square', 0.05);
  };

  const copyRunningOrder = () => {
    const text = plannerLineup.map((b, i) => {
      const setTime = formatTimeStr(b.set_time);
      const loadIn = (b.load_in || b.load_in_time) ? ` (Load-In: ${formatTimeStr(b.load_in || b.load_in_time)})` : '';
      const stageTag = b.stage ? ` [${b.stage}]` : '';
      return `${i+1}. ${b.band_name || b.custom_name || 'TBA Artist'}${stageTag} - Set: ${setTime}${loadIn} (Status: ${b.status})`;
    }).join('\n');
    navigator.clipboard.writeText(`RUNNING ORDER (Doors ${formatTimeStr(doorsOpen)} | Curfew ${formatTimeStr(curfewTime)}):\n${text}`);
    playLocalBeep(900, 'sine', 0.05);
    triggerNotification?.('📋 Running order copied to clipboard.');
  };

  const formattedSessionHeaderDate = formatDateWithPreference(
    sessionDate || calendarSelectedDate,
    localePrefs.dateFormat,
    'weekday-long'
  );

  const compactStatusDate = formatDateWithPreference(
    sessionDate || calendarSelectedDate,
    localePrefs.dateFormat,
    'short'
  );

  const formattedLiveRemaining =
    remainingReserve >= 0
      ? `${formatCurrency(remainingReserve, activeCurrency, { maximumFractionDigits: 0 })} Left`
      : `-${formatCurrency(Math.abs(remainingReserve), activeCurrency, { maximumFractionDigits: 0 })} Over`;

  const filteredRosterLineup = plannerLineup.filter((act) => {
    if (plannerShowType !== 'festival' || activeDayFilter === 'All Days') return true;
    const targetDay = parseInt(activeDayFilter.replace('Day ', ''), 10);
    return !targetDay || (act.day || 1) === targetDay;
  });

  const buildWorkspacePayload = (status: 'draft' | 'active'): WorkspaceSubmitPayload => {
    const resolvedIsHome =
      operatingModel === 'venue'
        ? true
        : operatingModel === 'independent'
          ? false
          : venueMode === 'home';
    return {
      sessionDate,
      doorsOpen,
      showStart,
      curfewTime,
      manualCapacity: venueCapacity,
      ticketPrice,
      ticketTiers: buildActiveTicketTiers(),
      proposedBudget,
      currency: activeCurrency,
      selectedVenueIndex: workspaceVenueIndex,
      venueName: venueNameInput.trim() || activeVenue?.name || '',
      venueAddress: venueAddressInput.trim() || activeVenue?.address || '',
      venueCity: venueCityInput.trim() || activeVenue?.city || '',
      venueState: venueStateInput.trim() || activeVenue?.state || '',
      venueMode: resolvedIsHome ? 'home' : 'offsite',
      isHomeVenue: resolvedIsHome,
      status,
    };
  };

  const selectedAnchorVenue =
    workspaceVenueIndex >= 0 && activeAllVenues[workspaceVenueIndex] && !activeAllVenues[workspaceVenueIndex].isFallback
      ? activeAllVenues[workspaceVenueIndex]
      : null;

  return (
    <div className="w-full min-h-0 flex-1 bg-[#090a0f] flex flex-col p-4 font-sans text-amber-300 border border-zinc-800/90 rounded-2xl overflow-hidden relative">
      <div className="absolute inset-0 bg-[radial-gradient(#eab30805_1px,transparent_1px)] [background-size:16px_16px] pointer-events-none" />
      
      {/* Top Header */}
      <div className="flex justify-between items-center mb-4 relative z-10">
        <button onClick={onClose} className="text-zinc-500 hover:text-amber-400 transition-colors cursor-pointer">
          <X className="w-6 h-6" />
        </button>
        <div className="text-center flex-1 min-w-0 px-2">
          <h2 className="text-2xl sm:text-3xl font-mono uppercase tracking-widest font-black text-center text-amber-400 mb-0.5 truncate">
            {plannerEventName || 'UNTITLED GIG'}
          </h2>
          <p className="text-xs text-zinc-500 font-mono tracking-widest uppercase">
            {formattedSessionHeaderDate}
          </p>
        </div>
        {promoterViewMode !== 'simple' ? (
          <button
            onClick={() => {
              setUse24Hour(!use24Hour);
              playLocalBeep(600, 'sine', 0.02);
            }}
            className="px-2.5 py-1 bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 rounded-lg text-zinc-400 hover:text-amber-400 transition-all text-[10px] font-mono font-bold tracking-wider cursor-pointer"
            title="Toggle Time Format (12h/24h)"
          >
            {use24Hour ? '24HR' : '12HR'}
          </button>
        ) : (
          <div className="w-10" />
        )}
      </div>

      {/* Sticky Navigation + Live Status Bar (Visible Across All 3 Tabs) */}
      <div className="sticky top-0 z-20 bg-[#090a0f]/95 backdrop-blur-sm pb-3 shrink-0 space-y-2">
        <div className="grid grid-cols-3 w-full border border-zinc-800/90 bg-[#0d1017] text-[11px] sm:text-xs rounded-xl shadow-lg overflow-hidden">
          {[
            { step: 1, label: '1. BASICS' },
            { step: 2, label: '2. LINEUP' },
            { step: 3, label: '3. BUDGET' }
          ].map((s, sIdx) => (
            <button
              key={`${s.step}-${sIdx}`}
              type="button"
              onClick={() => { setActiveStep(s.step as 1|2|3); playLocalBeep(400 + s.step * 100, 'sine', 0.02); }}
              className={`py-2.5 px-2 text-center transition-all duration-200 font-mono font-black uppercase tracking-wider whitespace-nowrap cursor-pointer ${
                activeStep === s.step 
                  ? 'bg-amber-500/15 text-amber-300 border-b-2 border-amber-400' 
                  : 'text-zinc-500 hover:text-amber-300 hover:bg-amber-950/20'
              }`}
            >
              {s.label}
            </button>
          ))}
        </div>

        {/* Live Single-Line Summary Bar */}
        <div
          aria-live="polite"
          className="w-full overflow-x-auto no-scrollbar rounded-lg border border-zinc-800/80 bg-[#0d1017]/95 px-3 py-1.5"
        >
          <div className="flex items-center justify-center sm:justify-between gap-2 text-[10.5px] sm:text-[11px] font-mono whitespace-nowrap">
            <div className="flex items-center gap-1.5 sm:gap-2 text-zinc-300">
              <span className="text-amber-300 font-bold">{compactStatusDate}</span>
              <span className="text-zinc-600">•</span>
              <span className="tabular-nums text-zinc-200">{venueCapacity} Cap</span>
              <span className="text-zinc-600">•</span>
              <span className="tabular-nums text-zinc-200">
                {plannerLineup.length} {plannerLineup.length === 1 ? 'Act' : 'Acts'}
              </span>
              <span className="text-zinc-600 sm:hidden">•</span>
            </div>
            <span
              className={`font-black tabular-nums ${
                remainingReserve >= 0 ? 'text-emerald-400' : 'text-rose-400'
              }`}
            >
              {formattedLiveRemaining}
            </span>
          </div>
        </div>
      </div>

      <div className="flex-1 overflow-y-auto relative z-10 custom-scrollbar pb-4">
        <AnimatePresence mode="wait">
          {activeStep === 1 && (
            <motion.div 
              key="step1"
              initial={{ opacity: 0, x: -10 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: 10 }}
              className="space-y-4 max-w-3xl mx-auto"
            >
              <div className="space-y-3">
                <div className="bg-zinc-950 p-4 border border-zinc-900 rounded-lg shadow-inner">
                  <div className="flex items-center justify-between gap-2 mb-1.5">
                    <label className="block text-[10px] text-zinc-500 uppercase tracking-widest font-bold">Event Name</label>
                    {/* Quick-Clone & Venue Defaults Dropdown */}
                    <div ref={defaultsMenuRef} className="relative">
                      <button
                        type="button"
                        onClick={() => {
                          setShowDefaultsMenu((prev) => !prev);
                          playLocalBeep(540, 'sine', 0.015);
                        }}
                        className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border text-[10px] font-mono font-bold uppercase tracking-wider transition-colors cursor-pointer whitespace-nowrap ${
                          showDefaultsMenu
                            ? 'bg-amber-500/15 border-amber-400/50 text-amber-300'
                            : 'bg-[#0d1017] border-zinc-800 text-zinc-300 hover:border-amber-500/40 hover:text-amber-300'
                        }`}
                      >
                        <CopyPlus className="w-3 h-3 shrink-0" />
                        <span>Clone / Defaults</span>
                        <ChevronDown className={`w-3 h-3 shrink-0 transition-transform ${showDefaultsMenu ? 'rotate-180' : ''}`} />
                      </button>

                      {showDefaultsMenu && (
                        <div className="absolute right-0 mt-1.5 w-72 max-w-[calc(100vw-2.5rem)] bg-[#0d1017] border border-zinc-700/90 rounded-xl shadow-2xl p-2 z-30 space-y-1.5">
                          <div className="px-2 py-1 text-[9px] font-mono font-bold uppercase tracking-widest text-zinc-500">
                            Venue Defaults ({activeVenue?.name || 'Custom Room'})
                          </div>
                          <button
                            type="button"
                            onClick={handleSaveVenueDefault}
                            className="w-full flex items-center gap-2 px-2.5 py-2 rounded-lg text-left text-[11px] font-mono text-amber-300 hover:bg-amber-500/10 border border-transparent hover:border-amber-500/25 transition-colors cursor-pointer"
                          >
                            <BookmarkCheck className="w-3.5 h-3.5 shrink-0 text-amber-400" />
                            <div className="min-w-0 flex-1">
                              <div className="font-bold truncate">Save as Venue Default</div>
                              <div className="text-[9px] text-zinc-500 truncate">
                                Cap, times, stages &amp; {plannerCostLedger.length} expense{plannerCostLedger.length === 1 ? '' : 's'}
                              </div>
                            </div>
                          </button>

                          {activeVenueDefault ? (
                            <button
                              type="button"
                              onClick={() => handleLoadVenueDefault(activeVenueDefault)}
                              className="w-full flex items-center gap-2 px-2.5 py-2 rounded-lg text-left text-[11px] font-mono text-emerald-300 hover:bg-emerald-500/10 border border-emerald-500/20 transition-colors cursor-pointer"
                            >
                              <Download className="w-3.5 h-3.5 shrink-0 text-emerald-400" />
                              <div className="min-w-0 flex-1">
                                <div className="font-bold truncate">Load Venue Default</div>
                                <div className="text-[9px] text-zinc-400 truncate">
                                  {activeVenueDefault.capacity} Cap • {activeVenueDefault.doorsOpen} Doors • {activeVenueDefault.expenses.length} exp
                                </div>
                              </div>
                            </button>
                          ) : (
                            <div className="px-2.5 py-1.5 text-[10px] font-mono text-zinc-600">
                              No saved default for this venue yet.
                            </div>
                          )}

                          {Object.values(savedVenueDefaults).filter((d) => d.venueKey !== activeVenueStorageKey).length > 0 && (
                            <div className="pt-1 border-t border-zinc-800/80 space-y-1">
                              <div className="px-2 py-0.5 text-[9px] font-mono font-bold uppercase tracking-widest text-zinc-500">
                                Other Saved Venues
                              </div>
                              {Object.values(savedVenueDefaults)
                                .filter((d) => d.venueKey !== activeVenueStorageKey)
                                .slice(0, 4)
                                .map((tpl) => (
                                  <button
                                    key={tpl.venueKey}
                                    type="button"
                                    onClick={() => handleLoadVenueDefault(tpl)}
                                    className="w-full flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg text-left text-[10.5px] font-mono text-zinc-300 hover:bg-zinc-800/80 transition-colors cursor-pointer"
                                  >
                                    <span className="truncate">{tpl.venueName}</span>
                                    <span className="text-[9px] text-zinc-500 shrink-0">{tpl.capacity} cap</span>
                                  </button>
                                ))}
                            </div>
                          )}

                          {cloneablePreviousShows.length > 0 && (
                            <div className="pt-1 border-t border-zinc-800/80 space-y-1">
                              <div className="px-2 py-0.5 text-[9px] font-mono font-bold uppercase tracking-widest text-zinc-500">
                                Clone Previous Show
                              </div>
                              <div className="max-h-40 overflow-y-auto custom-scrollbar space-y-0.5">
                                {cloneablePreviousShows.map((show) => (
                                  <button
                                    key={show.id}
                                    type="button"
                                    onClick={() => handleClonePreviousShow(show)}
                                    className="w-full flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg text-left text-[10.5px] font-mono text-zinc-300 hover:bg-zinc-800/80 hover:text-amber-300 transition-colors cursor-pointer"
                                  >
                                    <div className="min-w-0">
                                      <div className="truncate font-bold">{show.name || show.original?.name || 'Untitled Show'}</div>
                                      <div className="text-[9px] text-zinc-500 truncate">
                                        {show.venueName || show.original?.venue_name || 'Venue TBA'}
                                      </div>
                                    </div>
                                    <span className="text-[9px] text-zinc-500 shrink-0">
                                      {show.dateString || show.original?.date || ''}
                                    </span>
                                  </button>
                                ))}
                              </div>
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  </div>
                  <input
                    type="text"
                    value={plannerEventName}
                    onChange={(e) => setPlannerEventName(e.target.value)}
                    placeholder="Enter event name..."
                    className="w-full bg-black border border-zinc-800 rounded px-3 py-2 text-yellow-400 focus:outline-none focus:border-yellow-500/50 text-sm font-mono"
                  />
                </div>

                <div className="bg-[#0d1017] border border-zinc-800/90 rounded-xl p-3.5 space-y-2.5">
                  <div className="text-[10px] font-mono font-bold tracking-widest text-zinc-400 uppercase">⚡ CORE LOGISTICS FRAME</div>
                  <div className="grid grid-cols-2 md:grid-cols-4 gap-2.5">
                    <div className="min-w-0">
                      <label className="block text-[9px] text-zinc-500 uppercase tracking-widest mb-1 font-bold whitespace-nowrap truncate">Session Date</label>
                      <input 
                        type="date"
                        value={sessionDate}
                        onChange={(e) => setSessionDate(e.target.value)}
                        style={{ colorScheme: 'dark' }}
                        className="nexus-date-input w-full bg-black border border-zinc-800 rounded-lg px-2.5 py-2 text-amber-300 focus:outline-none focus:border-amber-400/60 text-xs font-mono"
                      />
                    </div>
                    <div className="min-w-0">
                      <label className="block text-[9px] text-zinc-500 uppercase tracking-widest mb-1 font-bold whitespace-nowrap truncate">Doors Open</label>
                      <TimePickerInput
                        value={doorsOpen}
                        onChange={setDoorsOpen}
                        ariaLabel="Doors Open"
                      />
                    </div>
                    <div className="min-w-0">
                      <label className="block text-[9px] text-zinc-500 uppercase tracking-widest mb-1 font-bold whitespace-nowrap truncate">Show Start</label>
                      <TimePickerInput
                        value={showStart}
                        onChange={setShowStart}
                        ariaLabel="Show Start"
                      />
                    </div>
                    <div className="min-w-0">
                      <label className="block text-[9px] text-amber-400 uppercase tracking-widest mb-1 font-bold whitespace-nowrap truncate">Venue Curfew</label>
                      <TimePickerInput
                        value={curfewTime}
                        onChange={setCurfewTime}
                        ariaLabel="Venue Curfew"
                        borderClass="border-amber-500/40 focus-within:border-amber-400"
                      />
                    </div>
                  </div>
                </div>

                {promoterViewMode !== 'simple' && (
                  <div className="bg-zinc-950 p-4 border border-zinc-900 rounded-lg shadow-inner">
                    <label className="block text-[10px] text-zinc-500 uppercase tracking-widest mb-2 font-bold">Format Select</label>
                    <div className="flex gap-2">
                      <button
                        onClick={() => setPlannerShowType('standard')}
                        className={`flex-1 py-2 text-xs uppercase font-bold tracking-widest rounded border transition-all ${
                          plannerShowType === 'standard' ? 'bg-yellow-500 text-black border-yellow-500' : 'bg-black text-zinc-500 border-zinc-800 hover:border-zinc-700'
                        }`}
                      >
                        Club Show
                      </button>
                      <button
                        onClick={() => setPlannerShowType('festival')}
                        className={`flex-1 py-2 text-xs uppercase font-bold tracking-widest rounded border transition-all ${
                          plannerShowType === 'festival' ? 'bg-yellow-500 text-black border-yellow-500' : 'bg-black text-zinc-500 border-zinc-800 hover:border-zinc-700'
                        }`}
                      >
                        Festival
                      </button>
                    </div>
                    
                    {plannerShowType === 'festival' && (
                      <div className="mt-4 pt-4 border-t border-zinc-800/50">
                        <label className="block text-[10px] text-zinc-500 uppercase tracking-widest mb-1.5 font-bold">Festival Duration (Days)</label>
                        <input
                          type="number"
                          min="1"
                          value={festivalDuration}
                          onChange={(e) => setFestivalDuration(Number(e.target.value))}
                          className="w-full bg-black border border-zinc-800 rounded px-3 py-2 text-yellow-400 focus:outline-none focus:border-yellow-500/50 text-sm font-mono"
                        />
                      </div>
                    )}
                  </div>
                )}

                {/* Adaptive Venue & Room Details Card */}
                <div className="bg-[#0d1017] p-3.5 border border-zinc-800/90 rounded-xl shadow-inner space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <label className="text-[10px] text-amber-400 uppercase tracking-widest font-black">
                        Venue &amp; Room Details
                      </label>
                      {operatingModel === 'venue' && (
                        <span className="text-[9px] font-mono font-bold uppercase tracking-wider px-2 py-0.5 rounded bg-amber-500/15 border border-amber-500/35 text-amber-300">
                          Home Venue Pre-filled
                        </span>
                      )}
                      {operatingModel === 'independent' && (
                        <span className="text-[9px] font-mono font-bold uppercase tracking-wider px-2 py-0.5 rounded bg-zinc-900 border border-zinc-800 text-zinc-400">
                          Roaming / Independent
                        </span>
                      )}
                    </div>

                    {/* Hybrid 1-Tap Home / Off-Site Toggle */}
                    {operatingModel === 'hybrid' && (
                      <div className="inline-flex items-center p-0.5 rounded-lg bg-black border border-zinc-800">
                        <button
                          type="button"
                          onClick={() => handleHybridVenueModeToggle('home')}
                          className={`px-2.5 py-1 rounded-md text-[9.5px] font-mono font-black uppercase tracking-wider transition-all cursor-pointer whitespace-nowrap ${
                            venueMode === 'home'
                              ? 'bg-amber-400 text-black'
                              : 'text-zinc-400 hover:text-zinc-200'
                          }`}
                        >
                          Home Venue
                        </button>
                        <button
                          type="button"
                          onClick={() => handleHybridVenueModeToggle('offsite')}
                          className={`px-2.5 py-1 rounded-md text-[9.5px] font-mono font-black uppercase tracking-wider transition-all cursor-pointer whitespace-nowrap ${
                            venueMode === 'offsite'
                              ? 'bg-zinc-200 text-black'
                              : 'text-zinc-400 hover:text-zinc-200'
                          }`}
                        >
                          Off-Site / Third-Party
                        </button>
                      </div>
                    )}
                  </div>

                  {/* Favorite Rooms Quick-Pick (Independent or Hybrid Off-Site) */}
                  {(operatingModel === 'independent' ||
                    (operatingModel === 'hybrid' && venueMode === 'offsite')) &&
                    favoriteRooms.length > 0 && (
                      <div className="space-y-1.5">
                        <div className="text-[9px] font-mono uppercase tracking-widest text-zinc-500 font-bold">
                          Favorite Rooms Quick-Pick
                        </div>
                        <div className="flex flex-wrap gap-1.5">
                          {favoriteRooms.map((room) => {
                            const isPicked =
                              venueNameInput.trim().toLowerCase() === room.name.toLowerCase();
                            return (
                              <button
                                key={room.key}
                                type="button"
                                onClick={() => handleApplyFavoriteRoom(room)}
                                className={`px-2.5 py-1 rounded-lg border text-[10px] font-mono font-bold transition-all cursor-pointer flex items-center gap-1.5 ${
                                  isPicked
                                    ? 'bg-amber-500/20 border-amber-400/70 text-amber-200'
                                    : 'bg-black border-zinc-800 text-zinc-300 hover:border-amber-500/45 hover:text-amber-300'
                                }`}
                              >
                                <span className="truncate max-w-[160px]">{room.name}</span>
                                {room.city && (
                                  <span className="text-[9px] text-zinc-500">· {room.city}</span>
                                )}
                                {room.capacity > 0 && (
                                  <span className="text-[9px] text-amber-400/80 tabular-nums">
                                    ({room.capacity})
                                  </span>
                                )}
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    )}

                  {/* Optional Portfolio Venue Anchor Selector when multiple portfolio rooms exist */}
                  {activeAllVenues.some((v) => !v?.isFallback) && (
                    <div className="flex items-center gap-2">
                      <div className="relative min-w-0 flex-1">
                        <select
                          aria-label="Select saved portfolio venue"
                          value={workspaceVenueIndex}
                          onChange={(e) => {
                            const idx = Number(e.target.value);
                            setWorkspaceVenueIndex(idx);
                            if (idx >= 0 && activeAllVenues[idx]) {
                              const picked = activeAllVenues[idx];
                              setSelectedVenueIndex(idx);
                              setVenueNameInput(picked.name || '');
                              setVenueAddressInput(picked.address || '');
                              setVenueCityInput(picked.city || '');
                              setVenueStateInput(picked.state || picked.state_province || '');
                              const cap = parseInt(String(picked.capacity || '0'), 10) || 0;
                              if (cap > 0) setManualCapacity(cap);
                              if (picked.doors_time) setDoorsOpen(picked.doors_time);
                            }
                          }}
                          className="w-full min-w-0 bg-black border border-zinc-800 rounded-lg pl-3 pr-8 py-1.5 text-zinc-300 focus:outline-none focus:border-amber-400/60 text-xs font-mono appearance-none truncate"
                        >
                          <option value={-1}>Saved Portfolio Rooms (Optional)...</option>
                          {activeAllVenues
                            .map((v, i) => ({ v, i }))
                            .filter(({ v }) => !v?.isFallback)
                            .map(({ v, i }) => (
                              <option key={`venue-opt-${v.id || i}-${i}`} value={i}>
                                {v.name} {v.city ? `(${v.city})` : ''}
                              </option>
                            ))}
                        </select>
                        <ChevronDown className="w-3.5 h-3.5 text-zinc-500 pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2" />
                      </div>
                      {selectedAnchorVenue && (
                        <span className="shrink-0 whitespace-nowrap px-2.5 py-1.5 rounded-lg bg-amber-500/10 border border-amber-500/30 text-amber-300 text-[11px] font-mono font-bold tabular-nums">
                          Cap: {venueCapacity || selectedAnchorVenue.capacity || 0}
                        </span>
                      )}
                    </div>
                  )}

                  {/* Explicit Venue Name, Address, City/State & Capacity Inputs */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    <div className="sm:col-span-2">
                      <div className="flex items-center justify-between gap-2 mb-1">
                        <label className="block text-[9px] text-zinc-400 uppercase tracking-widest font-bold">
                          Venue Name
                        </label>
                        {(operatingModel === 'independent' || venueMode === 'offsite') &&
                          venueNameInput.trim().length > 1 && (
                            <button
                              type="button"
                              onClick={handleSaveCurrentRoomAsFavorite}
                              className="text-[9px] font-mono font-bold uppercase tracking-wider text-amber-400 hover:text-amber-300 cursor-pointer"
                            >
                              + Save to Favorite Rooms
                            </button>
                          )}
                      </div>
                      <input
                        type="text"
                        value={venueNameInput}
                        onChange={(e) => setVenueNameInput(e.target.value)}
                        placeholder={
                          operatingModel === 'independent' || venueMode === 'offsite'
                            ? 'Enter venue name (or tap a Favorite Room above)...'
                            : 'Home venue name...'
                        }
                        className="w-full bg-black border border-zinc-800 rounded-lg px-3 py-2 text-amber-200 placeholder-zinc-600 focus:outline-none focus:border-amber-400/60 text-xs font-mono"
                      />
                    </div>

                    <div className="sm:col-span-2">
                      <label className="block text-[9px] text-zinc-400 uppercase tracking-widest mb-1 font-bold">
                        Street Address (Optional)
                      </label>
                      <input
                        type="text"
                        value={venueAddressInput}
                        onChange={(e) => setVenueAddressInput(e.target.value)}
                        placeholder="e.g. 412 Red River St"
                        className="w-full bg-black border border-zinc-800 rounded-lg px-3 py-2 text-zinc-200 placeholder-zinc-600 focus:outline-none focus:border-amber-400/60 text-xs font-mono"
                      />
                    </div>

                    <div>
                      <label className="block text-[9px] text-zinc-400 uppercase tracking-widest mb-1 font-bold">
                        City
                      </label>
                      <input
                        type="text"
                        value={venueCityInput}
                        onChange={(e) => setVenueCityInput(e.target.value)}
                        placeholder="e.g. Austin"
                        className="w-full bg-black border border-zinc-800 rounded-lg px-3 py-2 text-zinc-200 placeholder-zinc-600 focus:outline-none focus:border-amber-400/60 text-xs font-mono"
                      />
                    </div>

                    <div className="grid grid-cols-2 gap-2">
                      <div>
                        <label className="block text-[9px] text-zinc-400 uppercase tracking-widest mb-1 font-bold">
                          State / Prov
                        </label>
                        <input
                          type="text"
                          value={venueStateInput}
                          onChange={(e) => setVenueStateInput(e.target.value)}
                          placeholder="TX"
                          className="w-full bg-black border border-zinc-800 rounded-lg px-2.5 py-2 text-zinc-200 placeholder-zinc-600 focus:outline-none focus:border-amber-400/60 text-xs font-mono"
                        />
                      </div>
                      <div>
                        <label className="block text-[9px] text-zinc-400 uppercase tracking-widest mb-1 font-bold">
                          Capacity
                        </label>
                        <input
                          type="number"
                          min={0}
                          value={manualCapacity || ''}
                          onChange={(e) =>
                            setManualCapacity(Math.max(0, parseInt(e.target.value, 10) || 0))
                          }
                          placeholder="0"
                          className="w-full bg-black border border-zinc-800 rounded-lg px-2.5 py-2 text-amber-300 placeholder-zinc-600 focus:outline-none focus:border-amber-400/60 text-xs font-mono tabular-nums"
                        />
                      </div>
                    </div>
                  </div>
                </div>

                {/* Break-Even Estimation Inline Capsule (with Optional Presale / VIP Tiers) */}
                <div className="bg-zinc-950/40 border border-zinc-900 p-4 rounded-xl relative overflow-hidden">
                  <div className="absolute top-0 right-0 p-3 opacity-15 pointer-events-none"><Activity className="w-12 h-12 text-yellow-400" /></div>
                  <div className="flex flex-wrap items-center justify-between gap-2 mb-3 relative z-10">
                    <label className="text-[10px] text-amber-400 uppercase tracking-widest font-bold flex items-center gap-1.5">
                      <DollarSign className="w-3 h-3" /> Break-Even Tix Projection
                    </label>
                    <div className="flex flex-wrap items-center gap-2">
                      <select
                        aria-label="Show currency"
                        value={activeCurrency}
                        onChange={(e) => {
                          setShowCurrency(normalizeCurrencyCode(e.target.value));
                          playLocalBeep(620, 'sine', 0.02);
                        }}
                        className="bg-[#0d1017] border border-zinc-800 hover:border-amber-500/40 focus:border-amber-400 rounded-lg px-2 py-1 text-[10px] font-mono font-bold text-amber-300 uppercase tracking-wider focus:outline-none cursor-pointer"
                        title="Per-show currency (does not change global account settings)"
                      >
                        {SUPPORTED_CURRENCIES.map((c) => (
                          <option key={c.code} value={c.code}>
                            {c.code} ({c.symbol})
                          </option>
                        ))}
                      </select>
                      <button
                        type="button"
                        onClick={() => {
                          setUseTicketTiers((prev) => {
                            const next = !prev;
                            if (next && (!advancePrice || advancePrice >= ticketPrice)) {
                              setAdvancePrice(Math.max(5, ticketPrice - 5));
                            }
                            return next;
                          });
                          playLocalBeep(620, 'sine', 0.02);
                        }}
                        className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border text-[10px] font-mono font-bold uppercase tracking-wider transition-colors cursor-pointer ${
                          useTicketTiers
                            ? 'bg-amber-500/15 border-amber-400/50 text-amber-300'
                            : 'bg-[#0d1017] border-zinc-800 text-zinc-400 hover:text-amber-300 hover:border-amber-500/40'
                        }`}
                      >
                        <Ticket className="w-3 h-3 shrink-0" />
                        <span>{useTicketTiers ? 'Presale / VIP Active' : 'Add Presale / VIP Tiers'}</span>
                      </button>
                    </div>
                  </div>
                  
                  <div className="flex flex-col sm:flex-row gap-5 mb-3.5 relative z-10">
                    <div className="flex-1">
                      <label className="block text-[10px] text-zinc-500 uppercase tracking-widest mb-1">Door Price ({currencySymbol})</label>
                      <input
                        type="range"
                        min="5" max="150" step="5"
                        value={ticketPrice}
                        onChange={(e) => setTicketPrice(Number(e.target.value))}
                        className="w-full accent-yellow-500 h-1 bg-zinc-800 rounded-lg appearance-none cursor-pointer mt-2"
                      />
                      <div className="text-right text-xs text-yellow-400 font-mono mt-1 font-bold">{formatCurrency(ticketPrice, activeCurrency)}</div>
                    </div>
                    <div className="flex-1">
                      <label className="block text-[10px] text-zinc-500 uppercase tracking-widest mb-1">Proposed Budget ({currencySymbol})</label>
                      <input
                        type="number"
                        min={0}
                        value={proposedBudget || ''}
                        onChange={(e) => setProposedBudget(Math.max(0, Number(e.target.value) || 0))}
                        placeholder="0"
                        className="w-full bg-black border border-zinc-800 rounded-lg px-3 py-1.5 text-yellow-400 placeholder-zinc-600 focus:outline-none focus:border-yellow-500/50 text-sm font-mono"
                      />
                    </div>
                  </div>

                  {useTicketTiers && (
                    <div className="mb-3.5 p-3 rounded-xl bg-[#0d1017] border border-zinc-800/90 space-y-2.5 relative z-10">
                      <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
                        <div className="min-w-0">
                          <label className="block text-[9px] text-zinc-400 uppercase tracking-widest mb-1 font-bold truncate">
                            Advance / Presale ({currencySymbol})
                          </label>
                          <input
                            type="number"
                            min={0}
                            value={advancePrice || ''}
                            onChange={(e) => setAdvancePrice(Math.max(0, Number(e.target.value) || 0))}
                            placeholder="e.g. 20"
                            className="w-full bg-black border border-zinc-800 rounded-lg px-2.5 py-1.5 text-amber-300 placeholder-zinc-600 focus:outline-none focus:border-amber-400/60 text-xs font-mono"
                          />
                        </div>
                        <div className="min-w-0">
                          <label className="block text-[9px] text-zinc-400 uppercase tracking-widest mb-1 font-bold truncate">
                            VIP Price ({currencySymbol}, Opt)
                          </label>
                          <input
                            type="number"
                            min={0}
                            value={vipPrice || ''}
                            onChange={(e) => setVipPrice(Math.max(0, Number(e.target.value) || 0))}
                            placeholder="e.g. 60"
                            className="w-full bg-black border border-zinc-800 rounded-lg px-2.5 py-1.5 text-emerald-300 placeholder-zinc-600 focus:outline-none focus:border-emerald-400/60 text-xs font-mono"
                          />
                        </div>
                        <div className="col-span-2 sm:col-span-1 min-w-0">
                          <label className="block text-[9px] text-zinc-400 uppercase tracking-widest mb-1 font-bold truncate">
                            VIP Cap / Alloc (Opt)
                          </label>
                          <input
                            type="number"
                            min={0}
                            value={vipCap || ''}
                            onChange={(e) => setVipCap(Math.max(0, parseInt(e.target.value, 10) || 0))}
                            placeholder="e.g. 25"
                            className="w-full bg-black border border-zinc-800 rounded-lg px-2.5 py-1.5 text-zinc-200 placeholder-zinc-600 focus:outline-none focus:border-amber-400/60 text-xs font-mono"
                          />
                        </div>
                      </div>
                      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[10px] font-mono text-zinc-400 pt-1 border-t border-zinc-800/70">
                        <span className="text-amber-300 font-bold">
                          Blended Avg {formatCurrency(pricingProjection.effectiveAvgPrice, activeCurrency)}
                        </span>
                        <span>Adv: {pricingProjection.advBreakEven} tix</span>
                        <span>Door: {pricingProjection.doorBreakEven} tix</span>
                        {pricingProjection.hasVip && (
                          <span className="text-emerald-400">
                            VIP: {pricingProjection.vipBreakEven} tix{vipCap > 0 ? ` (${vipCap} cap)` : ''}
                          </span>
                        )}
                      </div>
                    </div>
                  )}

                  <div className="w-full bg-black rounded-full h-2.5 mt-2 overflow-hidden border border-zinc-800">
                    <div 
                      className={`h-2.5 rounded-full transition-all duration-500 ${breakEvenPercent > 100 ? 'bg-rose-500' : 'bg-amber-400'}`} 
                      style={{ width: `${Math.min(100, breakEvenPercent)}%` }}
                    />
                  </div>
                  <div className="flex justify-between text-[10px] font-mono mt-2 text-zinc-400">
                    <span>
                      {useTicketTiers ? `~${breakEvenTix} Blended Tix to Breakeven` : `${breakEvenTix} Tix to Breakeven`}
                    </span>
                    <span className={breakEvenPercent > 100 ? 'text-rose-400 font-bold' : ''}>
                      {breakEvenPercent}% of Cap ({venueCapacity})
                    </span>
                  </div>
                </div>
              </div>
            </motion.div>
          )}

          {activeStep === 2 && (
            <motion.div 
              key="step2"
              initial={{ opacity: 0, x: -10 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: 10 }}
              className="space-y-4 max-w-4xl mx-auto"
            >
              {plannerShowType === 'festival' && (
                <div className="mb-4">
                  <div className="grid grid-cols-4 gap-2 mb-2">
                    <div className="bg-zinc-900 p-2 rounded text-center border border-zinc-800">
                      <div className="text-[9px] text-zinc-500 uppercase">Roster Slots</div>
                      <div className="text-yellow-400 font-mono text-sm">{plannerLineup.length}</div>
                    </div>
                    <div className="bg-zinc-900 p-2 rounded text-center border border-zinc-800">
                      <div className="text-[9px] text-zinc-500 uppercase">Avg Guarantee</div>
                      <div className="text-yellow-400 font-mono text-sm">
                        ${plannerLineup.length > 0 ? Math.round(plannerLineup.reduce((sum, item) => sum + (parseFloat(item.guarantee_amount ?? item.guarantee) || 0), 0) / plannerLineup.length) : 0}
                      </div>
                    </div>
                    <div className="bg-zinc-900 p-2 rounded text-center border border-zinc-800">
                      <div className="text-[9px] text-zinc-500 uppercase">Contracts OK</div>
                      <div className="text-emerald-400 font-mono text-sm">
                        {plannerLineup.filter(a => a.status === 'accepted').length}
                      </div>
                    </div>
                    <div className="bg-zinc-900 p-2 rounded text-center border border-zinc-800">
                      <div className="text-[9px] text-zinc-500 uppercase">Capital Gap</div>
                      <div className={`font-mono text-sm ${remainingReserve < 0 ? 'text-red-400' : 'text-zinc-300'}`}>
                        ${remainingReserve}
                      </div>
                    </div>
                  </div>
                  <div className="flex gap-1 overflow-x-auto custom-scrollbar pb-1">
                    <button 
                      onClick={() => setActiveDayFilter('All Days')}
                      className={`px-3 py-1.5 text-[10px] uppercase font-bold tracking-widest rounded border transition-all whitespace-nowrap ${
                        activeDayFilter === 'All Days' ? 'bg-yellow-500 text-black border-yellow-500' : 'bg-black text-zinc-500 border-zinc-800 hover:border-zinc-700'
                      }`}
                    >
                      All Days
                    </button>
                    {Array.from({length: festivalDuration}).map((_, i) => (
                      <button 
                        key={`fest-day-btn-${i}`} 
                        onClick={() => setActiveDayFilter(`Day ${i + 1}`)}
                        className={`px-3 py-1.5 text-[10px] uppercase font-bold tracking-widest rounded border transition-all whitespace-nowrap ${
                          activeDayFilter === `Day ${i + 1}` ? 'bg-yellow-500 text-black border-yellow-500' : 'bg-black text-zinc-500 border-zinc-800 hover:border-zinc-700'
                        }`}
                      >
                        Day {i + 1}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {/* Reverse Set-Time Calculator Control Bar */}
              <div className="bg-zinc-950 border border-amber-500/30 rounded-xl p-4 shadow-inner space-y-3">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-zinc-800/80 pb-2.5">
                  <div>
                    <div className="text-[10px] font-mono uppercase tracking-widest text-amber-400 font-black flex items-center gap-1.5">
                      <Clock className="w-3.5 h-3.5" /> REVERSE SET-TIME CALCULATOR
                    </div>
                    <div className="text-[10px] text-zinc-500 font-mono mt-0.5">
                      Anchored to Doors {formatTimeStr(doorsOpen)} • Show {formatTimeStr(showStart)} • Curfew {formatTimeStr(curfewTime)} (last act = Headliner)
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={handleRunReverseCalculator}
                    className="px-3.5 py-2 bg-amber-500 hover:bg-amber-400 text-black font-mono font-black text-[10px] uppercase tracking-widest rounded-lg transition-all shadow-[0_0_15px_rgba(245,158,11,0.2)] cursor-pointer shrink-0"
                  >
                    ⚡ Calculate Reverse Set Times
                  </button>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-5 gap-2 items-end">
                  <div className="min-w-0">
                    <label className="block text-[9px] text-amber-400 uppercase tracking-widest mb-1 font-mono font-bold">Curfew</label>
                    <TimePickerInput
                      value={curfewTime}
                      onChange={setCurfewTime}
                      ariaLabel="Lineup Curfew"
                      borderClass="border-amber-500/40 focus-within:border-amber-400"
                    />
                  </div>
                  <div>
                    <label className="block text-[9px] text-zinc-500 uppercase tracking-widest mb-1 font-mono font-bold">Headliner (m)</label>
                    <input
                      type="number"
                      min={15}
                      max={180}
                      value={headlinerMins}
                      onChange={(e) => setHeadlinerMins(Math.max(15, Number(e.target.value) || 45))}
                      className="w-full bg-black border border-zinc-800 rounded px-2 py-1.5 text-yellow-400 text-xs font-mono text-center"
                    />
                  </div>
                  <div>
                    <label className="block text-[9px] text-zinc-500 uppercase tracking-widest mb-1 font-mono font-bold">Support (m)</label>
                    <input
                      type="number"
                      min={15}
                      max={120}
                      value={supportMins}
                      onChange={(e) => setSupportMins(Math.max(15, Number(e.target.value) || 30))}
                      className="w-full bg-black border border-zinc-800 rounded px-2 py-1.5 text-yellow-400 text-xs font-mono text-center"
                    />
                  </div>
                  <div>
                    <label className="block text-[9px] text-zinc-500 uppercase tracking-widest mb-1 font-mono font-bold">Opener (m)</label>
                    <input
                      type="number"
                      min={15}
                      max={90}
                      value={openerMins}
                      onChange={(e) => setOpenerMins(Math.max(15, Number(e.target.value) || 25))}
                      className="w-full bg-black border border-zinc-800 rounded px-2 py-1.5 text-yellow-400 text-xs font-mono text-center"
                    />
                  </div>
                  <div className="col-span-2 sm:col-span-1">
                    <label className="block text-[9px] text-zinc-500 uppercase tracking-widest mb-1 font-mono font-bold">Changeover (m)</label>
                    <input
                      type="number"
                      min={0}
                      max={60}
                      value={changeoverMins}
                      onChange={(e) => setChangeoverMins(Math.max(0, Number(e.target.value) || 0))}
                      className="w-full bg-black border border-zinc-800 rounded px-2 py-1.5 text-yellow-400 text-xs font-mono text-center"
                    />
                  </div>
                </div>

                <label className="flex items-center gap-2 text-[10px] font-mono text-zinc-400 cursor-pointer select-none pt-1">
                  <input
                    type="checkbox"
                    checked={autoRecalcReverse}
                    onChange={(e) => setAutoRecalcReverse(e.target.checked)}
                    className="w-3.5 h-3.5 accent-amber-500 rounded"
                  />
                  Auto-recalculate reverse set times whenever bands are added or reordered
                </label>
              </div>

              {/* Compact Artist Intake */}
              <div className="bg-[#0d1017] border border-zinc-800/90 p-3.5 rounded-xl mb-4 space-y-3 shadow-inner">
                <div className="space-y-2.5">
                  <div>
                    <div className="flex items-center justify-between gap-2 mb-1">
                      <label className="block text-[9px] text-zinc-400 uppercase tracking-widest font-bold">
                        {isUnlistedAct ? 'Unlisted Act' : 'Artist'}
                      </label>
                      <button
                        type="button"
                        onClick={() => {
                          setIsUnlistedAct((prev) => !prev);
                          playLocalBeep(580, 'sine', 0.015);
                        }}
                        className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md border text-[9.5px] font-mono font-bold uppercase tracking-wider transition-colors cursor-pointer ${
                          isUnlistedAct
                            ? 'bg-amber-500/15 border-amber-400/50 text-amber-300'
                            : 'bg-black border-zinc-800 text-zinc-400 hover:text-amber-300 hover:border-amber-500/40'
                        }`}
                      >
                        {isUnlistedAct ? (
                          <>
                            <Users className="w-3 h-3 shrink-0" />
                            <span>Registered Roster</span>
                          </>
                        ) : (
                          <>
                            <UserPlus className="w-3 h-3 shrink-0" />
                            <span>+ Add Unlisted Act</span>
                          </>
                        )}
                      </button>
                    </div>
                    {isUnlistedAct ? (
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                        <input
                          type="text"
                          value={unlistedActName}
                          onChange={(e) => setUnlistedActName(e.target.value)}
                          placeholder="Act Name (Required)"
                          className="w-full bg-black border border-amber-500/40 rounded-lg px-2.5 py-2 text-amber-300 placeholder-zinc-600 focus:outline-none focus:border-amber-400 text-xs font-mono"
                        />
                        <input
                          type="text"
                          value={unlistedActContact}
                          onChange={(e) => setUnlistedActContact(e.target.value)}
                          placeholder="Email or @Social Handle (Optional)"
                          className="w-full bg-black border border-zinc-800 rounded-lg px-2.5 py-2 text-zinc-200 placeholder-zinc-600 focus:outline-none focus:border-amber-400/60 text-xs font-mono"
                        />
                      </div>
                    ) : (
                      <select
                        value={addBandId}
                        onChange={(e) => setAddBandId(e.target.value)}
                        className="w-full bg-black border border-zinc-800 rounded-lg px-2.5 py-2 text-amber-300 focus:outline-none focus:border-amber-400/60 text-xs font-mono"
                      >
                        <option value="">Select Band...</option>
                        {bands.map((b, bIdx) => (
                          <option key={`${b.id}-${bIdx}`} value={b.id}>{b.name}</option>
                        ))}
                      </select>
                    )}
                  </div>

                  {/* STAGE + GUARANTEE ($) side-by-side */}
                  <div className="grid grid-cols-2 gap-2">
                    <div className="min-w-0">
                      <label className="block text-[9px] text-zinc-400 uppercase tracking-widest mb-1 font-bold">Stage</label>
                      <select
                        value={addStage}
                        onChange={(e) => setAddStage(e.target.value)}
                        className="w-full bg-black border border-zinc-800 rounded-lg px-2.5 py-2 text-zinc-200 focus:outline-none focus:border-amber-400/60 text-xs font-mono"
                      >
                        {availableStages.map((st) => (
                          <option key={st} value={st}>{st}</option>
                        ))}
                      </select>
                    </div>
                    <div className="min-w-0">
                      <label className="block text-[9px] text-zinc-400 uppercase tracking-widest mb-1 font-bold">Guarantee ({currencySymbol})</label>
                      <input
                        type="number"
                        value={addGuarantee}
                        onChange={(e) => setAddGuarantee(e.target.value)}
                        placeholder="e.g. 1000"
                        className="w-full bg-black border border-zinc-800 rounded-lg px-2.5 py-2 text-amber-300 focus:outline-none focus:border-amber-400/60 text-xs font-mono"
                      />
                    </div>
                  </div>
                </div>

                {promoterViewMode !== 'simple' && (
                  <div className={`grid gap-2 ${addDealType !== 'flat_guarantee' ? 'grid-cols-2' : 'grid-cols-1'}`}>
                    <div className="min-w-0">
                      <label className="block text-[9px] text-zinc-400 uppercase tracking-widest mb-1 font-bold">Deal Structure</label>
                      <select
                        value={addDealType}
                        onChange={(e) => setAddDealType(e.target.value as any)}
                        className="w-full bg-black border border-zinc-800 rounded-lg px-2.5 py-2 text-zinc-200 focus:outline-none focus:border-amber-400/60 text-xs font-mono"
                      >
                        <option value="flat_guarantee">Flat Guarantee</option>
                        <option value="door_split">Door Split %</option>
                        <option value="guarantee_vs_split">Guarantee vs. % Net Door</option>
                      </select>
                    </div>
                    {addDealType !== 'flat_guarantee' && (
                      <div className="min-w-0">
                        <label className="block text-[9px] text-zinc-400 uppercase tracking-widest mb-1 font-bold">Door Split (%)</label>
                        <input
                          type="number"
                          min={0}
                          max={100}
                          value={addSplitPct}
                          onChange={(e) => setAddSplitPct(e.target.value)}
                          placeholder="70"
                          className="w-full bg-black border border-zinc-800 rounded-lg px-2.5 py-2 text-amber-300 focus:outline-none focus:border-amber-400/60 text-xs font-mono"
                        />
                      </div>
                    )}
                  </div>
                )}

                <div className="space-y-2.5">
                  <div>
                    <label className="block text-[9px] text-zinc-400 uppercase tracking-widest mb-1 font-bold">Set Window (Start &amp; End)</label>
                    <div className="grid grid-cols-2 gap-2">
                      <div className="min-w-0">
                        <TimePickerInput
                          value={addSetStart}
                          onChange={setAddSetStart}
                          ariaLabel="Set Start Time"
                        />
                        <div className="text-[8px] text-zinc-500 text-center mt-1 uppercase tracking-wider">Start</div>
                      </div>
                      <div className="min-w-0">
                        <TimePickerInput
                          value={addSetEnd}
                          onChange={setAddSetEnd}
                          ariaLabel="Set End Time"
                        />
                        <div className="text-[8px] text-zinc-500 text-center mt-1 uppercase tracking-wider">End</div>
                      </div>
                    </div>
                  </div>

                  <div>
                    <label className="block text-[9px] text-zinc-400 uppercase tracking-widest mb-1 font-bold">Load-In Time</label>
                    <TimePickerInput
                      value={addLoadIn}
                      onChange={setAddLoadIn}
                      ariaLabel="Load-In Time"
                    />
                  </div>
                </div>

                {/* CONTRACT STATE + CONTACT METHOD side-by-side */}
                <div className="grid grid-cols-2 gap-2 pt-1">
                  <div className="min-w-0">
                    <label className="block text-[9px] text-zinc-400 uppercase tracking-widest mb-1 font-bold">Contract State</label>
                    <select
                      value={addContractState}
                      onChange={(e) => setAddContractState(e.target.value)}
                      className="w-full bg-black border border-zinc-800 rounded-lg px-2.5 py-2 text-zinc-200 focus:outline-none focus:border-amber-400/60 text-xs font-mono"
                    >
                      <option value="Pending">Contract: Pending</option>
                      <option value="Issued">Contract: Issued</option>
                      <option value="Signed">Contract: Signed</option>
                    </select>
                  </div>
                  <div className="min-w-0">
                    <label className="block text-[9px] text-zinc-400 uppercase tracking-widest mb-1 font-bold">Contact Method</label>
                    <select
                      value={addContactMethod}
                      onChange={(e) => setAddContactMethod(e.target.value)}
                      className="w-full bg-black border border-zinc-800 rounded-lg px-2.5 py-2 text-zinc-200 focus:outline-none focus:border-amber-400/60 text-xs font-mono"
                    >
                      <option value="Email">Contact via Email</option>
                      <option value="SMS">Contact via SMS</option>
                      <option value="Agent">Contact via Agent</option>
                    </select>
                  </div>
                </div>

                <label htmlFor="autoContractChk" className="flex items-center justify-between gap-2 bg-black/50 px-3 py-2 rounded-lg border border-zinc-800/80 cursor-pointer select-none">
                  <span className="text-[10px] text-zinc-400 font-mono uppercase tracking-wider font-bold">Auto-Contract</span>
                  <div className="flex items-center gap-2">
                    <input
                      type="checkbox"
                      id="autoContractChk"
                      checked={addAutoContract}
                      onChange={(e) => setAddAutoContract(e.target.checked)}
                      className="w-4 h-4 accent-amber-400 bg-zinc-800 border-zinc-700 rounded cursor-pointer"
                    />
                    <span className="text-[10px] text-zinc-300 font-mono">Enabled</span>
                  </div>
                </label>
                
                <button
                  type="button"
                  onClick={handleAddBand}
                  disabled={isUnlistedAct ? !unlistedActName.trim() : (!addBandId && !addGuarantee)}
                  className="w-full bg-amber-500/15 hover:bg-amber-500/25 text-amber-300 border border-amber-500/35 rounded-xl py-2.5 text-xs font-mono font-black uppercase tracking-widest transition-all disabled:opacity-50 cursor-pointer"
                >
                  {isUnlistedAct ? '+ ADD UNLISTED ACT' : '+ ADD ACT'}
                </button>
              </div>

              {/* Roster List Matrix (Reorderable + Conflict Highlighted) */}
              <div className="space-y-2 mt-4">
                {filteredRosterLineup.length === 0 ? (
                  <div className="text-center py-8 text-zinc-600 text-xs font-mono border border-zinc-900 border-dashed rounded bg-zinc-950/50">
                    No acts added to roster yet.
                  </div>
                ) : (
                  filteredRosterLineup.map((act, index) => {
                    const actConflicts = scheduleAudit.conflictsByActId[act.id] || [];
                    const hasConflict = actConflicts.length > 0;
                    const isHeadliner = index === filteredRosterLineup.length - 1;
                    const isDirectSupport = filteredRosterLineup.length >= 2 && index === filteredRosterLineup.length - 2;
                    return (
                      <div
                        key={`${act.id}-${index}`}
                        draggable
                        onDragStart={() => setDraggedActId(act.id)}
                        onDragOver={(e) => e.preventDefault()}
                        onDrop={() => handleDropBand(act.id)}
                        onDragEnd={() => setDraggedActId(null)}
                        className={`flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-black border rounded-lg p-3 transition-colors group ${
                          hasConflict
                            ? 'border-amber-500/80 bg-amber-950/15 shadow-[0_0_16px_rgba(245,158,11,0.12)]'
                            : draggedActId === act.id
                              ? 'border-yellow-400 opacity-60'
                              : 'border-zinc-800 hover:border-yellow-900/50'
                        }`}
                      >
                        <div className="flex items-start gap-2.5 min-w-0">
                          <div className="flex flex-col items-center gap-0.5 pt-0.5 shrink-0">
                            <GripVertical className="w-3.5 h-3.5 text-zinc-600 cursor-grab active:cursor-grabbing" />
                            <button
                              type="button"
                              onClick={() => handleMoveBand(act.id, -1)}
                              disabled={index === 0}
                              className="p-0.5 text-zinc-500 hover:text-yellow-400 disabled:opacity-25 cursor-pointer"
                              title="Move Earlier"
                            >
                              <ArrowUp className="w-3 h-3" />
                            </button>
                            <button
                              type="button"
                              onClick={() => handleMoveBand(act.id, 1)}
                              disabled={index === filteredRosterLineup.length - 1}
                              className="p-0.5 text-zinc-500 hover:text-yellow-400 disabled:opacity-25 cursor-pointer"
                              title="Move Later (Toward Headliner)"
                            >
                              <ArrowDown className="w-3 h-3" />
                            </button>
                          </div>
                          <div className="min-w-0">
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="text-zinc-600 font-mono text-xs font-black">{index + 1}.</span>
                              <span className="text-yellow-100 font-bold text-sm truncate">
                                {act.band_name || act.custom_name || 'TBA Artist'}
                              </span>
                              <span className={`px-1.5 py-0.5 rounded text-[9px] font-mono uppercase tracking-wider border ${
                                isHeadliner
                                  ? 'bg-amber-500/20 text-amber-300 border-amber-500/40'
                                  : isDirectSupport
                                    ? 'bg-yellow-500/10 text-yellow-400 border-yellow-500/30'
                                    : 'bg-zinc-900 text-zinc-400 border-zinc-800'
                              }`}>
                                {isHeadliner ? 'HEADLINER' : isDirectSupport ? 'DIRECT SUPPORT' : `OPENER ${index + 1}`}
                              </span>
                              {(act.is_unlisted || String(act.band_id || '').startsWith('unlisted_')) && (
                                <span className="px-1.5 py-0.5 rounded text-[9px] font-mono font-bold uppercase tracking-wider bg-zinc-800/90 text-zinc-300 border border-zinc-700/80">
                                  UNLISTED
                                </span>
                              )}
                              {hasConflict && (
                                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-amber-500/20 border border-amber-500 text-amber-300 text-[9px] font-mono font-black uppercase tracking-wider">
                                  <AlertTriangle className="w-3 h-3" />
                                  OVERLAP: {actConflicts.join(', ')}
                                </span>
                              )}
                            </div>
                            {(act.is_unlisted || String(act.band_id || '').startsWith('unlisted_')) && (act.unlisted_contact || act.contact_details) && (
                              <div className="text-[10px] font-mono text-zinc-400 mt-0.5 truncate">
                                Contact: <span className="text-zinc-300">{act.unlisted_contact || act.contact_details}</span>
                              </div>
                            )}
                            <div className="flex flex-wrap items-center gap-2.5 mt-1.5">
                              <div className="flex items-center gap-1">
                                <span className="text-[10px] text-zinc-500 font-mono">⌚</span>
                                <input
                                  type="text"
                                  value={act.set_time || ''}
                                  onChange={(e) => handleUpdateActSetTime(act.id, e.target.value)}
                                  className="w-28 bg-zinc-950 border border-zinc-800 rounded px-1.5 py-0.5 text-[10px] font-mono text-yellow-300 focus:outline-none focus:border-amber-500"
                                  title="Edit set window (HH:MM - HH:MM)"
                                />
                                <span className="text-[9px] text-zinc-500 font-mono">({formatTimeStr(act.set_time)})</span>
                              </div>
                              <select
                                value={act.stage || 'Main Stage'}
                                onChange={(e) => handleUpdateActStage(act.id, e.target.value)}
                                className="bg-zinc-950 border border-zinc-800 rounded px-1.5 py-0.5 text-[10px] font-mono text-zinc-300 focus:outline-none"
                              >
                                {availableStages.map((st) => (
                                  <option key={st} value={st}>{st}</option>
                                ))}
                              </select>
                              {(act.load_in || act.load_in_time) && (
                                <span className="text-[10px] text-zinc-500 font-mono">📥 Load-in: {formatTimeStr(act.load_in || act.load_in_time)}</span>
                              )}
                              <span className="text-[10px] text-zinc-500 font-mono">
                                💰 {formatCurrency(Number(act.guarantee_amount ?? act.guarantee ?? 0) || 0, activeCurrency)}
                                {act.deal_type && act.deal_type !== 'flat_guarantee' && (
                                  <span className="text-amber-400/80">
                                    {' '}• {act.deal_type === 'door_split' ? `${act.door_split_percentage || 70}% Door` : `vs ${act.door_split_percentage || 70}% Net`}
                                  </span>
                                )}
                              </span>
                            </div>
                          </div>
                        </div>
                        <div className="flex items-center gap-3 self-end sm:self-center shrink-0">
                          <div className="bg-zinc-900 px-2 py-1 rounded text-[9px] font-mono tracking-wider flex items-center gap-1.5 border border-zinc-800">
                            {act.status === 'accepted' ? (
                              <><span className="text-emerald-400 animate-pulse">🟢</span><span className="text-emerald-400">CONTRACT OK</span></>
                            ) : (
                              <><span className="text-yellow-500">🟡</span><span className="text-yellow-500/70">PENDING SIGNATURE</span></>
                            )}
                          </div>
                          <button type="button" onClick={() => handleRemoveBand(act.id)} className="text-zinc-600 hover:text-red-400 transition-colors cursor-pointer">
                            <Trash className="w-4 h-4" />
                          </button>
                        </div>
                      </div>
                    );
                  })
                )}
              </div>

              {/* Utility Asset */}
              <div className="mt-4 flex flex-wrap items-center justify-between gap-2">
                {onOpenDaySheet && (
                  <button
                    type="button"
                    onClick={() =>
                      onOpenDaySheet({
                        sessionDate,
                        doorsOpen,
                        showStart,
                        curfewTime,
                        capacity: venueCapacity,
                        selectedVenueIndex: workspaceVenueIndex,
                      })
                    }
                    className="text-[10px] text-amber-300 hover:text-black hover:bg-amber-400 flex items-center gap-1.5 uppercase font-mono font-bold tracking-widest border border-amber-500/40 bg-amber-500/10 px-3 py-1.5 rounded transition-all cursor-pointer"
                  >
                    <FileText className="w-3 h-3" />
                    Generate &amp; Push Day Sheet
                  </button>
                )}
                <button 
                  type="button"
                  onClick={copyRunningOrder}
                  className="text-[10px] text-zinc-300 hover:text-amber-300 flex items-center gap-1.5 uppercase font-mono font-bold tracking-wider border border-zinc-800 hover:border-amber-500/40 bg-[#0d1017] px-3 py-1.5 rounded-lg transition-all ml-auto cursor-pointer whitespace-nowrap"
                >
                  <Copy className="w-3.5 h-3.5 shrink-0" />
                  <span>Copy Running Order to Clipboard</span>
                </button>
              </div>

              {/* Lower Summary Blocks */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 mt-4">
                <div className="bg-[#0d1017] border border-zinc-800/90 p-4 rounded-xl">
                  <div className="text-[10px] text-zinc-400 uppercase tracking-widest font-bold mb-3 border-b border-zinc-800 pb-2">📋 SCHEDULE SUMMARY</div>
                  <div className="flex justify-between items-center gap-3 text-xs font-mono mb-2">
                    <span className="text-zinc-400">Total Booked Acts</span>
                    <span className="text-amber-300 font-bold whitespace-nowrap shrink-0">{plannerLineup.length}</span>
                  </div>
                  <div className="flex justify-between items-center gap-3 text-xs font-mono mb-2">
                    <span className="text-zinc-400">Est. Total Runtime (incl. changeovers)</span>
                    <span className="text-amber-300 font-bold whitespace-nowrap shrink-0">{scheduleAudit.totalRuntimeMins} mins</span>
                  </div>
                  <div className="flex justify-between items-center gap-3 text-xs font-mono">
                    <span className="text-zinc-400">Same-Stage Overlaps</span>
                    <span className={`whitespace-nowrap shrink-0 ${scheduleAudit.conflictPairs.length > 0 ? 'text-amber-400 font-bold' : 'text-emerald-400 font-bold'}`}>
                      {scheduleAudit.conflictPairs.length}
                    </span>
                  </div>
                </div>
                <div className={`bg-zinc-950 border p-4 rounded-xl ${
                  scheduleAudit.conflictPairs.length > 0 || scheduleAudit.curfewExceededActs.length > 0
                    ? 'border-amber-500/60 bg-amber-950/10'
                    : 'border-zinc-900'
                }`}>
                  <div className="text-[10px] text-zinc-500 uppercase tracking-widest font-bold mb-3 border-b border-zinc-800 pb-2">⚠️ PRODUCTION CURFEW &amp; CONFLICT ALERTS</div>
                  <div className="text-xs text-zinc-400 font-mono space-y-1.5">
                    <div>Curfew Limit: <span className="text-amber-300 font-bold">{formatTimeStr(curfewTime)}</span></div>
                    {scheduleAudit.conflictPairs.length > 0 && (
                      <div className="text-amber-400 font-bold">
                        ⚠️ {scheduleAudit.conflictPairs.length} stage overlap{scheduleAudit.conflictPairs.length > 1 ? 's' : ''}: {scheduleAudit.conflictPairs.map((c) => `${c.a} / ${c.b} (${c.stage})`).join('; ')}
                      </div>
                    )}
                    {scheduleAudit.curfewExceededActs.length > 0 && (
                      <div className="text-rose-400 font-bold">
                        🚨 Curfew exceeded by: {scheduleAudit.curfewExceededActs.join(', ')}
                      </div>
                    )}
                    {scheduleAudit.preShowStartActs.length > 0 && (
                      <div className="text-amber-300">
                        ⏱️ Starts before doors ({formatTimeStr(doorsOpen)}): {scheduleAudit.preShowStartActs.join(', ')}
                      </div>
                    )}
                    {scheduleAudit.conflictPairs.length === 0 && scheduleAudit.curfewExceededActs.length === 0 && scheduleAudit.preShowStartActs.length === 0 && (
                      <div className="text-emerald-400 font-bold">✅ Zero stage overlaps — schedule is within curfew limits.</div>
                    )}
                  </div>
                </div>
              </div>
            </motion.div>
          )}

          {activeStep === 3 && (
            <motion.div 
              key="step3"
              initial={{ opacity: 0, x: -10 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: 10 }}
              className="space-y-4 max-w-4xl mx-auto"
            >
              {/* Compact 3-Column Horizontal KPI Strip */}
              <div className="grid grid-cols-3 gap-2">
                <div className="bg-[#0d1017] border border-zinc-800/90 px-2.5 py-2.5 sm:p-3 rounded-xl text-center shadow-inner">
                  <div className="text-[9px] text-zinc-400 uppercase tracking-widest mb-0.5 font-mono font-bold">BUDGET</div>
                  <div className="text-sm sm:text-lg font-mono font-black text-zinc-100 tabular-nums whitespace-nowrap truncate">
                    {formatCurrency(proposedBudget, activeCurrency)}
                  </div>
                </div>
                <div className="bg-[#0d1017] border border-amber-500/25 px-2.5 py-2.5 sm:p-3 rounded-xl text-center shadow-inner">
                  <div className="text-[9px] text-amber-400/90 uppercase tracking-widest mb-0.5 font-mono font-bold">SPENT</div>
                  <div className="text-sm sm:text-lg font-mono font-black text-amber-300 tabular-nums whitespace-nowrap truncate">
                    {formatCurrency(actualSpent, activeCurrency)}
                  </div>
                </div>
                <div className={`bg-[#0d1017] border px-2.5 py-2.5 sm:p-3 rounded-xl text-center shadow-inner ${remainingReserve < 0 ? 'border-rose-500/35' : 'border-emerald-500/25'}`}>
                  <div className="text-[9px] text-zinc-400 uppercase tracking-widest mb-0.5 font-mono font-bold">REMAINING</div>
                  <div className={`text-sm sm:text-lg font-mono font-black tabular-nums whitespace-nowrap truncate ${remainingReserve < 0 ? 'text-rose-400' : 'text-emerald-400'}`}>
                    {formatCurrency(remainingReserve, activeCurrency)}
                  </div>
                </div>
              </div>

              {/* Ticket Pricing & Break-Even Runway Strip */}
              <div className="bg-[#0d1017] border border-zinc-800/90 rounded-xl px-3.5 py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-[11px] font-mono">
                <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-zinc-300">
                  <span className="inline-flex items-center gap-1 text-[10px] font-bold uppercase tracking-widest text-amber-400">
                    <Ticket className="w-3.5 h-3.5" />
                    {useTicketTiers ? 'Ticket Tiers:' : 'Door Price:'}
                  </span>
                  {useTicketTiers ? (
                    <>
                      <span>Adv <strong className="text-amber-300">{formatCurrency(advancePrice || ticketPrice, activeCurrency, { maximumFractionDigits: 0 })}</strong></span>
                      <span className="text-zinc-600">•</span>
                      <span>Door <strong className="text-amber-300">{formatCurrency(ticketPrice, activeCurrency, { maximumFractionDigits: 0 })}</strong></span>
                      {pricingProjection.hasVip && (
                        <>
                          <span className="text-zinc-600">•</span>
                          <span className="text-emerald-300">
                            VIP <strong>{formatCurrency(vipPrice, activeCurrency, { maximumFractionDigits: 0 })}</strong>
                            {vipCap > 0 ? ` (${vipCap} cap)` : ''}
                          </span>
                        </>
                      )}
                    </>
                  ) : (
                    <strong className="text-amber-300">{formatCurrency(ticketPrice, activeCurrency, { maximumFractionDigits: 0 })}</strong>
                  )}
                </div>
                <div className="flex items-center gap-2 shrink-0 text-[10.5px]">
                  <span className={breakEvenPercent > 100 ? 'text-rose-400 font-bold' : 'text-zinc-300'}>
                    {useTicketTiers ? `~${breakEvenTix} blended tix` : `${breakEvenTix} tix`} ({breakEvenPercent}% cap)
                  </span>
                  <button
                    type="button"
                    onClick={() => { setActiveStep(1); playLocalBeep(500, 'sine', 0.015); }}
                    className="px-2 py-0.5 rounded-md border border-zinc-800 hover:border-amber-500/40 text-zinc-400 hover:text-amber-300 text-[9.5px] uppercase font-bold tracking-wider transition-colors cursor-pointer"
                  >
                    Edit Tiers
                  </button>
                </div>
              </div>

              {/* Production Ledger List */}
              <div className="bg-[#0d1017] border border-zinc-800/90 rounded-xl p-4">
                <h3 className="text-xs font-mono font-black uppercase tracking-widest text-amber-400 mb-3.5 flex items-center gap-2 border-b border-zinc-800 pb-2">
                  <DollarSign className="w-3.5 h-3.5" /> Production Ledger
                </h3>
                
                <div className="flex flex-wrap md:flex-nowrap gap-2 mb-4">
                   <input
                      type="text"
                      value={newCostName}
                      onChange={(e) => setNewCostName(e.target.value)}
                      placeholder="Expense Name"
                      className="w-full md:w-[50%] bg-black border border-zinc-800 rounded-lg px-3 py-2 text-amber-300 focus:outline-none focus:border-amber-400/60 text-xs font-mono"
                    />
                    <select
                      value={newCostCategory}
                      onChange={(e) => setNewCostCategory(e.target.value)}
                      className="w-full md:w-[30%] bg-black border border-zinc-800 rounded-lg px-3 py-2 text-zinc-200 focus:outline-none focus:border-amber-400/60 text-xs font-mono"
                    >
                      <option value="Sound/Audio">Sound/Audio</option>
                      <option value="Marketing">Marketing</option>
                      <option value="Security">Security</option>
                      <option value="Hospitality">Hospitality</option>
                      <option value="Other">Other</option>
                    </select>
                    <input
                      type="number"
                      value={newCostAmount}
                      onChange={(e) => setNewCostAmount(e.target.value)}
                      placeholder={`Amount (${currencySymbol})`}
                      className="w-full md:w-[20%] bg-black border border-zinc-800 rounded-lg px-3 py-2 text-amber-300 focus:outline-none focus:border-amber-400/60 text-xs font-mono"
                    />
                    <button
                      type="button"
                      onClick={handleAddCost}
                      disabled={!newCostName || !newCostAmount}
                      className="w-full md:w-auto bg-amber-400 hover:bg-amber-300 text-black rounded-lg px-4 py-2 text-xs font-mono font-black uppercase tracking-widest transition-all disabled:opacity-40 cursor-pointer"
                    >
                      ADD
                    </button>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5 mt-4">
                  {/* Left Side: EXPENSE ALLOCATIONS */}
                  <div className="bg-[#090a0f] border border-zinc-800/80 rounded-xl p-3">
                    <div className="text-[10px] font-mono font-bold tracking-widest text-zinc-400 uppercase mb-3 border-b border-zinc-800 pb-2">EXPENSE ALLOCATIONS</div>
                    <div className="space-y-3">
                      {['Sound/Audio', 'Marketing', 'Security', 'Hospitality'].map((cat, idx) => {
                        const catTotal = plannerCostLedger
                          .filter((c) => {
                            const raw = String(c.category || '').toLowerCase();
                            if (cat === 'Sound/Audio') return raw.includes('sound') || raw.includes('audio') || raw.includes('light');
                            if (cat === 'Marketing') return raw.includes('market') || raw.includes('promo') || raw.includes('flyer');
                            if (cat === 'Security') return raw.includes('secur') || raw.includes('staff');
                            if (cat === 'Hospitality') return raw.includes('hospit') || raw.includes('cater') || raw.includes('lodg');
                            return c.category === cat;
                          })
                          .reduce((sum, c) => sum + (parseFloat(String(c.amount ?? c.actual_cost ?? c.estimated_cost ?? 0)) || 0), 0);
                        const pct = proposedBudget > 0 ? (catTotal / proposedBudget) * 100 : 0;
                        return (
                          <div key={`${cat}-${idx}`}>
                            <div className="flex justify-between text-[11px] font-mono text-zinc-300 mb-1">
                              <span>{cat}</span>
                              <span className="text-amber-300 font-bold tabular-nums">{formatCurrency(catTotal, activeCurrency)}</span>
                            </div>
                            <div className="w-full bg-zinc-900 rounded-full h-1.5 overflow-hidden">
                              <div className="bg-amber-400/75 h-1.5 rounded-full transition-all duration-300" style={{ width: `${Math.min(100, pct)}%` }} />
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>

                  {/* Right Side: SETTLEMENT CHECKLIST */}
                  <PromoterFinancials 
                    items={plannerCostLedger} 
                    plannerLineup={plannerLineup} 
                    handleRemoveCost={handleRemoveCost}
                    currency={activeCurrency}
                  />
                </div>

                {/* Production Day Sheet, Settlement, Guest List, Advancing & Promo Kit Actions */}
                {(onOpenDaySheet || onOpenSettlement || onOpenGuestList || onOpenAdvancing || onOpenPromoKit) && (
                  <div className="mt-5 pt-4 border-t border-zinc-800 space-y-2.5">
                    <div className="text-[10px] font-mono font-bold uppercase tracking-widest text-zinc-400">
                      SHOW OPS PACKETS &amp; SETTLEMENT
                    </div>
                    <div className={`grid gap-2 ${onOpenDaySheet && onOpenSettlement ? 'grid-cols-1 sm:grid-cols-2' : 'grid-cols-1'}`}>
                      {onOpenDaySheet && (
                        <button
                          type="button"
                          onClick={() =>
                            onOpenDaySheet({
                              sessionDate,
                              doorsOpen,
                              showStart,
                              curfewTime,
                              capacity: venueCapacity,
                              selectedVenueIndex: workspaceVenueIndex,
                            })
                          }
                          className="w-full inline-flex items-center justify-center gap-2 px-3.5 py-2.5 rounded-xl bg-amber-500/15 hover:bg-amber-400 hover:text-black border border-amber-500/40 text-amber-300 font-mono text-[10.5px] font-black uppercase tracking-wider whitespace-nowrap transition-all cursor-pointer"
                        >
                          <FileText className="w-3.5 h-3.5 shrink-0" />
                          <span>Day Sheet &amp; Tech Pack</span>
                        </button>
                      )}
                      {onOpenSettlement && (
                        <button
                          type="button"
                          onClick={() =>
                            onOpenSettlement({
                              sessionDate,
                              doorsOpen,
                              showStart,
                              curfewTime,
                              capacity: venueCapacity,
                              ticketPrice,
                              proposedBudget,
                              currency: activeCurrency,
                              selectedVenueIndex: workspaceVenueIndex,
                              venueName: venueNameInput.trim() || activeVenue?.name || undefined,
                              venueMode:
                                operatingModel === 'venue'
                                  ? 'home'
                                  : operatingModel === 'independent'
                                    ? 'offsite'
                                    : venueMode,
                              isHomeVenue:
                                operatingModel === 'venue'
                                  ? true
                                  : operatingModel === 'independent'
                                    ? false
                                    : venueMode === 'home',
                            })
                          }
                          className="w-full inline-flex items-center justify-center gap-2 px-3.5 py-2.5 rounded-xl bg-emerald-500/15 hover:bg-emerald-400 hover:text-black border border-emerald-500/40 text-emerald-300 font-mono text-[10.5px] font-black uppercase tracking-wider whitespace-nowrap transition-all cursor-pointer"
                        >
                          <Receipt className="w-3.5 h-3.5 shrink-0" />
                          <span>Night-of-Show Settlement</span>
                        </button>
                      )}
                    </div>

                    {(onOpenGuestList || onOpenAdvancing || onOpenPromoKit) && (
                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                        {onOpenGuestList && (
                          <button
                            type="button"
                            onClick={() =>
                              onOpenGuestList({
                                sessionDate,
                                doorsOpen,
                                showStart,
                                curfewTime,
                                capacity: venueCapacity,
                                selectedVenueIndex: workspaceVenueIndex,
                              })
                            }
                            className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl bg-[#0d1017] hover:bg-amber-500/15 border border-zinc-800 hover:border-amber-500/45 text-zinc-200 hover:text-amber-300 font-mono text-[10px] font-black uppercase tracking-wider whitespace-nowrap transition-all cursor-pointer"
                          >
                            <Users className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                            <span>Guest List</span>
                          </button>
                        )}
                        {onOpenAdvancing && (
                          <button
                            type="button"
                            onClick={() =>
                              onOpenAdvancing({
                                sessionDate,
                                doorsOpen,
                                showStart,
                                curfewTime,
                                capacity: venueCapacity,
                                selectedVenueIndex: workspaceVenueIndex,
                              })
                            }
                            className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl bg-[#0d1017] hover:bg-emerald-500/15 border border-zinc-800 hover:border-emerald-500/45 text-zinc-200 hover:text-emerald-300 font-mono text-[10px] font-black uppercase tracking-wider whitespace-nowrap transition-all cursor-pointer"
                          >
                            <ClipboardCheck className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                            <span>Advancing</span>
                          </button>
                        )}
                        {onOpenPromoKit && (
                          <button
                            type="button"
                            onClick={() =>
                              onOpenPromoKit({
                                sessionDate,
                                doorsOpen,
                                showStart,
                                curfewTime,
                                capacity: venueCapacity,
                                ticketPrice,
                                selectedVenueIndex: workspaceVenueIndex,
                              })
                            }
                            className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl bg-[#0d1017] hover:bg-violet-500/15 border border-zinc-800 hover:border-violet-500/45 text-zinc-200 hover:text-violet-300 font-mono text-[10px] font-black uppercase tracking-wider whitespace-nowrap transition-all cursor-pointer"
                          >
                            <Megaphone className="w-3.5 h-3.5 text-violet-400 shrink-0" />
                            <span>Promo Kit</span>
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                )}
              </div>
            </motion.div>
          )}
        </AnimatePresence>
      </div>

      {/* Execution Finalizer */}
      <div className="pt-3.5 border-t border-zinc-800/90 flex flex-col sm:flex-row gap-2.5 relative z-10 bg-[#090a0f] shrink-0">
        <button
          type="button"
          onClick={(e) => handleCalendarPlannerSubmit(e, buildWorkspacePayload('draft'))}
          className="flex-1 bg-zinc-900/60 border border-zinc-800 hover:border-amber-500/40 text-zinc-300 hover:text-amber-300 text-xs font-mono font-bold px-4 py-3 rounded-xl hover:bg-zinc-900 transition-colors uppercase tracking-wider whitespace-nowrap cursor-pointer"
        >
          SAVE AS DRAFT
        </button>
        <button
          type="button"
          onClick={(e) => handleCalendarPlannerSubmit(e, buildWorkspacePayload('active'))}
          className="flex-[2] bg-amber-400 hover:bg-amber-300 text-black font-black font-mono text-xs py-3 px-4 rounded-xl uppercase tracking-wider whitespace-nowrap transition-all shadow-[0_0_20px_rgba(245,158,11,0.18)] hover:shadow-[0_0_28px_rgba(245,158,11,0.32)] cursor-pointer"
        >
          ⚡ CONFIRM &amp; SEND CONTRACTS
        </button>
      </div>
    </div>
  );
}
