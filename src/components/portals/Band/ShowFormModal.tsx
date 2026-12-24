import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AlertCircle, Check, Copy, Upload, X } from 'lucide-react';
import { GuestListItem, Show, SupportBand, TicketTier } from '../../../types';
import { getShowTicketTiers } from '../../../utils/socialFeedUtils';
import { parseShowExtraNotes } from '../../../utils/showDisplayUtils';
import { buildTourGroupSlug } from '../../../utils/eventDiscoveryUtils';
import ItineraryImporterDrawer, { DraftImportedStop } from './ItineraryImporterDrawer';
import ShowFormCoreRoutingTab from './showForm/ShowFormCoreRoutingTab';
import ShowFormScheduleLineupTab from './showForm/ShowFormScheduleLineupTab';
import ShowFormBoxOfficeTab from './showForm/ShowFormBoxOfficeTab';
import ShowFormAdvancingTab from './showForm/ShowFormAdvancingTab';
import {
  COUNTRIES,
  extractUniqueToursFromShows,
  getRegionsForCountry,
  hydrateGuestList,
  hydrateSupportLineup,
  normalizeCountryCode,
  normalizeHydratedShowType,
  sanitizeShowFormText,
  SHOW_FORM_TABS,
  ShowFormFieldError,
  ShowFormTabId,
  VenueSuggestion,
} from './showForm/showFormConstants';
import {
  getCurrencySymbol,
  normalizeCurrencyCode,
  suggestTimezoneForLocation,
  useLocalePreferences,
} from '../../../utils/localePreferences';

interface ShowFormModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSubmit: (showData: any) => void | Promise<void>;
  onDuplicate?: (show: Show) => void;
  onBatchImportShows?: (stops: DraftImportedStop[]) => void | Promise<void>;
  editingShow?: Show | null;
  shows: Show[];
  initialShowType?: 'headliner' | 'support' | 'opener' | 'festival' | 'tour date' | 'one-off';
  initialOpenImporter?: boolean;
}

export default function ShowFormModal({
  isOpen,
  onClose,
  onSubmit,
  onDuplicate,
  onBatchImportShows,
  editingShow,
  shows,
  initialShowType,
  initialOpenImporter = false,
}: ShowFormModalProps) {
  const localePrefs = useLocalePreferences();
  const defaultCountryCode = normalizeCountryCode(localePrefs.country, 'US') || 'US';

  const [activeTab, setActiveTab] = useState<ShowFormTabId>('core');
  const [isImporterDrawerOpen, setIsImporterDrawerOpen] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [validationErrors, setValidationErrors] = useState<ShowFormFieldError[]>([]);
  const scrollBodyRef = useRef<HTMLDivElement | null>(null);

  // Core Routing State
  const [isPublished, setIsPublished] = useState(false);
  const [eventScope, setEventScope] = useState<'tour' | 'single'>('tour');
  const [tourId, setTourId] = useState('');
  const [showType, setShowType] = useState<'headliner' | 'support' | 'opener' | 'festival'>('headliner');
  const [festivalName, setFestivalName] = useState('');
  const [name, setName] = useState('');
  const [date, setDate] = useState('');
  const [venueAddress, setVenueAddress] = useState('');
  const [city, setCity] = useState('');
  const [stateProvince, setStateProvince] = useState('');
  const [country, setCountry] = useState(defaultCountryCode);
  const [customStateMode, setCustomStateMode] = useState(false);
  const [customCountryMode, setCustomCountryMode] = useState(false);

  // Schedule & Lineup State
  const [isTime24Hour, setIsTime24Hour] = useState<boolean>(localePrefs.timeFormat === '24h');
  const [timezone, setTimezone] = useState<string>(localePrefs.timezone || 'UTC');
  const [timezoneManuallySet, setTimezoneManuallySet] = useState<boolean>(false);
  const [loadInTime, setLoadInTime] = useState('');
  const [soundcheckTime, setSoundcheckTime] = useState('');
  const [doorsTime, setDoorsTime] = useState('');
  const [setTime, setSetTime] = useState('');
  const [merchCallTime, setMerchCallTime] = useState('');
  const [curfewTime, setCurfewTime] = useState('');
  const [stageName, setStageName] = useState('');
  const [timeSlot, setTimeSlot] = useState('all-day');
  const [supportLineup, setSupportLineup] = useState<SupportBand[]>([]);

  // Box Office & Ticketing State
  const [guaranteeAmount, setGuaranteeAmount] = useState<number>(0);
  const [currency, setCurrency] = useState<string>(localePrefs.currency || 'USD');
  const [taxRate, setTaxRate] = useState<number>(0);
  const [taxInclusive, setTaxInclusive] = useState<boolean>(false);
  const [isCashless, setIsCashless] = useState<boolean>(false);
  const [venueCutPercentage, setVenueCutPercentage] = useState<number>(0);
  const [merchSpaceFee, setMerchSpaceFee] = useState<number>(0);
  const [sellerCost, setSellerCost] = useState<number>(0);
  const [expectedAttendance, setExpectedAttendance] = useState<'+100' | '100-300' | '300-700' | '700+'>('100-300');
  const [ticketPrice, setTicketPrice] = useState('');
  const [presalePrice, setPresalePrice] = useState('');
  const [externalTicketUrl, setExternalTicketUrl] = useState('');
  const [ticketTiers, setTicketTiers] = useState<TicketTier[]>([]);
  const [genre, setGenre] = useState('Brutal Death Metal');
  const [tourGroupSlug, setTourGroupSlug] = useState('');
  const [shareEarnEnabled, setShareEarnEnabled] = useState(false);
  const [shareEarnCommissionPct, setShareEarnCommissionPct] = useState<number>(5);

  // Advancing, Guests & Local Intel State
  const [tablesProvided, setTablesProvided] = useState(false);
  const [hangingGridsProvided, setHangingGridsProvided] = useState(false);
  const [shorePower, setShorePower] = useState(false);
  const [audioProductionRequirements, setAudioProductionRequirements] = useState('');
  const [stageBacklineRequirements, setStageBacklineRequirements] = useState('');
  const [promoterContact, setPromoterContact] = useState('');
  const [parkingArrangements, setParkingArrangements] = useState('');
  const [ageRestriction, setAgeRestriction] = useState<'all' | '18' | '21'>('all');
  const [wifiNetwork, setWifiNetwork] = useState('');
  const [wifiPassword, setWifiPassword] = useState('');
  const [dinnerArrangements, setDinnerArrangements] = useState('');
  const [localFoodNotes, setLocalFoodNotes] = useState('');
  const [emergencyMedicalInfo, setEmergencyMedicalInfo] = useState('');
  const [localPharmacyInfo, setLocalPharmacyInfo] = useState('');
  const [isHuntingHospitals, setIsHuntingHospitals] = useState(false);
  const [emergencyLookupNotice, setEmergencyLookupNotice] = useState<string | null>(null);
  const [guestList, setGuestList] = useState<GuestListItem[]>([]);
  const [tempGuestName, setTempGuestName] = useState('');
  const [tempAdditionalCount, setTempAdditionalCount] = useState(0);
  const [isCommunitySubmitted, setIsCommunitySubmitted] = useState(false);
  const [additionalNotes, setAdditionalNotes] = useState('');

  // Venue Autocomplete State
  const [venueSuggestions, setVenueSuggestions] = useState<VenueSuggestion[]>([]);
  const [showVenueDropdown, setShowVenueDropdown] = useState(false);
  const [isSearchingVenues, setIsSearchingVenues] = useState(false);
  const searchTimeoutRef = useRef<number | null>(null);

  const uniqueTours = useMemo(() => extractUniqueToursFromShows(shows), [shows]);

  const existingDuplicateMatch = useMemo(() => {
    if (!date || (!city && !name)) return null;
    return shows.find(
      (s) =>
        s.date === date &&
        ((city && s.city?.toLowerCase() === city.toLowerCase()) ||
          (name && s.name?.toLowerCase() === name.toLowerCase())) &&
        s.id !== editingShow?.id
    );
  }, [date, city, name, shows, editingShow]);

  useEffect(() => {
    if (!isOpen) return;
    setActiveTab('core');
    setValidationErrors([]);
    setEmergencyLookupNotice(null);
    setIsImporterDrawerOpen(Boolean(initialOpenImporter && !editingShow));

    if (editingShow) {
      const extraNotes = parseShowExtraNotes(editingShow);
      const stateVal = editingShow.state_province || '';
      const rawCountryVal = editingShow.country || defaultCountryCode;
      const normalizedCountry = normalizeCountryCode(rawCountryVal);
      const isStandardCountry = COUNTRIES.some((c) => c.code === normalizedCountry);
      const resolvedCountry = isStandardCountry ? normalizedCountry : rawCountryVal;
      const countryRegions = getRegionsForCountry(resolvedCountry);
      const isKnownRegion = countryRegions
        ? countryRegions.some((s) => s.code.toUpperCase() === stateVal.trim().toUpperCase())
        : false;

      setEventScope(editingShow.event_scope || 'tour');
      setTourId(editingShow.tour_id || '');
      setName(editingShow.name || '');
      setFestivalName(editingShow.festival_name || '');
      setVenueAddress(editingShow.venue_address || '');
      setCity(editingShow.city || '');
      setStateProvince(stateVal);
      setCountry(resolvedCountry);
      setCustomStateMode(!countryRegions || (stateVal ? !isKnownRegion : false));
      setCustomCountryMode(Boolean(rawCountryVal && !isStandardCountry));
      setDate(editingShow.date || '');
      setPromoterContact(editingShow.promoter_contact || '');
      setIsTime24Hour(
        editingShow.is_time_24h !== undefined ? Boolean(editingShow.is_time_24h) : localePrefs.timeFormat === '24h'
      );
      setTimezone(
        editingShow.timezone ||
          suggestTimezoneForLocation(resolvedCountry, stateVal, localePrefs.timezone)
      );
      setTimezoneManuallySet(Boolean(editingShow.timezone));

      setLoadInTime(editingShow.load_in_time || '');
      setDoorsTime(editingShow.doors_time || '');
      setSetTime(editingShow.set_time || '');
      setCurfewTime(editingShow.curfew_time || '');
      setMerchCallTime(editingShow.merch_call_time || '');
      setSoundcheckTime(editingShow.soundcheck_time || '');

      setVenueCutPercentage(editingShow.venue_cut_percentage ?? 0);
      setGuaranteeAmount(editingShow.guarantee_amount ?? editingShow.revenue ?? 0);
      setCurrency(
        normalizeCurrencyCode(
          editingShow.currency || editingShow.settlement_currency,
          localePrefs.currency
        )
      );
      setTaxRate(editingShow.tax_rate || 0);
      setTaxInclusive(Boolean(editingShow.tax_inclusive));
      setIsCashless(Boolean(editingShow.is_cashless ?? extraNotes.is_cashless));

      setShowType(normalizeHydratedShowType(editingShow.show_type));
      setExpectedAttendance((editingShow.expected_attendance as any) || '100-300');
      setGuestList(hydrateGuestList(editingShow, extraNotes));

      setMerchSpaceFee(editingShow.merch_space_fee || 0);
      setSellerCost(editingShow.seller_cost || 0);
      setTablesProvided(Boolean(editingShow.tables_provided));
      setHangingGridsProvided(Boolean(editingShow.hanging_grids_provided));
      setShorePower(Boolean(editingShow.shore_power));
      setParkingArrangements(editingShow.parking_arrangements || '');
      setAgeRestriction(((editingShow.age_restriction || 'all') as 'all' | '18' | '21'));
      setWifiNetwork(editingShow.wifi_network || '');
      setWifiPassword(editingShow.wifi_password || '');
      setDinnerArrangements(editingShow.dinner_arrangements || '');
      setLocalFoodNotes(editingShow.local_food_notes || '');
      setEmergencyMedicalInfo(editingShow.emergency_medical_info || '');
      setLocalPharmacyInfo(editingShow.local_pharmacy_info || '');
      setAudioProductionRequirements(
        editingShow.audio_production_requirements || extraNotes.audio_production_requirements || ''
      );
      setStageBacklineRequirements(
        editingShow.stage_backline_requirements || extraNotes.stage_backline_requirements || ''
      );
      setStageName(editingShow.stage_name || '');
      setTimeSlot(editingShow.time_slot || extraNotes.time_slot || 'all-day');
      setSupportLineup(hydrateSupportLineup(editingShow));

      const plainNotes =
        typeof extraNotes.notes === 'string'
          ? extraNotes.notes
          : typeof editingShow.additional_notes === 'string' &&
              !editingShow.additional_notes.trim().startsWith('{')
            ? editingShow.additional_notes
            : '';
      setAdditionalNotes(plainNotes);
      setIsCommunitySubmitted(Boolean(editingShow.is_community_submitted));
      setExternalTicketUrl(editingShow.external_ticket_url || editingShow.ticket_url || '');
      const rawPrice = editingShow.price ?? editingShow.day_of_show_price ?? '';
      setTicketPrice(rawPrice !== undefined && rawPrice !== null ? String(rawPrice) : '');
      setPresalePrice(
        editingShow.presale_price !== undefined && editingShow.presale_price !== null
          ? String(editingShow.presale_price)
          : ''
      );
      setTicketTiers(getShowTicketTiers(editingShow));
      setGenre(editingShow.genre || 'Brutal Death Metal');
      setTourGroupSlug(editingShow.tour_group_slug || '');
      setShareEarnEnabled(Boolean(editingShow.share_earn_enabled));
      setShareEarnCommissionPct(
        Number(editingShow.share_earn_commission_pct) > 0
          ? Number(editingShow.share_earn_commission_pct)
          : 5
      );
      setIsPublished(
        editingShow.is_published !== undefined
          ? Boolean(editingShow.is_published)
          : editingShow.publication_status === 'public_announced'
      );
    } else {
      const normalizedInitType = normalizeHydratedShowType(initialShowType);
      setIsPublished(false);
      setEventScope(
        initialShowType === 'one-off' || initialShowType === 'festival' ? 'single' : 'tour'
      );
      setTourId('');
      setShowType(normalizedInitType);
      setFestivalName('');
      setName('');
      setVenueAddress('');
      setCity('');
      setStateProvince('');
      setCountry(defaultCountryCode);
      setCustomStateMode(!getRegionsForCountry(defaultCountryCode));
      setCustomCountryMode(false);
      setDate(new Date().toISOString().split('T')[0]);
      setPromoterContact('');
      setIsTime24Hour(localePrefs.timeFormat === '24h');
      setTimezone(suggestTimezoneForLocation(defaultCountryCode, '', localePrefs.timezone));
      setTimezoneManuallySet(false);
      setLoadInTime('');
      setDoorsTime('');
      setSetTime('');
      setCurfewTime('');
      setMerchCallTime('');
      setSoundcheckTime('');
      setVenueCutPercentage(0);
      setGuaranteeAmount(500);
      setCurrency(localePrefs.currency || 'USD');
      setTaxRate(0);
      setTaxInclusive(false);
      setIsCashless(false);
      setExpectedAttendance('100-300');
      setGuestList([]);
      setMerchSpaceFee(0);
      setSellerCost(0);
      setTablesProvided(false);
      setHangingGridsProvided(false);
      setShorePower(false);
      setParkingArrangements('');
      setAgeRestriction('all');
      setWifiNetwork('');
      setWifiPassword('');
      setDinnerArrangements('');
      setLocalFoodNotes('');
      setEmergencyMedicalInfo('');
      setLocalPharmacyInfo('');
      setAudioProductionRequirements('');
      setStageBacklineRequirements('');
      setStageName('');
      setTimeSlot('all-day');
      setSupportLineup([]);
      setAdditionalNotes('');
      setIsCommunitySubmitted(false);
      setExternalTicketUrl('');
      setTicketPrice('');
      setPresalePrice('');
      setTicketTiers([]);
      setGenre('Brutal Death Metal');
      setTourGroupSlug('');
      setShareEarnEnabled(false);
      setShareEarnCommissionPct(5);
    }
  }, [editingShow, isOpen, initialShowType, initialOpenImporter, defaultCountryCode, localePrefs.currency, localePrefs.timeFormat, localePrefs.timezone]);

  // Auto-suggest venue timezone when country or state/province changes (unless user picked one manually)
  useEffect(() => {
    if (!isOpen || timezoneManuallySet) return;
    setTimezone(suggestTimezoneForLocation(country, stateProvince, localePrefs.timezone));
  }, [country, stateProvince, isOpen, timezoneManuallySet, localePrefs.timezone]);

  const errorsByField = useMemo(() => {
    const map: Record<string, ShowFormFieldError> = {};
    for (const err of validationErrors) {
      map[err.field] = err;
    }
    return map;
  }, [validationErrors]);

  const clearFieldError = (field: string) => {
    setValidationErrors((prev) => prev.filter((e) => e.field !== field));
  };

  const scrollToField = (tab: ShowFormTabId, elementId: string) => {
    setActiveTab(tab);
    window.setTimeout(() => {
      const target = document.getElementById(elementId);
      if (target) {
        target.scrollIntoView({ behavior: 'smooth', block: 'center' });
        if (typeof (target as HTMLElement).focus === 'function') {
          (target as HTMLElement).focus();
        }
      } else if (scrollBodyRef.current) {
        scrollBodyRef.current.scrollTo({ top: 0, behavior: 'smooth' });
      }
    }, 60);
  };

  const handleVenueSearch = (query: string) => {
    setName(query);
    if (!query || query.length < 3) {
      setVenueSuggestions([]);
      setShowVenueDropdown(false);
      return;
    }

    setShowVenueDropdown(true);
    setIsSearchingVenues(true);

    if (searchTimeoutRef.current) {
      window.clearTimeout(searchTimeoutRef.current);
    }

    searchTimeoutRef.current = window.setTimeout(async () => {
      const qLower = query.toLowerCase();
      const localMatches: VenueSuggestion[] = [];
      const seenNames = new Set<string>();

      shows.forEach((s) => {
        if (s.name && s.name.toLowerCase().includes(qLower) && !seenNames.has(s.name.toLowerCase())) {
          seenNames.add(s.name.toLowerCase());
          localMatches.push({
            name: s.name,
            address: s.venue_address,
            city: s.city,
            state: s.state_province,
            country: s.country,
            source: 'directory',
          });
        }
      });

      if (localMatches.length > 0) {
        setVenueSuggestions(localMatches.slice(0, 5));
        setIsSearchingVenues(false);
        return;
      }

      try {
        const res = await fetch(
          `https://nominatim.openstreetmap.org/search?q=${encodeURIComponent(query)}&format=jsonv2&addressdetails=1&limit=5`,
          {
            headers: {
              'User-Agent': 'NexusCore/1.0 (tourmanagement)',
            },
          }
        );
        if (!res.ok) throw new Error(`Nominatim status ${res.status}`);
        const contentType = res.headers.get('content-type') || '';
        if (!contentType.includes('application/json')) throw new Error('Non-JSON autocomplete response');
        const data = await res.json();
        if (Array.isArray(data) && data.length > 0) {
          const webMatches: VenueSuggestion[] = data.map((item: any) => ({
            name: item?.name || String(item.display_name || '').split(',')[0],
            address: item.address?.road
              ? `${item.address?.house_number || ''} ${item.address?.road}`.trim()
              : '',
            city: item.address?.city || item.address?.town || item.address?.village || '',
            state: item.address?.state || '',
            country: item.address?.country || '',
            source: 'online',
          }));
          const validMatches = webMatches.filter((m) => m.name && m.name.toLowerCase().includes(qLower));
          setVenueSuggestions(validMatches.length > 0 ? validMatches : webMatches);
        } else {
          setVenueSuggestions([]);
        }
      } catch {
        setVenueSuggestions([]);
      } finally {
        setIsSearchingVenues(false);
      }
    }, 500);
  };

  const handleSelectVenueSuggestion = (sug: VenueSuggestion) => {
    setName(sug.name || '');
    if (sug.address) setVenueAddress(sug.address);
    if (sug.city) setCity(sug.city);
    const normalizedSugCountry = sug.country ? normalizeCountryCode(sug.country) : '';
    const isStandardCountry = normalizedSugCountry
      ? COUNTRIES.some((c) => c.code === normalizedSugCountry)
      : false;
    const resolvedSugCountry = isStandardCountry
      ? normalizedSugCountry
      : sug.country || defaultCountryCode;
    setCountry(resolvedSugCountry);
    setCustomCountryMode(Boolean(sug.country && !isStandardCountry));

    const regions = getRegionsForCountry(resolvedSugCountry);
    if (sug.state) {
      setStateProvince(sug.state);
      const isKnownRegion = regions
        ? regions.some(
            (s) =>
              s.code.toUpperCase() === sug.state!.trim().toUpperCase() ||
              s.name.toUpperCase() === sug.state!.trim().toUpperCase()
          )
        : false;
      setCustomStateMode(!regions || !isKnownRegion);
    } else {
      setCustomStateMode(!regions);
    }
    setShowVenueDropdown(false);
  };

  const handleToggleTimeFormat = (nextIs24h: boolean) => {
    setIsTime24Hour(nextIs24h);
    localePrefs.updatePreferences({ timeFormat: nextIs24h ? '24h' : '12h' });
  };

  const handleAddSupportBand = () => {
    setSupportLineup((prev) => [...prev, { name: '', start_time: '', end_time: '' }]);
  };

  const handleUpdateSupportBand = (index: number, field: keyof SupportBand, value: string) => {
    setSupportLineup((prev) => {
      const next = [...prev];
      next[index] = { ...next[index], [field]: value };
      return next;
    });
  };

  const handleRemoveSupportBand = (index: number) => {
    setSupportLineup((prev) => prev.filter((_, i) => i !== index));
  };

  const handleAddGuest = () => {
    if (!tempGuestName.trim()) return;
    setGuestList((prev) => [
      ...prev,
      {
        id: Math.random().toString(36).substring(2, 9),
        name: tempGuestName.trim(),
        additional_count: tempAdditionalCount,
      },
    ]);
    setTempGuestName('');
    setTempAdditionalCount(0);
  };

  const handleRemoveGuest = (id: string) => {
    setGuestList((prev) => prev.filter((g) => g.id !== id));
  };

  const handleAutoSuggestEmergency = async () => {
    if (!venueAddress.trim() || !city.trim()) {
      setEmergencyLookupNotice(
        'Enter both Venue Street Address and City on Core Routing first, or fill in the local ER template below.'
      );
      if (!emergencyMedicalInfo.trim()) {
        setEmergencyMedicalInfo('Nearest Hospital: [Name]\nAddress: [Address]\nPhone: [Phone]');
      }
      if (!localPharmacyInfo.trim()) {
        setLocalPharmacyInfo('Nearest Pharmacy: [Name]\nAddress: [Address]');
      }
      return;
    }

    setEmergencyLookupNotice(null);
    setIsHuntingHospitals(true);
    try {
      const q = encodeURIComponent(`${venueAddress}, ${city}`);
      const geoRes = await fetch(`https://nominatim.openstreetmap.org/search?format=json&q=${q}`);
      if (!geoRes.ok) throw new Error(`Geocoding failed (${geoRes.status})`);
      const geoData = await geoRes.json();
      if (!Array.isArray(geoData) || geoData.length === 0) throw new Error('Address not found');

      const { lat, lon } = geoData[0];
      const overpassQuery = `[out:json];
        (
          nwr(around:5000,${lat},${lon})["amenity"="hospital"];
          nwr(around:5000,${lat},${lon})["amenity"="clinic"];
          node(around:5000,${lat},${lon})["amenity"="pharmacy"];
          node(around:2000,${lat},${lon})["amenity"="restaurant"];
          node(around:2000,${lat},${lon})["amenity"="cafe"];
        );
        out center;`;

      const poiRes = await fetch('https://overpass-api.de/api/interpreter', {
        method: 'POST',
        body: overpassQuery,
      });
      if (!poiRes.ok) throw new Error(`Overpass failed (${poiRes.status})`);
      const poiData = await poiRes.json();
      const elements = poiData?.elements || [];

      const blacklistedKeywords = [
        'rehab',
        'rehabilitation',
        'dental',
        'dentist',
        'veterinary',
        'animal',
        'pet',
        'nursing',
        'retirement',
        'psychiatric',
        'mental',
        'addiction',
        'substance',
        'skin',
        'cosmetic',
        'spa',
        'therapy',
        'chiropractic',
        'orthodontic',
        'family medicine',
        'pediatric',
        'physiotherapy',
        'optometry',
        'wellness',
        'massage',
        'acupuncture',
        'beauty',
        'laser',
        'podiatry',
      ];

      const hospitals = elements.filter((e: any) => e.tags?.amenity === 'hospital');
      const cleanHospitals = hospitals.filter((h: any) => {
        const lower = (h.tags?.name || '').toLowerCase();
        return !blacklistedKeywords.some((kw) => lower.includes(kw));
      });

      let selectedHospital =
        cleanHospitals.find(
          (h: any) =>
            h.tags?.emergency === 'yes' || (h.tags?.name || '').toLowerCase().includes('emergency')
        ) ||
        cleanHospitals.find(
          (h: any) =>
            (h.tags?.name || '').toLowerCase().includes('medical center') ||
            (h.tags?.name || '').toLowerCase().includes('hospital')
        ) ||
        cleanHospitals[0] ||
        null;

      if (!selectedHospital) {
        const clinics = elements.filter((e: any) => e.tags?.amenity === 'clinic');
        const cleanClinics = clinics.filter((c: any) => {
          const lower = (c.tags?.name || '').toLowerCase();
          return !blacklistedKeywords.some((kw) => lower.includes(kw));
        });
        selectedHospital =
          cleanClinics.find(
            (c: any) =>
              c.tags?.emergency === 'yes' ||
              (c.tags?.name || '').toLowerCase().includes('urgent') ||
              (c.tags?.name || '').toLowerCase().includes('emergency')
          ) ||
          cleanClinics[0] ||
          hospitals[0] ||
          null;
      }

      if (selectedHospital) {
        const hName = selectedHospital.tags?.name || 'Nearest Emergency Room';
        let hAddr = `${city} Area`;
        if (selectedHospital.tags?.['addr:housenumber'] && selectedHospital.tags?.['addr:street']) {
          hAddr = `${selectedHospital.tags['addr:housenumber']} ${selectedHospital.tags['addr:street']}`;
          if (selectedHospital.tags?.['addr:city']) {
            hAddr += `, ${selectedHospital.tags['addr:city']}`;
          }
        } else if (selectedHospital.tags?.['addr:full'] || selectedHospital.tags?.['contact:address']) {
          hAddr = selectedHospital.tags['addr:full'] || selectedHospital.tags['contact:address'];
        }
        const phone = selectedHospital.tags?.phone || selectedHospital.tags?.['contact:phone'];
        setEmergencyMedicalInfo(
          `${hName}\nAddress: ${hAddr}${phone ? `\nPhone: ${phone}` : ''}`
        );
      } else {
        setEmergencyLookupNotice('No nearby emergency facility returned from map lookup.');
      }

      const pharmacies = elements.filter((e: any) => e.tags?.amenity === 'pharmacy');
      if (pharmacies.length > 0) {
        const p = pharmacies[0];
        const pAddr =
          p.tags?.['addr:housenumber'] && p.tags?.['addr:street']
            ? `${p.tags['addr:housenumber']} ${p.tags['addr:street']}, ${p.tags?.['addr:city'] || city}`
            : city;
        setLocalPharmacyInfo(`${p.tags?.name || 'Local Pharmacy'}\n${pAddr}`);
      }

      const food = elements
        .filter((e: any) => e.tags?.amenity === 'restaurant' || e.tags?.amenity === 'cafe')
        .slice(0, 2);
      if (food.length > 0 && !localFoodNotes.trim()) {
        setLocalFoodNotes(
          food
            .map(
              (f: any, idx: number) =>
                `${idx + 1}. ${f.tags?.name || 'Local Spot'} (${f.tags?.cuisine || f.tags?.amenity || 'Food'})`
            )
            .join('\n')
        );
      }
    } catch {
      setEmergencyLookupNotice('Unable to auto-locate nearby facilities right now. Enter details manually.');
    } finally {
      setIsHuntingHospitals(false);
    }
  };

  const handleFormSubmit = async (e: React.FormEvent) => {
    e.preventDefault();

    const errs: ShowFormFieldError[] = [];
    if (!name.trim()) {
      errs.push({
        field: 'name',
        message: 'Venue or event name is required.',
        tab: 'core',
        elementId: 'field-show-name',
      });
    }
    if (!date.trim()) {
      errs.push({
        field: 'date',
        message: 'Show date is required.',
        tab: 'core',
        elementId: 'field-show-date',
      });
    }
    if (!loadInTime.trim()) {
      errs.push({
        field: 'loadInTime',
        message: 'Load-In time is required.',
        tab: 'schedule',
        elementId: 'field-load-in-time',
      });
    }
    if (!setTime.trim()) {
      errs.push({
        field: 'setTime',
        message: 'Set time is required.',
        tab: 'schedule',
        elementId: 'field-set-time',
      });
    }
    if (externalTicketUrl.trim()) {
      try {
        const parsed = new URL(externalTicketUrl.trim());
        if (!['http:', 'https:'].includes(parsed.protocol)) {
          throw new Error('Invalid protocol');
        }
      } catch {
        errs.push({
          field: 'externalTicketUrl',
          message: 'Enter a valid https:// or http:// ticket URL.',
          tab: 'boxoffice',
          elementId: 'field-external-ticket-url',
        });
      }
    }

    if (errs.length > 0) {
      setValidationErrors(errs);
      scrollToField(errs[0].tab, errs[0].elementId);
      return;
    }

    const validTiers = ticketTiers
      .filter(
        (t) =>
          String(t.name || '').trim().length > 0 &&
          Number.isFinite(Number(t.price)) &&
          Number(t.price) >= 0
      )
      .map((t, idx) => ({
        ...t,
        id: t.id || `tier_${idx}_${Date.now()}`,
        name: sanitizeShowFormText(String(t.name)),
        price: Number(t.price),
        capacity: Number.isFinite(Number(t.capacity)) && Number(t.capacity) > 0 ? Number(t.capacity) : 0,
        sold: Number.isFinite(Number(t.sold)) && Number(t.sold) >= 0 ? Number(t.sold) : 0,
        description: t.description ? sanitizeShowFormText(t.description) : undefined,
        includesMerch: Boolean(t.includesMerch),
      }));

    const cleanedPlainNotes = sanitizeShowFormText(additionalNotes);
    const existingExtra = parseShowExtraNotes(editingShow);
    const mergedExtra: Record<string, any> = { ...existingExtra };

    if (cleanedPlainNotes) {
      mergedExtra.notes = cleanedPlainNotes;
    } else {
      delete mergedExtra.notes;
    }
    if (validTiers.length > 0) {
      mergedExtra.ticket_tiers = validTiers;
    } else {
      delete mergedExtra.ticket_tiers;
      delete mergedExtra.ticketTiers;
    }

    const cleanTimeSlot = sanitizeShowFormText(timeSlot || 'all-day');
    const cleanAudioSpecs = sanitizeShowFormText(audioProductionRequirements);
    const cleanBacklineSpecs = sanitizeShowFormText(stageBacklineRequirements);
    if (cleanTimeSlot) mergedExtra.time_slot = cleanTimeSlot;
    if (cleanAudioSpecs) {
      mergedExtra.audio_production_requirements = cleanAudioSpecs;
    } else {
      delete mergedExtra.audio_production_requirements;
    }
    if (cleanBacklineSpecs) {
      mergedExtra.stage_backline_requirements = cleanBacklineSpecs;
    } else {
      delete mergedExtra.stage_backline_requirements;
    }
    if (guestList.length > 0) {
      mergedExtra.guest_list = guestList;
    } else {
      delete mergedExtra.guest_list;
    }
    if (isCashless) {
      mergedExtra.is_cashless = true;
    } else {
      delete mergedExtra.is_cashless;
    }

    const serializedNotes =
      Object.keys(mergedExtra).length === 0
        ? ''
        : Object.keys(mergedExtra).length === 1 && typeof mergedExtra.notes === 'string'
          ? mergedExtra.notes
          : JSON.stringify(mergedExtra);

    const cleanExternalUrl = sanitizeShowFormText(externalTicketUrl);
    const cleanTicketPrice = sanitizeShowFormText(ticketPrice);
    const cleanPresalePrice = sanitizeShowFormText(presalePrice);
    const canonicalCurrency = normalizeCurrencyCode(currency, localePrefs.currency);
    const currSym = getCurrencySymbol(canonicalCurrency);
    const resolvedPrice =
      cleanTicketPrice ||
      (cleanPresalePrice
        ? (/^[^\d\s]/.test(cleanPresalePrice) ? cleanPresalePrice : `${currSym}${cleanPresalePrice}`)
        : validTiers.length > 0
          ? validTiers.length > 1
            ? `From ${currSym}${Math.min(...validTiers.map((t) => t.price))}`
            : `${currSym}${validTiers[0].price}`
          : cleanExternalUrl
            ? 'External Tickets'
            : undefined);

    const cleanName = sanitizeShowFormText(name);
    const cleanFestivalName =
      showType === 'festival'
        ? sanitizeShowFormText(festivalName) || 'Festival Set'
        : sanitizeShowFormText(festivalName);
    const canonicalCountry = normalizeCountryCode(country) || sanitizeShowFormText(country);

    const payload = {
      id: editingShow?.id,
      created_at: editingShow?.created_at,
      event_scope: eventScope,
      tour_id: eventScope === 'tour' ? sanitizeShowFormText(tourId) : '',
      name: cleanName,
      show_name: cleanFestivalName || cleanName,
      venue: cleanName,
      venue_name: cleanName,
      festival_name: cleanFestivalName || '',
      venue_address: sanitizeShowFormText(venueAddress),
      city: sanitizeShowFormText(city),
      state_province: sanitizeShowFormText(stateProvince),
      country: canonicalCountry,
      date,
      promoter_contact: sanitizeShowFormText(promoterContact),
      load_in_time: loadInTime,
      doors_time: doorsTime,
      set_time: setTime,
      curfew_time: curfewTime,
      merch_call_time: sanitizeShowFormText(merchCallTime),
      soundcheck_time: sanitizeShowFormText(soundcheckTime),
      is_time_24h: isTime24Hour,
      timezone: timezone || localePrefs.timezone,
      venue_cut_percentage: Number(venueCutPercentage) || 0,
      guarantee_amount: Number(guaranteeAmount) || 0,
      revenue: Number(guaranteeAmount) || 0,
      currency: canonicalCurrency,
      settlement_currency: canonicalCurrency,
      tax_rate: Number(taxRate) || 0,
      tax_inclusive: taxInclusive,
      is_cashless: isCashless,
      show_type: showType,
      expected_attendance: expectedAttendance,
      guest_list: guestList,
      merch_space_fee: Number(merchSpaceFee) || 0,
      seller_cost: Number(sellerCost) || 0,
      tables_provided: tablesProvided,
      hanging_grids_provided: hangingGridsProvided,
      shore_power: shorePower,
      parking_arrangements: sanitizeShowFormText(parkingArrangements),
      age_restriction: ageRestriction,
      wifi_network: sanitizeShowFormText(wifiNetwork),
      wifi_password: sanitizeShowFormText(wifiPassword),
      dinner_arrangements: sanitizeShowFormText(dinnerArrangements),
      local_food_notes: sanitizeShowFormText(localFoodNotes),
      emergency_medical_info: sanitizeShowFormText(emergencyMedicalInfo),
      local_pharmacy_info: sanitizeShowFormText(localPharmacyInfo),
      audio_production_requirements: cleanAudioSpecs,
      stage_backline_requirements: cleanBacklineSpecs,
      stage_name: sanitizeShowFormText(stageName),
      time_slot: cleanTimeSlot,
      support_lineup: supportLineup.filter((b) => b.name.trim().length > 0),
      additional_notes: serializedNotes,
      is_community_submitted: isCommunitySubmitted,
      external_ticket_url: cleanExternalUrl,
      ticket_url: cleanExternalUrl,
      price: resolvedPrice,
      presale_price: cleanPresalePrice || undefined,
      ticket_tiers: validTiers,
      genre: genre || 'Brutal Death Metal',
      tour_group_slug:
        sanitizeShowFormText(tourGroupSlug) ||
        buildTourGroupSlug(cleanName, eventScope === 'tour' ? tourId : cleanFestivalName || cleanName),
      share_earn_enabled: shareEarnEnabled,
      share_earn_commission_pct: Math.min(30, Math.max(1, Number(shareEarnCommissionPct) || 5)),
      is_published: isPublished,
      publication_status: isPublished ? 'public_announced' : 'embargoed_private',
      status: editingShow?.status || 'Active',
    };

    try {
      setIsSubmitting(true);
      await Promise.resolve(onSubmit(payload));
    } finally {
      setIsSubmitting(false);
    }
  };

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 bg-black/85 backdrop-blur-md flex items-center justify-center sm:p-4 overflow-hidden">
      <div
        id="show-form-modal-container"
        role="dialog"
        aria-modal="true"
        aria-labelledby="show-form-modal-title"
        className="w-full h-full sm:h-auto sm:max-h-[88vh] sm:max-w-[680px] bg-[#090a0f] sm:border sm:border-zinc-800 sm:rounded-2xl shadow-[0_24px_80px_rgba(0,0,0,0.85)] relative flex flex-col overflow-hidden"
      >
        {/* Top Accent Line */}
        <div className="h-[2px] w-full bg-gradient-to-r from-[#8B5CF6] via-[#10b981] to-[#8B5CF6] shrink-0" />

        {/* Compact Dark-Obsidian Header */}
        <div className="shrink-0 bg-[#0d0f17] border-b border-zinc-800/90 px-4 py-3.5 sm:px-6 flex items-center justify-between gap-3">
          <div className="min-w-0">
            <h2
              id="show-form-modal-title"
              className="text-base sm:text-lg font-display font-black tracking-tight text-white uppercase truncate"
            >
              {editingShow ? 'Update Show Details' : 'Schedule New Tour Stop'}
            </h2>
            <p className="text-[11px] font-mono text-zinc-400 truncate">
              Configure routing, call times, ticketing &amp; advancing logistics
            </p>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {!editingShow && (
              <button
                type="button"
                onClick={() => setIsImporterDrawerOpen(true)}
                className="min-h-[38px] inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[#8B5CF6]/15 hover:bg-[#8B5CF6]/25 border border-[#8B5CF6]/50 text-violet-200 font-mono font-bold text-[10px] uppercase tracking-wider whitespace-nowrap cursor-pointer transition-colors"
              >
                <Upload className="w-3.5 h-3.5 text-[#8B5CF6]" />
                <span className="hidden xs:inline">Flyer / Tour Importer</span>
                <span className="xs:hidden">Importer</span>
              </button>
            )}

            {editingShow && onDuplicate && (
              <button
                type="button"
                onClick={() => {
                  onDuplicate(editingShow);
                  onClose();
                }}
                className="min-h-[38px] inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-emerald-500/10 hover:bg-emerald-500/20 border border-emerald-500/40 text-emerald-300 font-mono font-bold text-[10px] uppercase tracking-wider whitespace-nowrap cursor-pointer transition-colors"
              >
                <Copy className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">Duplicate</span>
              </button>
            )}

            <button
              type="button"
              onClick={onClose}
              aria-label="Close show form"
              className="min-w-[38px] min-h-[38px] flex items-center justify-center text-zinc-400 hover:text-white bg-zinc-900 hover:bg-zinc-800 rounded-xl border border-zinc-800 transition-colors cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* 4-Tab Segmented Switcher */}
        <div className="shrink-0 bg-[#0b0d14] border-b border-zinc-800/80 px-4 py-2.5 sm:px-6 overflow-x-auto">
          <div className="flex items-center gap-1.5 min-w-max sm:grid sm:grid-cols-4">
            {SHOW_FORM_TABS.map((tab) => {
              const tabErrCount = validationErrors.filter((e) => e.tab === tab.id).length;
              const isSelected = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setActiveTab(tab.id)}
                  className={`min-h-[38px] px-3 py-1.5 rounded-lg font-mono text-[10px] sm:text-[11px] font-bold uppercase tracking-wider whitespace-nowrap flex items-center justify-center gap-1.5 border transition-all cursor-pointer ${
                    isSelected
                      ? 'bg-[#8B5CF6] text-white border-[#8B5CF6] shadow-[0_0_16px_rgba(139,92,246,0.25)]'
                      : 'bg-[#0e1017] border-zinc-800 text-zinc-400 hover:text-white hover:border-zinc-700'
                  }`}
                >
                  <span>{tab.label}</span>
                  {tabErrCount > 0 && (
                    <span className="px-1.5 py-0.5 rounded-full bg-rose-500 text-white text-[9px] font-black leading-none">
                      {tabErrCount}
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        </div>

        {/* Form Body + Non-Overlapping Pinned Footer */}
        <form onSubmit={handleFormSubmit} noValidate className="flex-1 flex flex-col min-h-0">
          <div
            ref={scrollBodyRef}
            className="flex-1 overflow-y-auto p-4 sm:p-6 space-y-5 text-left"
          >
            {validationErrors.length > 0 && (
              <div
                role="alert"
                className="bg-rose-950/35 border border-rose-500/45 rounded-xl p-3 space-y-1.5"
              >
                <div className="flex items-center gap-2 text-xs font-mono font-bold text-rose-300 uppercase">
                  <AlertCircle className="w-4 h-4 text-rose-400 shrink-0" />
                  <span>Complete required fields before saving</span>
                </div>
                <div className="flex flex-wrap gap-1.5 pt-1">
                  {validationErrors.map((err) => (
                    <button
                      key={err.field}
                      type="button"
                      onClick={() => scrollToField(err.tab, err.elementId)}
                      className="text-[11px] font-mono text-rose-200 underline decoration-rose-400/60 hover:text-white cursor-pointer"
                    >
                      {err.message}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {activeTab === 'core' && (
              <ShowFormCoreRoutingTab
                isPublished={isPublished}
                setIsPublished={setIsPublished}
                eventScope={eventScope}
                setEventScope={setEventScope}
                showType={showType}
                setShowType={setShowType}
                festivalName={festivalName}
                setFestivalName={setFestivalName}
                tourId={tourId}
                setTourId={setTourId}
                uniqueTours={uniqueTours}
                name={name}
                onVenueSearch={handleVenueSearch}
                showVenueDropdown={showVenueDropdown}
                setShowVenueDropdown={setShowVenueDropdown}
                isSearchingVenues={isSearchingVenues}
                venueSuggestions={venueSuggestions}
                onSelectVenueSuggestion={handleSelectVenueSuggestion}
                date={date}
                setDate={setDate}
                venueAddress={venueAddress}
                setVenueAddress={setVenueAddress}
                city={city}
                setCity={setCity}
                stateProvince={stateProvince}
                setStateProvince={setStateProvince}
                customStateMode={customStateMode}
                setCustomStateMode={setCustomStateMode}
                country={country}
                setCountry={setCountry}
                customCountryMode={customCountryMode}
                setCustomCountryMode={setCustomCountryMode}
                existingDuplicateMatch={existingDuplicateMatch}
                errorsByField={errorsByField}
                clearFieldError={clearFieldError}
              />
            )}

            {activeTab === 'schedule' && (
              <ShowFormScheduleLineupTab
                isTime24Hour={isTime24Hour}
                onToggleTimeFormat={handleToggleTimeFormat}
                timezone={timezone}
                onChangeTimezone={(tz) => {
                  setTimezone(tz);
                  setTimezoneManuallySet(true);
                }}
                loadInTime={loadInTime}
                setLoadInTime={setLoadInTime}
                soundcheckTime={soundcheckTime}
                setSoundcheckTime={setSoundcheckTime}
                doorsTime={doorsTime}
                setDoorsTime={setDoorsTime}
                setTime={setTime}
                setSetTime={setSetTime}
                merchCallTime={merchCallTime}
                setMerchCallTime={setMerchCallTime}
                curfewTime={curfewTime}
                setCurfewTime={setCurfewTime}
                stageName={stageName}
                setStageName={setStageName}
                timeSlot={timeSlot}
                setTimeSlot={setTimeSlot}
                supportLineup={supportLineup}
                onAddSupportBand={handleAddSupportBand}
                onUpdateSupportBand={handleUpdateSupportBand}
                onRemoveSupportBand={handleRemoveSupportBand}
                errorsByField={errorsByField}
                clearFieldError={clearFieldError}
              />
            )}

            {activeTab === 'boxoffice' && (
              <ShowFormBoxOfficeTab
                guaranteeAmount={guaranteeAmount}
                setGuaranteeAmount={setGuaranteeAmount}
                currency={currency}
                setCurrency={setCurrency}
                taxRate={taxRate}
                setTaxRate={setTaxRate}
                taxInclusive={taxInclusive}
                setTaxInclusive={setTaxInclusive}
                isCashless={isCashless}
                setIsCashless={setIsCashless}
                venueCutPercentage={venueCutPercentage}
                setVenueCutPercentage={setVenueCutPercentage}
                merchSpaceFee={merchSpaceFee}
                setMerchSpaceFee={setMerchSpaceFee}
                sellerCost={sellerCost}
                setSellerCost={setSellerCost}
                expectedAttendance={expectedAttendance}
                setExpectedAttendance={setExpectedAttendance}
                ticketPrice={ticketPrice}
                setTicketPrice={setTicketPrice}
                presalePrice={presalePrice}
                setPresalePrice={setPresalePrice}
                externalTicketUrl={externalTicketUrl}
                setExternalTicketUrl={setExternalTicketUrl}
                ticketTiers={ticketTiers}
                setTicketTiers={setTicketTiers}
                genre={genre}
                setGenre={setGenre}
                tourGroupSlug={tourGroupSlug}
                setTourGroupSlug={setTourGroupSlug}
                shareEarnEnabled={shareEarnEnabled}
                setShareEarnEnabled={setShareEarnEnabled}
                shareEarnCommissionPct={shareEarnCommissionPct}
                setShareEarnCommissionPct={setShareEarnCommissionPct}
                errorsByField={errorsByField}
                clearFieldError={clearFieldError}
              />
            )}

            {activeTab === 'advancing' && (
              <ShowFormAdvancingTab
                tablesProvided={tablesProvided}
                setTablesProvided={setTablesProvided}
                hangingGridsProvided={hangingGridsProvided}
                setHangingGridsProvided={setHangingGridsProvided}
                shorePower={shorePower}
                setShorePower={setShorePower}
                audioProductionRequirements={audioProductionRequirements}
                setAudioProductionRequirements={setAudioProductionRequirements}
                stageBacklineRequirements={stageBacklineRequirements}
                setStageBacklineRequirements={setStageBacklineRequirements}
                promoterContact={promoterContact}
                setPromoterContact={setPromoterContact}
                parkingArrangements={parkingArrangements}
                setParkingArrangements={setParkingArrangements}
                ageRestriction={ageRestriction}
                setAgeRestriction={setAgeRestriction}
                wifiNetwork={wifiNetwork}
                setWifiNetwork={setWifiNetwork}
                wifiPassword={wifiPassword}
                setWifiPassword={setWifiPassword}
                dinnerArrangements={dinnerArrangements}
                setDinnerArrangements={setDinnerArrangements}
                localFoodNotes={localFoodNotes}
                setLocalFoodNotes={setLocalFoodNotes}
                emergencyMedicalInfo={emergencyMedicalInfo}
                setEmergencyMedicalInfo={setEmergencyMedicalInfo}
                localPharmacyInfo={localPharmacyInfo}
                setLocalPharmacyInfo={setLocalPharmacyInfo}
                isHuntingHospitals={isHuntingHospitals}
                emergencyLookupNotice={emergencyLookupNotice}
                onAutoSuggestEmergency={handleAutoSuggestEmergency}
                guestList={guestList}
                tempGuestName={tempGuestName}
                setTempGuestName={setTempGuestName}
                tempAdditionalCount={tempAdditionalCount}
                setTempAdditionalCount={setTempAdditionalCount}
                onAddGuest={handleAddGuest}
                onRemoveGuest={handleRemoveGuest}
                isCommunitySubmitted={isCommunitySubmitted}
                setIsCommunitySubmitted={setIsCommunitySubmitted}
                additionalNotes={additionalNotes}
                setAdditionalNotes={setAdditionalNotes}
              />
            )}
          </div>

          {/* Pinned Non-Overlapping Footer */}
          <div className="shrink-0 border-t border-zinc-800/90 bg-[#0d0f17] px-4 py-3 sm:px-6 flex items-center justify-between gap-3">
            <button
              type="button"
              onClick={onClose}
              className="min-h-[44px] px-4 rounded-xl border border-zinc-700 bg-zinc-900 hover:bg-zinc-800 text-zinc-200 font-mono font-bold text-xs uppercase tracking-wider whitespace-nowrap cursor-pointer transition-colors"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={isSubmitting}
              className="min-h-[44px] flex-1 sm:flex-initial sm:min-w-[210px] px-5 rounded-xl bg-[#10b981] hover:bg-emerald-400 disabled:opacity-60 text-black font-mono font-black text-xs uppercase tracking-widest whitespace-nowrap flex items-center justify-center gap-2 cursor-pointer transition-colors shadow-[0_0_20px_rgba(16,185,129,0.22)]"
            >
              <Check className="w-4 h-4 text-black stroke-[3px]" />
              <span>{editingShow ? 'Update Show Details' : 'Save Show'}</span>
            </button>
          </div>
        </form>
      </div>

      <ItineraryImporterDrawer
        isOpen={isImporterDrawerOpen}
        onClose={() => setIsImporterDrawerOpen(false)}
        onCommitStops={async (selected) => {
          if (!selected || selected.length === 0) return;
          if (selected.length === 1) {
            const first = selected[0];
            if (first.date) setDate(first.date);
            if (first.city) setCity(first.city);
            if (first.state_province) setStateProvince(first.state_province);
            if (first.matchedVenue?.name || first.venue_name) {
              setName(first.matchedVenue?.name || first.venue_name || '');
            }
            if (first.notes) setAdditionalNotes(first.notes);
            clearFieldError('name');
            clearFieldError('date');
            setIsImporterDrawerOpen(false);
            return;
          }
          if (onBatchImportShows) {
            await onBatchImportShows(selected);
            setIsImporterDrawerOpen(false);
            onClose();
            return;
          }
          const first = selected[0];
          if (first.date) setDate(first.date);
          if (first.city) setCity(first.city);
          if (first.state_province) setStateProvince(first.state_province);
          if (first.matchedVenue?.name || first.venue_name) {
            setName(first.matchedVenue?.name || first.venue_name || '');
          }
          setIsImporterDrawerOpen(false);
        }}
      />
    </div>
  );
}
