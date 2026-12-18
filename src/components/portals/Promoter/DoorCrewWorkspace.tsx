import React, { useState, useEffect, useRef, useCallback, useMemo } from 'react';
import jsQR from 'jsqr';
import {
  Camera,
  CameraOff,
  CheckCircle2,
  AlertTriangle,
  XCircle,
  QrCode,
  RefreshCw,
  X,
  Plus,
  Minus,
  Users,
  Search,
  Cloud,
  Radio,
  Bluetooth,
  BluetoothConnected,
  SwitchCamera,
  Upload,
} from 'lucide-react';
import MarqueeText from '../../MarqueeText';
import {
  EventTicketPass,
  fetchTicketsForShow,
  validateAndRedeemTicketCode,
  toggleTicketCheckInStatus,
} from '../../../services/ticketPassService';
import { getSupabase, executeWithSchemaResilience, ensureUUID } from '../../../supabase';
import { invalidateSupabaseQueryCache } from '../../../lib/supabaseQueryCache';
import {
  useLocalePreferences,
  formatCurrency,
  normalizeCurrencyCode,
  formatTimeWithPreference,
} from '../../../utils/localePreferences';
import { GuestListEntry, ShowGuestListRecord } from './PromoterGuestListModal';

interface DoorCrewWorkspaceProps {
  onClose: () => void;
  triggerNotification?: (msg: string) => void;
  playLocalBeep?: (freq?: number, type?: OscillatorType, duration?: number) => void;
  initialTickets?: Ticket[];
  venueCapacity?: number;
  doorTicketPrice?: number;
  currency?: string;
  eventId?: string;
  showName?: string;
}

type Ticket = {
  id: string;
  name: string;
  sku: string;
  variant: string;
  scanned: boolean;
  checkedInAt?: string | null;
  isQrPass?: boolean;
};

interface ScanBannerState {
  type: 'valid' | 'duplicate' | 'invalid';
  title: string;
  subtitle: string;
  code?: string;
}

type RosterFilter = 'all' | 'tickets' | 'guestlist';

export default function DoorCrewWorkspace({
  onClose,
  triggerNotification = () => {},
  playLocalBeep = () => {},
  initialTickets = [],
  venueCapacity = 0,
  doorTicketPrice = 25.0,
  currency,
  eventId = '',
  showName = '',
}: DoorCrewWorkspaceProps) {
  const { prefs: localePrefs } = useLocalePreferences();
  const activeCurrency = normalizeCurrencyCode(currency || localePrefs.currency);
  const [cameraStatus, setCameraStatus] = useState<'idle' | 'requesting' | 'active' | 'error'>('idle');
  const [cameraFacing, setCameraFacing] = useState<'environment' | 'user'>('environment');
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [decoderEngine, setDecoderEngine] = useState<'BarcodeDetector' | 'jsQR' | null>(null);
  const [bluetoothMode, setBluetoothMode] = useState<'idle' | 'connecting' | 'ble_connected' | 'hid_listening'>('idle');
  const [bluetoothDeviceName, setBluetoothDeviceName] = useState<string | null>(null);
  const [bluetoothMessage, setBluetoothMessage] = useState<string | null>(null);
  const [scanBuffer, setScanBuffer] = useState('');
  const [manualCode, setManualCode] = useState('');
  const [isValidating, setIsValidating] = useState(false);
  const [scanBanner, setScanBanner] = useState<ScanBannerState | null>(null);
  const [qrPasses, setQrPasses] = useState<EventTicketPass[]>([]);
  const [tickets, setTickets] = useState<Ticket[]>(initialTickets);
  const [guestListRecord, setGuestListRecord] = useState<ShowGuestListRecord | null>(null);
  const [rosterFilter, setRosterFilter] = useState<RosterFilter>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [isSyncingPasses, setIsSyncingPasses] = useState(false);
  const [cloudSynced, setCloudSynced] = useState(false);

  const [doorSales, setDoorSales] = useState<number>(() => {
    if (!eventId) return 0;
    try {
      const raw = localStorage.getItem(`nexus_door_walkup_${eventId}`);
      if (raw) {
        const parsed = JSON.parse(raw);
        return Math.max(0, Number(parsed?.doorSales) || 0);
      }
    } catch {
      // ignore
    }
    return 0;
  });

  const hiddenInputRef = useRef<HTMLInputElement>(null);
  const qrPhotoInputRef = useRef<HTMLInputElement>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const decodeIntervalRef = useRef<number | null>(null);
  const bleDeviceRef = useRef<any>(null);
  const bleBufferRef = useRef<string>('');
  const bleFlushTimerRef = useRef<number | null>(null);
  const hidBurstRef = useRef<{ buffer: string; lastKeyAt: number }>({ buffer: '', lastKeyAt: 0 });
  const lastScannedRef = useRef<{ code: string; at: number }>({ code: '', at: 0 });
  const bannerTimerRef = useRef<number | null>(null);
  const hydratedEventRef = useRef<string>('');
  const validateTicketRef = useRef<(raw: string, fromCamera?: boolean) => Promise<void>>(async () => {});

  const formatTimeShort = (iso?: string | null) => {
    if (!iso) return 'EARLIER';
    try {
      return formatTimeWithPreference(iso, localePrefs.timeFormat, localePrefs.timezone);
    } catch {
      return 'EARLIER';
    }
  };

  const flashBanner = useCallback((next: ScanBannerState) => {
    setScanBanner(next);
    if (bannerTimerRef.current) {
      window.clearTimeout(bannerTimerRef.current);
    }
    bannerTimerRef.current = window.setTimeout(() => {
      setScanBanner(null);
    }, 5500);
  }, []);

  const doorCashPrice = typeof doorTicketPrice === 'number' && doorTicketPrice > 0 ? doorTicketPrice : 25.0;

  // Hydrate QR passes, Supabase multi-device walk-up door tallies, and Guest List
  const refreshShowPasses = useCallback(async () => {
    if (!eventId) {
      setQrPasses([]);
      setGuestListRecord(null);
      return;
    }
    setIsSyncingPasses(true);
    try {
      const passes = await fetchTicketsForShow(eventId);
      setQrPasses(passes);

      // Local guest list + walk-up fallback
      let localGuest: ShowGuestListRecord | null = null;
      let localWalkupUpdated = '';
      let localWalkupCount = 0;
      try {
        const rawG =
          localStorage.getItem(`nexus_show_guestlist_${eventId}`) ||
          localStorage.getItem(`nexus_show_guestlist_${ensureUUID(eventId)}`);
        if (rawG) localGuest = JSON.parse(rawG);
        const rawW = localStorage.getItem(`nexus_door_walkup_${eventId}`);
        if (rawW) {
          const parsedW = JSON.parse(rawW);
          localWalkupCount = Math.max(0, Number(parsedW?.doorSales) || 0);
          localWalkupUpdated = String(parsedW?.updated_at || '');
        }
      } catch {
        // ignore
      }

      const supabase = getSupabase();
      if (supabase) {
        try {
          const { data } = await supabase
            .from('shows')
            .select('door_walkup_data, guest_list_data')
            .eq('id', ensureUUID(eventId))
            .maybeSingle();

          if (data) {
            if (data.door_walkup_data) {
              const cloudW = data.door_walkup_data;
              const cloudTime = String(cloudW.updated_at || '');
              if (!localWalkupUpdated || (cloudTime && cloudTime >= localWalkupUpdated)) {
                const nextCount = Math.max(0, Number(cloudW.doorSales) || 0);
                setDoorSales(nextCount);
                setCloudSynced(true);
              }
            }
            if (data.guest_list_data) {
              const cloudG = data.guest_list_data as ShowGuestListRecord;
              if (!localGuest || (cloudG.updated_at && cloudG.updated_at >= (localGuest.updated_at || ''))) {
                localGuest = cloudG;
              }
            }
          }
        } catch {
          // Schema resilience: columns may not exist yet
        }
      }

      if (hydratedEventRef.current !== eventId) {
        hydratedEventRef.current = eventId;
        if (localWalkupCount > 0) {
          setDoorSales((prev) => Math.max(prev, localWalkupCount));
        }
      }
      setGuestListRecord(localGuest);
    } finally {
      setIsSyncingPasses(false);
    }
  }, [eventId]);

  useEffect(() => {
    void refreshShowPasses();
    const onTicketsUpdated = () => {
      void refreshShowPasses();
    };
    const onGuestListUpdated = (ev: Event) => {
      const detail = (ev as CustomEvent<ShowGuestListRecord>).detail;
      if (detail && detail.event_id === eventId) {
        setGuestListRecord(detail);
      } else {
        void refreshShowPasses();
      }
    };
    window.addEventListener('nexus_tickets_updated', onTicketsUpdated);
    window.addEventListener('nexus_guestlist_updated', onGuestListUpdated);
    return () => {
      window.removeEventListener('nexus_tickets_updated', onTicketsUpdated);
      window.removeEventListener('nexus_guestlist_updated', onGuestListUpdated);
    };
  }, [refreshShowPasses, eventId]);

  useEffect(() => {
    const passTickets: Ticket[] = qrPasses.map((p) => ({
      id: p.id,
      name: p.buyer_name || 'Ticket Holder',
      sku: p.ticket_code,
      variant: p.tier_name || 'General Admission',
      scanned: p.status === 'checked_in',
      checkedInAt: p.checked_in_at || null,
      isQrPass: true,
    }));

    const existingSkus = new Set(passTickets.map((t) => t.sku.toUpperCase()));
    const mergedLegacy = initialTickets.filter((t) => !existingSkus.has(String(t.sku || '').toUpperCase()));
    setTickets([...passTickets, ...mergedLegacy]);
  }, [qrPasses, initialTickets]);

  const guestEntries: GuestListEntry[] = useMemo(
    () => (Array.isArray(guestListRecord?.entries) ? guestListRecord.entries : []),
    [guestListRecord]
  );

  const guestCheckedInSpots = useMemo(
    () =>
      guestEntries
        .filter((g) => g.checkedIn)
        .reduce((sum, g) => sum + 1 + (Number(g.plusOnes) || 0), 0),
    [guestEntries]
  );

  const guestTotalSpots = useMemo(
    () => guestEntries.reduce((sum, g) => sum + 1 + (Number(g.plusOnes) || 0), 0),
    [guestEntries]
  );

  const totalCapacity = typeof venueCapacity === 'number' && venueCapacity >= 0 ? venueCapacity : 0;
  const totalTickets = tickets.length;
  const scannedTickets = tickets.filter((t) => t.scanned).length;
  const insideOccupancy = scannedTickets + doorSales + guestCheckedInSpots;
  const doorCashFloat = doorSales * doorCashPrice;

  // Persist walk-up door tally to localStorage + Supabase for multi-device Settlement sync
  const persistWalkupTally = useCallback(
    async (nextSales: number) => {
      if (!eventId) return;
      const payload = {
        doorSales: nextSales,
        doorCashPrice,
        doorCashFloat: nextSales * doorCashPrice,
        updated_at: new Date().toISOString(),
      };
      try {
        localStorage.setItem(`nexus_door_walkup_${eventId}`, JSON.stringify(payload));
        localStorage.setItem(`nexus_door_walkup_${ensureUUID(eventId)}`, JSON.stringify(payload));
        window.dispatchEvent(
          new CustomEvent('nexus_door_sales_updated', {
            detail: { eventId, doorSales: nextSales, doorCashPrice },
          })
        );
      } catch {
        // ignore
      }

      const supabase = getSupabase();
      if (supabase) {
        try {
          await executeWithSchemaResilience(
            (dbPayload) => supabase.from('shows').update(dbPayload).eq('id', ensureUUID(eventId)),
            { door_walkup_data: payload }
          );
          invalidateSupabaseQueryCache('shows:');
          setCloudSynced(true);
        } catch {
          // Schema resilience
        }
      }
    },
    [eventId, doorCashPrice]
  );

  const handleAdjustDoorSales = (delta: number) => {
    setDoorSales((prev) => {
      const next = Math.max(0, prev + delta);
      void persistWalkupTally(next);
      return next;
    });
    if (delta > 0) {
      triggerNotification(`Logged +1 cash door ticket (${formatCurrency(doorCashPrice, activeCurrency)}).`);
      playLocalBeep(880, 'sine', 0.1);
    } else {
      triggerNotification('Removed 1 cash door ticket from tally.');
      playLocalBeep(440, 'sine', 0.08);
    }
  };

  const handleToggleGuestCheckIn = async (entry: GuestListEntry) => {
    if (!guestListRecord || !eventId) return;
    const nextChecked = !entry.checkedIn;
    const nowIso = new Date().toISOString();
    const updatedRecord: ShowGuestListRecord = {
      ...guestListRecord,
      entries: guestListRecord.entries.map((g) =>
        g.id === entry.id
          ? { ...g, checkedIn: nextChecked, checkedInAt: nextChecked ? nowIso : null }
          : g
      ),
      updated_at: nowIso,
    };
    setGuestListRecord(updatedRecord);

    try {
      localStorage.setItem(`nexus_show_guestlist_${eventId}`, JSON.stringify(updatedRecord));
      localStorage.setItem(`nexus_show_guestlist_${ensureUUID(eventId)}`, JSON.stringify(updatedRecord));
      window.dispatchEvent(new CustomEvent('nexus_guestlist_updated', { detail: updatedRecord }));
    } catch {
      // ignore
    }

    const supabase = getSupabase();
    if (supabase) {
      try {
        await executeWithSchemaResilience(
          (payload) => supabase.from('shows').update(payload).eq('id', ensureUUID(eventId)),
          { guest_list_data: updatedRecord }
        );
        invalidateSupabaseQueryCache('shows:');
        setCloudSynced(true);
      } catch {
        // ignore
      }
    }

    if (nextChecked) {
      playLocalBeep(1180, 'sine', 0.14);
      flashBanner({
        type: 'valid',
        title: `GUEST LIST — ADMIT ${1 + (entry.plusOnes || 0)}`,
        subtitle: `${entry.name}${entry.plusOnes > 0 ? ` (+${entry.plusOnes})` : ''} · ${entry.allotmentLabel}`,
      });
      triggerNotification(`Checked in guest ${entry.name} (${entry.allotmentLabel}).`);
    } else {
      playLocalBeep(440, 'sine', 0.1);
      triggerNotification(`Undid check-in for ${entry.name}.`);
    }
  };

  // Unified QR / Ticket Code validation handler (Camera, Manual input, Bluetooth gun)
  const handleValidateTicketCode = useCallback(
    async (rawInput: string, fromCamera = false) => {
      const trimmed = String(rawInput || '').trim();
      if (!trimmed) return;

      if (fromCamera) {
        const now = Date.now();
        if (
          lastScannedRef.current.code === trimmed.toUpperCase() &&
          now - lastScannedRef.current.at < 2800
        ) {
          return;
        }
        lastScannedRef.current = { code: trimmed.toUpperCase(), at: now };
      }

      setIsValidating(true);
      try {
        const result = await validateAndRedeemTicketCode(trimmed, eventId);

        if (result.outcome === 'valid' && result.pass) {
          playLocalBeep(1200, 'sine', 0.16);
          flashBanner({
            type: 'valid',
            title: 'VALID PASS — ADMIT 1',
            subtitle: `${result.pass.buyer_name} · ${result.pass.tier_name}`,
            code: result.pass.ticket_code,
          });
          triggerNotification(`Valid Pass: ${result.pass.buyer_name} (${result.pass.tier_name})`);
          await refreshShowPasses();
          return;
        }

        if (result.outcome === 'already_scanned' && result.pass) {
          playLocalBeep(180, 'sawtooth', 0.42);
          const scanTime = formatTimeShort(result.checkedInAt || result.pass.checked_in_at);
          flashBanner({
            type: 'duplicate',
            title: `ALREADY SCANNED AT ${scanTime}`,
            subtitle: `${result.pass.buyer_name} · ${result.pass.tier_name} — Do not re-admit`,
            code: result.pass.ticket_code,
          });
          triggerNotification(`Already scanned at ${scanTime} (${result.pass.buyer_name})`);
          return;
        }

        if (result.outcome === 'wrong_show') {
          playLocalBeep(180, 'sawtooth', 0.42);
          flashBanner({
            type: 'invalid',
            title: 'INVALID TICKET FOR THIS EVENT',
            subtitle: result.pass?.show_name
              ? `This pass belongs to "${result.pass.show_name}", not the active show.`
              : 'Ticket code does not match the active show.',
            code: result.code,
          });
          triggerNotification('Invalid ticket for this event.');
          return;
        }

        const legacyMatch = tickets.find(
          (t) => !t.isQrPass && t.sku.toLowerCase() === trimmed.toLowerCase()
        );
        if (legacyMatch) {
          if (!legacyMatch.scanned) {
            setTickets((prev) =>
              prev.map((t) =>
                t.id === legacyMatch.id ? { ...t, scanned: true, checkedInAt: new Date().toISOString() } : t
              )
            );
            playLocalBeep(1200, 'sine', 0.16);
            flashBanner({
              type: 'valid',
              title: 'VALID PASS — ADMIT 1',
              subtitle: `${legacyMatch.name} · ${legacyMatch.variant}`,
              code: legacyMatch.sku,
            });
            triggerNotification(`Admitted ${legacyMatch.name}`);
          } else {
            const scanTime = formatTimeShort(legacyMatch.checkedInAt);
            playLocalBeep(180, 'sawtooth', 0.42);
            flashBanner({
              type: 'duplicate',
              title: `ALREADY SCANNED AT ${scanTime}`,
              subtitle: `${legacyMatch.name} · ${legacyMatch.variant}`,
              code: legacyMatch.sku,
            });
            triggerNotification(`Already scanned at ${scanTime}`);
          }
          return;
        }

        playLocalBeep(180, 'sawtooth', 0.42);
        flashBanner({
          type: 'invalid',
          title: 'INVALID TICKET FOR THIS EVENT',
          subtitle: `Code "${result.code || trimmed}" was not found for this event.`,
          code: result.code || trimmed,
        });
        triggerNotification('Invalid ticket code.');
      } finally {
        setIsValidating(false);
      }
    },
    [eventId, tickets, playLocalBeep, flashBanner, triggerNotification, refreshShowPasses]
  );

  useEffect(() => {
    validateTicketRef.current = handleValidateTicketCode;
  }, [handleValidateTicketCode]);

  const stopCameraStream = useCallback(() => {
    if (decodeIntervalRef.current) {
      window.clearInterval(decodeIntervalRef.current);
      decodeIntervalRef.current = null;
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((track) => {
        try {
          track.stop();
        } catch {
          // ignore
        }
      });
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
    setDecoderEngine(null);
  }, []);

  const startDecodeLoop = useCallback(async () => {
    if (decodeIntervalRef.current) {
      window.clearInterval(decodeIntervalRef.current);
      decodeIntervalRef.current = null;
    }

    let barcodeDetector: any = null;
    const BarcodeDetectorCtor = (window as any).BarcodeDetector;
    if (typeof BarcodeDetectorCtor === 'function') {
      try {
        const supported =
          typeof BarcodeDetectorCtor.getSupportedFormats === 'function'
            ? await BarcodeDetectorCtor.getSupportedFormats()
            : ['qr_code'];
        if (Array.isArray(supported) && supported.includes('qr_code')) {
          barcodeDetector = new BarcodeDetectorCtor({ formats: ['qr_code'] });
          setDecoderEngine('BarcodeDetector');
        }
      } catch {
        barcodeDetector = null;
      }
    }
    if (!barcodeDetector) {
      setDecoderEngine('jsQR');
    }

    let decodingFrame = false;
    decodeIntervalRef.current = window.setInterval(async () => {
      if (decodingFrame || !streamRef.current) return;
      const v = videoRef.current;
      if (!v || v.readyState < 2 || v.videoWidth === 0 || v.videoHeight === 0) return;

      decodingFrame = true;
      try {
        if (barcodeDetector) {
          const codes = await barcodeDetector.detect(v);
          if (Array.isArray(codes) && codes.length > 0 && codes[0]?.rawValue) {
            await validateTicketRef.current(codes[0].rawValue, true);
          }
        } else {
          const canvas = canvasRef.current;
          if (canvas) {
            const targetW = Math.min(640, v.videoWidth);
            const scale = targetW / v.videoWidth;
            const targetH = Math.max(1, Math.round(v.videoHeight * scale));
            if (canvas.width !== targetW || canvas.height !== targetH) {
              canvas.width = targetW;
              canvas.height = targetH;
            }
            const ctx = canvas.getContext('2d', { willReadFrequently: true });
            if (ctx) {
              ctx.drawImage(v, 0, 0, targetW, targetH);
              const imageData = ctx.getImageData(0, 0, targetW, targetH);
              const decoded = jsQR(imageData.data, targetW, targetH, {
                inversionAttempts: 'attemptBoth',
              });
              if (decoded?.data) {
                await validateTicketRef.current(decoded.data, true);
              }
            }
          }
        }
      } catch {
        // ignore transient frame decode errors
      } finally {
        decodingFrame = false;
      }
    }, 200);
  }, []);

  // Attach active MediaStream whenever the video element mounts or cameraStatus enters 'active'
  useEffect(() => {
    if (cameraStatus === 'active' && streamRef.current && videoRef.current) {
      const videoEl = videoRef.current;
      if (videoEl.srcObject !== streamRef.current) {
        videoEl.srcObject = streamRef.current;
      }
      videoEl.play().catch(() => {});
      void startDecodeLoop();
    }
  }, [cameraStatus, startDecodeLoop]);

  // Trigger getUserMedia DIRECTLY inside the button click handler to preserve user gesture & prompt permission
  const startCameraFromGesture = async (preferredFacing: 'environment' | 'user' = cameraFacing) => {
    stopCameraStream();
    setCameraError(null);

    if (!window.isSecureContext) {
      setCameraError('Camera access requires HTTPS. Use Scan QR from Photo or manual entry below.');
      setCameraStatus('error');
      return;
    }

    if (!navigator.mediaDevices || typeof navigator.mediaDevices.getUserMedia !== 'function') {
      setCameraError('Camera API unavailable in this browser. Use Scan QR from Photo or manual entry below.');
      setCameraStatus('error');
      return;
    }

    setCameraStatus('requesting');
    playLocalBeep(660, 'square', 0.08);

    try {
      let stream: MediaStream;
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: { ideal: preferredFacing } },
          audio: false,
        });
      } catch (constraintErr: any) {
        if (
          constraintErr?.name === 'OverconstrainedError' ||
          constraintErr?.name === 'NotFoundError' ||
          constraintErr?.name === 'AbortError'
        ) {
          stream = await navigator.mediaDevices.getUserMedia({ video: true, audio: false });
        } else {
          throw constraintErr;
        }
      }

      streamRef.current = stream;
      setCameraFacing(preferredFacing);
      setCameraStatus('active');

      // Attach immediately if video element is already mounted
      window.requestAnimationFrame(() => {
        const videoEl = videoRef.current;
        if (videoEl && streamRef.current) {
          videoEl.srcObject = streamRef.current;
          videoEl.play().catch(() => {});
        }
      });
    } catch (err: any) {
      const errName = String(err?.name || '');
      const errMsg = String(err?.message || '');
      let msg = 'Could not access device camera. Check browser permissions or use Scan QR from Photo below.';
      if (errName === 'NotAllowedError' || errName === 'PermissionDeniedError') {
        msg =
          'Camera permission was denied or blocked by browser settings. Tap the lock/camera icon in your address bar to allow camera access, then tap Retry — or use Scan QR from Photo.';
      } else if (errName === 'NotFoundError' || errName === 'DevicesNotFoundError') {
        msg = 'No camera hardware detected on this device. Use Scan QR from Photo, Bluetooth Gun, or manual entry.';
      } else if (errName === 'NotReadableError' || errName === 'TrackStartError') {
        msg = 'Camera is currently in use by another app or tab. Close the other camera app and tap Retry.';
      } else if (errMsg) {
        msg = `Camera error: ${errMsg}`;
      }
      setCameraError(msg);
      setCameraStatus('error');
    }
  };

  const handleToggleCamera = () => {
    if (cameraStatus === 'active' || cameraStatus === 'requesting') {
      stopCameraStream();
      setCameraStatus('idle');
      setCameraError(null);
      playLocalBeep(330, 'square', 0.08);
      return;
    }
    void startCameraFromGesture(cameraFacing);
  };

  const handleFlipCamera = () => {
    const nextFacing = cameraFacing === 'environment' ? 'user' : 'environment';
    void startCameraFromGesture(nextFacing);
  };

  // Native photo/camera capture QR fallback (works on mobile WebViews & restricted iframes)
  const handleQrPhotoFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        const canvas = canvasRef.current || document.createElement('canvas');
        const maxDim = 1024;
        const scale = Math.min(1, maxDim / Math.max(img.width, img.height));
        canvas.width = Math.max(1, Math.round(img.width * scale));
        canvas.height = Math.max(1, Math.round(img.height * scale));
        const ctx = canvas.getContext('2d', { willReadFrequently: true });
        if (!ctx) return;
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        const imageData = ctx.getImageData(0, 0, canvas.width, canvas.height);
        const decoded = jsQR(imageData.data, canvas.width, canvas.height, {
          inversionAttempts: 'attemptBoth',
        });
        if (decoded?.data) {
          void validateTicketRef.current(decoded.data, false);
        } else {
          playLocalBeep(220, 'sawtooth', 0.25);
          flashBanner({
            type: 'invalid',
            title: 'NO QR CODE DETECTED IN PHOTO',
            subtitle: 'Hold the ticket closer with clear lighting and try again.',
          });
        }
      };
      img.src = String(reader.result || '');
    };
    reader.readAsDataURL(file);
  };

  const disconnectBluetooth = useCallback(() => {
    if (bleFlushTimerRef.current) {
      window.clearTimeout(bleFlushTimerRef.current);
      bleFlushTimerRef.current = null;
    }
    if (bleDeviceRef.current?.gatt?.connected) {
      try {
        bleDeviceRef.current.gatt.disconnect();
      } catch {
        // ignore
      }
    }
    bleDeviceRef.current = null;
    bleBufferRef.current = '';
    setBluetoothDeviceName(null);
    setBluetoothMode('idle');
    setBluetoothMessage(null);
  }, []);

  // Real Web Bluetooth GATT pairing + persistent OS-level Bluetooth HID keyboard-wedge fallback
  const handleBluetoothGunClick = async () => {
    if (bluetoothMode === 'ble_connected' || bluetoothMode === 'hid_listening') {
      disconnectBluetooth();
      playLocalBeep(330, 'sine', 0.08);
      triggerNotification('Bluetooth scanner disconnected.');
      return;
    }

    setBluetoothMessage(null);
    playLocalBeep(880, 'sine', 0.09);

    const navBluetooth = (navigator as any).bluetooth;
    if (navBluetooth && typeof navBluetooth.requestDevice === 'function') {
      setBluetoothMode('connecting');
      try {
        const device = await navBluetooth.requestDevice({
          acceptAllDevices: true,
          optionalServices: [
            '0000ffe0-0000-1000-8000-00805f9b34fb', // HM-10 / serial BLE barcode guns
            '49535343-fe7d-4ae5-8fa9-9fafd205e455', // Microchip / ISSC transparent UART
            '6e400001-b5a3-f393-e0a9-e50e24dcca9e', // Nordic UART Service (NUS)
            '00001812-0000-1000-8000-00805f9b34fb', // Bluetooth HID
            '0000180a-0000-1000-8000-00805f9b34fb', // Device Information
            '0000180f-0000-1000-8000-00805f9b34fb', // Battery Service
          ],
        });

        bleDeviceRef.current = device;
        const devLabel = device?.name || 'Bluetooth Barcode Gun';

        device.addEventListener('gattserverdisconnected', () => {
          setBluetoothMode('idle');
          setBluetoothDeviceName(null);
          setBluetoothMessage(`${devLabel} disconnected.`);
        });

        let subscribedChars = 0;
        if (device.gatt) {
          try {
            const server = await device.gatt.connect();
            const services = await server.getPrimaryServices();
            const decoder = new TextDecoder('utf-8');
            for (const svc of services) {
              try {
                const chars = await svc.getCharacteristics();
                for (const ch of chars) {
                  if (ch.properties?.notify || ch.properties?.indicate) {
                    await ch.startNotifications();
                    ch.addEventListener('characteristicvaluechanged', (ev: any) => {
                      const val = ev?.target?.value;
                      if (!val) return;
                      const chunk = decoder.decode(val.buffer);
                      bleBufferRef.current += chunk;
                      if (bleFlushTimerRef.current) window.clearTimeout(bleFlushTimerRef.current);
                      if (/[\r\n]/.test(bleBufferRef.current)) {
                        const code = bleBufferRef.current.replace(/[\r\n]+/g, '').trim();
                        bleBufferRef.current = '';
                        if (code) void validateTicketRef.current(code, false);
                      } else {
                        bleFlushTimerRef.current = window.setTimeout(() => {
                          const code = bleBufferRef.current.trim();
                          bleBufferRef.current = '';
                          if (code.length >= 4) void validateTicketRef.current(code, false);
                        }, 160);
                      }
                    });
                    subscribedChars++;
                  }
                }
              } catch {
                // Skip restricted/non-readable service
              }
            }
          } catch {
            // Paired at OS level as HID keyboard gun even if GATT stream is restricted
          }
        }

        setBluetoothDeviceName(devLabel);
        setBluetoothMode('ble_connected');
        setBluetoothMessage(
          subscribedChars > 0
            ? `Connected to ${devLabel} via Web Bluetooth GATT (${subscribedChars} scan channel${subscribedChars === 1 ? '' : 's'}). Pull trigger to scan.`
            : `Paired with ${devLabel}. Listening via Bluetooth HID keyboard-wedge — pull scanner trigger anytime.`
        );
        hiddenInputRef.current?.focus();
        triggerNotification(`Bluetooth scanner connected: ${devLabel}`);
        return;
      } catch (err: any) {
        if (err?.name === 'NotFoundError') {
          // User canceled the Web Bluetooth device picker — offer HID keyboard-wedge listening
          setBluetoothMode('hid_listening');
          setBluetoothMessage(
            'Web Bluetooth pairing canceled. HID Keyboard-Wedge mode is still active for OS-paired Bluetooth guns — scan a barcode now.'
          );
          hiddenInputRef.current?.focus();
          return;
        }
        // Web Bluetooth blocked by permissions policy or OS — fall back cleanly to persistent HID keyboard-wedge listener
        setBluetoothMode('hid_listening');
        setBluetoothMessage(
          `Web Bluetooth picker unavailable (${err?.message || err?.name || 'browser policy'}). HID Keyboard-Wedge scanner listener is active — pair your gun in device Bluetooth settings and pull trigger.`
        );
        hiddenInputRef.current?.focus();
        return;
      }
    }

    // Browsers without navigator.bluetooth (iOS Safari / Firefox): activate persistent HID keyboard-wedge mode
    setBluetoothMode('hid_listening');
    setBluetoothMessage(
      'This browser does not expose Web Bluetooth GATT. HID Keyboard-Wedge mode is active — pair your Bluetooth gun in system Bluetooth settings and pull the trigger to check in passes.'
    );
    hiddenInputRef.current?.focus();
    triggerNotification('Bluetooth HID keyboard-wedge scanner listening.');
  };

  useEffect(() => {
    return () => {
      if (bannerTimerRef.current) window.clearTimeout(bannerTimerRef.current);
      stopCameraStream();
      disconnectBluetooth();
    };
  }, [stopCameraStream, disconnectBluetooth]);

  const qLower = searchQuery.trim().toLowerCase();
  const filteredTickets = tickets.filter(
    (t) =>
      !qLower ||
      t.name.toLowerCase().includes(qLower) ||
      t.sku.toLowerCase().includes(qLower) ||
      t.variant.toLowerCase().includes(qLower)
  );
  const filteredGuests = guestEntries.filter(
    (g) =>
      !qLower ||
      g.name.toLowerCase().includes(qLower) ||
      g.allotmentLabel.toLowerCase().includes(qLower) ||
      (g.notes || '').toLowerCase().includes(qLower)
  );

  const toggleScan = async (ticket: Ticket) => {
    const newlyScanned = !ticket.scanned;
    setTickets((prev) =>
      prev.map((t) =>
        t.id === ticket.id
          ? { ...t, scanned: newlyScanned, checkedInAt: newlyScanned ? new Date().toISOString() : null }
          : t
      )
    );

    if (ticket.isQrPass) {
      await toggleTicketCheckInStatus(ticket.sku, newlyScanned);
    }

    if (newlyScanned) {
      triggerNotification(`Checked in ${ticket.name} (${ticket.variant}).`);
      playLocalBeep(1200, 'sine', 0.15);
      flashBanner({
        type: 'valid',
        title: 'VALID PASS — ADMIT 1',
        subtitle: `${ticket.name} · ${ticket.variant}`,
        code: ticket.sku,
      });
    } else {
      triggerNotification(`Cancelled check-in for ${ticket.name}.`);
      playLocalBeep(440, 'sine', 0.15);
    }
  };

  // Global HID Bluetooth Barcode Gun wedge capture (captures fast hardware gun bursts ending in Enter)
  useEffect(() => {
    const handleGlobalKeyDown = (e: KeyboardEvent) => {
      const tag = document.activeElement?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA') return;

      const now = Date.now();
      if (e.key === 'Enter') {
        const candidate = hidBurstRef.current.buffer.trim();
        hidBurstRef.current = { buffer: '', lastKeyAt: 0 };
        if (candidate.length >= 4) {
          e.preventDefault();
          void validateTicketRef.current(candidate, false);
        }
        return;
      }

      if (e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey) {
        if (now - hidBurstRef.current.lastKeyAt > 250) {
          hidBurstRef.current.buffer = '';
        }
        hidBurstRef.current.buffer += e.key;
        hidBurstRef.current.lastKeyAt = now;
      }
    };
    window.addEventListener('keydown', handleGlobalKeyDown);
    return () => window.removeEventListener('keydown', handleGlobalKeyDown);
  }, []);

  const handleHiddenInputKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter') {
      const payload = scanBuffer.trim();
      if (payload) {
        void handleValidateTicketCode(payload, false);
        setScanBuffer('');
        if (hiddenInputRef.current) hiddenInputRef.current.value = '';
      }
    }
  };

  const handleManualSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!manualCode.trim()) return;
    void handleValidateTicketCode(manualCode.trim(), false);
    setManualCode('');
  };

  return (
    <div className="w-full h-full bg-[#090a0f] text-zinc-100 border border-zinc-800/90 rounded-2xl overflow-hidden font-mono flex flex-col">
      <input
        ref={hiddenInputRef}
        id="sandbox-hardware-scan-buffer"
        type="text"
        value={scanBuffer}
        onChange={(e) => setScanBuffer(e.target.value)}
        onKeyDown={handleHiddenInputKeyDown}
        className="opacity-0 absolute top-0 left-0 pointer-events-none w-0 h-0"
        tabIndex={-1}
      />
      <input
        ref={qrPhotoInputRef}
        type="file"
        accept="image/*"
        capture="environment"
        onChange={handleQrPhotoFile}
        className="hidden"
      />
      <canvas ref={canvasRef} className="hidden" />

      {/* Header */}
      <div className="flex justify-between items-center px-4 py-3 bg-[#0d1017] border-b border-zinc-800/80 shrink-0 gap-2">
        <div className="min-w-0">
          <span className="font-black tracking-wider text-xs sm:text-sm uppercase text-amber-400 block truncate">
            Door Crew Check-In Mode
          </span>
          <span className="text-[10.5px] text-zinc-400 block truncate">
            {showName || 'Active Show'} ·{' '}
            {cameraStatus === 'active'
              ? `Camera (${decoderEngine || 'Active'})`
              : cameraStatus === 'requesting'
                ? 'Requesting Camera...'
                : bluetoothMode === 'ble_connected'
                  ? `BLE: ${bluetoothDeviceName || 'Gun'}`
                  : bluetoothMode === 'hid_listening'
                    ? 'HID Gun Ready'
                    : 'Scanner Standby'}
          </span>
        </div>
        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={() => {
              playLocalBeep(880, 'sine', 0.08);
              void refreshShowPasses();
            }}
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/40 text-emerald-300 text-[10px] font-black uppercase cursor-pointer whitespace-nowrap"
          >
            <RefreshCw className={`w-3 h-3 ${isSyncingPasses ? 'animate-spin' : ''}`} />
            Sync
          </button>
          <button
            type="button"
            onClick={() => {
              stopCameraStream();
              onClose();
            }}
            aria-label="Close door mode"
            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-zinc-900 hover:bg-zinc-800 border border-zinc-700 text-zinc-300 text-[10px] font-bold uppercase cursor-pointer whitespace-nowrap"
          >
            <X className="w-3.5 h-3.5" />
            Exit
          </button>
        </div>
      </div>

      {/* Marquee Ticker */}
      <div className="flex items-center px-4 py-1.5 border-b border-zinc-800/70 bg-black/60 shrink-0">
        <MarqueeText
          text="✦ DOOR TERMINAL ACTIVE ✦ QR PASS SCANNING READY ✦ GUEST LIST & WALK-UP SALES CLOUD SYNCED ✦"
          className="text-amber-400/90 font-bold tracking-[0.18em] text-[9.5px] uppercase"
        />
      </div>

      <div className="p-4 sm:p-5 space-y-4">
        {/* Scan Validation Flash Banner */}
        {scanBanner && (
          <div
            role="status"
            className={`w-full rounded-xl p-4 border-2 shadow-xl flex items-center justify-between gap-3 transition-all ${
              scanBanner.type === 'valid'
                ? 'bg-emerald-600/20 border-emerald-400 text-emerald-200'
                : 'bg-rose-600/20 border-rose-500 text-rose-200'
            }`}
          >
            <div className="flex items-center gap-3 min-w-0">
              {scanBanner.type === 'valid' ? (
                <CheckCircle2 className="w-7 h-7 text-emerald-400 shrink-0" />
              ) : scanBanner.type === 'duplicate' ? (
                <AlertTriangle className="w-7 h-7 text-rose-400 shrink-0" />
              ) : (
                <XCircle className="w-7 h-7 text-rose-400 shrink-0" />
              )}
              <div className="min-w-0 text-left">
                <div
                  className={`text-sm font-black uppercase tracking-wider leading-tight ${
                    scanBanner.type === 'valid' ? 'text-emerald-300' : 'text-rose-300'
                  }`}
                >
                  {scanBanner.title}
                </div>
                <div className="text-[11px] text-white/90 font-sans mt-0.5 truncate">
                  {scanBanner.subtitle}
                </div>
                {scanBanner.code && (
                  <div className="text-[9.5px] text-zinc-300 mt-0.5 uppercase tracking-wider">
                    Code: {scanBanner.code}
                  </div>
                )}
              </div>
            </div>
            <button
              type="button"
              onClick={() => setScanBanner(null)}
              className="text-[10px] font-bold px-2.5 py-1 rounded-lg bg-black/40 border border-white/15 text-zinc-200 hover:text-white shrink-0 cursor-pointer"
            >
              Dismiss
            </button>
          </div>
        )}

        {/* Live Occupancy & Cash Box Metrics */}
        <div className="grid grid-cols-3 gap-2">
          <div className="bg-[#0d1017] border border-amber-500/35 rounded-xl p-3">
            <div className="text-[9px] text-zinc-400 uppercase font-bold">Inside Count</div>
            <div className="text-base sm:text-lg font-black text-amber-300 tabular-nums mt-0.5">
              {insideOccupancy}
              {totalCapacity > 0 ? <span className="text-zinc-500 text-xs">/{totalCapacity}</span> : null}
            </div>
          </div>
          <div className="bg-[#0d1017] border border-zinc-800/90 rounded-xl p-3">
            <div className="text-[9px] text-zinc-400 uppercase font-bold">Tickets · Guest</div>
            <div className="text-xs sm:text-sm font-black text-white tabular-nums mt-1">
              {scannedTickets}/{totalTickets} · {guestCheckedInSpots}/{guestTotalSpots}
            </div>
          </div>
          <div className="bg-[#0d1017] border border-emerald-500/35 rounded-xl p-3">
            <div className="text-[9px] text-zinc-400 uppercase font-bold flex items-center justify-between">
              <span>Door Cash</span>
              {cloudSynced && <Cloud className="w-3 h-3 text-emerald-400" />}
            </div>
            <div className="text-sm sm:text-base font-black text-emerald-400 tabular-nums mt-0.5 truncate">
              {doorSales} · {formatCurrency(doorCashFloat, activeCurrency)}
            </div>
          </div>
        </div>

        {/* Camera & Bluetooth Scanner Row */}
        <div className="space-y-2.5">
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={handleToggleCamera}
              className={`w-full border text-[11px] py-2.5 px-3 rounded-xl font-black uppercase tracking-wider transition-all cursor-pointer flex items-center justify-center gap-2 whitespace-nowrap ${
                cameraStatus === 'active' || cameraStatus === 'requesting'
                  ? 'bg-rose-950/50 border-rose-500/60 text-rose-300 hover:bg-rose-950/80'
                  : 'bg-amber-400 border-amber-300 text-black hover:bg-amber-300'
              }`}
            >
              {cameraStatus === 'active' || cameraStatus === 'requesting' ? (
                <>
                  <CameraOff className="w-4 h-4 shrink-0" />
                  <span>{cameraStatus === 'requesting' ? 'Cancel Camera' : 'Stop Camera'}</span>
                </>
              ) : (
                <>
                  <Camera className="w-4 h-4 shrink-0" />
                  <span>Scan QR Pass</span>
                </>
              )}
            </button>
            <button
              type="button"
              onClick={() => void handleBluetoothGunClick()}
              className={`w-full border text-[11px] py-2.5 px-3 rounded-xl font-bold uppercase tracking-wider transition-all cursor-pointer flex items-center justify-center gap-2 whitespace-nowrap ${
                bluetoothMode === 'ble_connected'
                  ? 'bg-emerald-500/15 border-emerald-500/50 text-emerald-300 hover:bg-emerald-500/25'
                  : bluetoothMode === 'hid_listening'
                    ? 'bg-amber-500/15 border-amber-500/45 text-amber-300 hover:bg-amber-500/25'
                    : 'bg-[#0d1017] border-zinc-800 hover:border-amber-500/40 text-zinc-200'
              }`}
            >
              {bluetoothMode === 'ble_connected' ? (
                <>
                  <BluetoothConnected className="w-4 h-4 shrink-0 text-emerald-400" />
                  <span className="truncate">{bluetoothDeviceName || 'BLE Gun Active'}</span>
                </>
              ) : bluetoothMode === 'connecting' ? (
                <>
                  <Bluetooth className="w-4 h-4 shrink-0 text-amber-400 animate-pulse" />
                  <span>Pairing...</span>
                </>
              ) : bluetoothMode === 'hid_listening' ? (
                <>
                  <Radio className="w-4 h-4 shrink-0 text-amber-400" />
                  <span>HID Gun Ready</span>
                </>
              ) : (
                <>
                  <Bluetooth className="w-4 h-4 shrink-0 text-zinc-400" />
                  <span>Bluetooth Gun</span>
                </>
              )}
            </button>
          </div>

          {bluetoothMessage && (
            <div className="p-3 rounded-xl bg-[#0d1017] border border-amber-500/35 text-zinc-300 text-[11px] font-sans flex items-start justify-between gap-2.5">
              <span>{bluetoothMessage}</span>
              <button
                type="button"
                onClick={disconnectBluetooth}
                className="text-[10px] font-mono font-bold uppercase px-2 py-1 rounded-lg bg-zinc-900 border border-zinc-700 text-zinc-300 hover:text-white shrink-0 cursor-pointer"
              >
                Stop
              </button>
            </div>
          )}

          {cameraStatus === 'requesting' && (
            <div className="w-full max-w-md mx-auto p-6 rounded-xl bg-[#0d1017] border border-amber-500/40 text-center space-y-2">
              <Camera className="w-7 h-7 text-amber-400 mx-auto animate-pulse" />
              <div className="text-xs font-bold text-amber-300 uppercase tracking-wider">
                Waiting for Camera Permission...
              </div>
              <p className="text-[11px] text-zinc-400 font-sans">
                Approve camera access in your browser prompt to start live QR scanning.
              </p>
            </div>
          )}

          {cameraError && (
            <div className="p-3.5 rounded-xl bg-rose-950/30 border border-rose-500/40 text-rose-200 text-[11px] font-sans space-y-2.5">
              <div>{cameraError}</div>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => void startCameraFromGesture(cameraFacing)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-amber-400 text-black font-mono text-[10px] font-black uppercase cursor-pointer"
                >
                  <Camera className="w-3.5 h-3.5" />
                  Retry Camera
                </button>
                <button
                  type="button"
                  onClick={() => qrPhotoInputRef.current?.click()}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-zinc-900 border border-zinc-700 text-zinc-200 hover:border-amber-400 font-mono text-[10px] font-bold uppercase cursor-pointer"
                >
                  <Upload className="w-3.5 h-3.5 text-amber-400" />
                  Scan QR from Photo
                </button>
              </div>
            </div>
          )}

          {cameraStatus === 'active' && (
            <div className="w-full max-w-md mx-auto aspect-video border border-amber-500/50 bg-black rounded-xl relative overflow-hidden flex items-center justify-center shadow-2xl">
              <video ref={videoRef} playsInline muted autoPlay className="w-full h-full object-cover" />
              <button
                type="button"
                onClick={handleFlipCamera}
                title="Switch front/back camera"
                className="absolute top-2 right-2 z-20 inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-black/75 border border-zinc-700 hover:border-amber-400 text-[10px] font-bold text-zinc-200 uppercase cursor-pointer"
              >
                <SwitchCamera className="w-3.5 h-3.5 text-amber-400" />
                Flip
              </button>
              <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
                <div className="w-44 h-44 border-2 border-amber-400/80 rounded-xl relative shadow-[0_0_0_9999px_rgba(0,0,0,0.42)]">
                  <span className="absolute -top-1 -left-1 w-5 h-5 border-t-4 border-l-4 border-amber-400 rounded-tl" />
                  <span className="absolute -top-1 -right-1 w-5 h-5 border-t-4 border-r-4 border-amber-400 rounded-tr" />
                  <span className="absolute -bottom-1 -left-1 w-5 h-5 border-b-4 border-l-4 border-amber-400 rounded-bl" />
                  <span className="absolute -bottom-1 -right-1 w-5 h-5 border-b-4 border-r-4 border-amber-400 rounded-br" />
                </div>
              </div>
              <div className="pointer-events-none absolute bottom-2 inset-x-2 flex items-center justify-between px-2.5 py-1 rounded bg-black/75 border border-zinc-800 text-[9px] text-amber-300 uppercase tracking-widest">
                <span>Align QR Pass Inside Frame</span>
                <span className="text-emerald-400">{decoderEngine || 'Active'}</span>
              </div>
            </div>
          )}

          {/* Manual Code Validation */}
          <form onSubmit={handleManualSubmit} className="flex gap-2">
            <div className="relative flex-1">
              <QrCode className="w-4 h-4 text-zinc-500 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={manualCode}
                onChange={(e) => setManualCode(e.target.value)}
                placeholder="Enter pass code (NXS-TIX-...)"
                className="w-full bg-black border border-zinc-800 pl-9 pr-3 py-2.5 text-xs text-amber-300 placeholder-zinc-600 rounded-xl focus:outline-none focus:border-amber-400 uppercase"
              />
            </div>
            <button
              type="submit"
              disabled={isValidating || !manualCode.trim()}
              className="px-4 py-2.5 rounded-xl bg-zinc-900 hover:bg-zinc-800 border border-amber-500/40 text-amber-300 text-xs font-black uppercase tracking-wider disabled:opacity-40 cursor-pointer shrink-0 transition-colors"
            >
              {isValidating ? 'Checking...' : 'Verify'}
            </button>
          </form>
        </div>

        {/* Walk-Up Cash Sale Bar with Undo */}
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => handleAdjustDoorSales(1)}
            className="flex-1 inline-flex items-center justify-center gap-2 bg-emerald-500 hover:bg-emerald-400 text-black font-black text-xs py-2.5 px-3 rounded-xl uppercase cursor-pointer transition-colors"
          >
            <Plus className="w-4 h-4" />
            Walk-Up Cash Sale ({formatCurrency(doorCashPrice, activeCurrency)})
          </button>
          <button
            type="button"
            disabled={doorSales === 0}
            onClick={() => handleAdjustDoorSales(-1)}
            aria-label="Undo one walk-up door sale"
            className="inline-flex items-center justify-center gap-1 px-3 py-2.5 rounded-xl bg-zinc-900 hover:bg-zinc-800 border border-zinc-700 text-zinc-300 text-xs font-bold uppercase disabled:opacity-35 cursor-pointer shrink-0"
          >
            <Minus className="w-3.5 h-3.5" />1
          </button>
        </div>

        {/* Roster Filter Tabs & Search */}
        <div className="space-y-2.5">
          <div className="grid grid-cols-3 gap-1 p-1 bg-black border border-zinc-800 rounded-xl">
            <button
              type="button"
              onClick={() => setRosterFilter('all')}
              className={`py-2 rounded-lg text-[10px] font-black uppercase cursor-pointer whitespace-nowrap transition-all ${
                rosterFilter === 'all' ? 'bg-amber-400 text-black' : 'text-zinc-400 hover:text-white'
              }`}
            >
              All ({tickets.length + guestEntries.length})
            </button>
            <button
              type="button"
              onClick={() => setRosterFilter('tickets')}
              className={`py-2 rounded-lg text-[10px] font-black uppercase cursor-pointer whitespace-nowrap transition-all ${
                rosterFilter === 'tickets' ? 'bg-amber-400 text-black' : 'text-zinc-400 hover:text-white'
              }`}
            >
              Tickets ({tickets.length})
            </button>
            <button
              type="button"
              onClick={() => setRosterFilter('guestlist')}
              className={`py-2 rounded-lg text-[10px] font-black uppercase cursor-pointer whitespace-nowrap transition-all ${
                rosterFilter === 'guestlist' ? 'bg-emerald-400 text-black' : 'text-zinc-400 hover:text-white'
              }`}
            >
              Guest List ({guestEntries.length})
            </button>
          </div>

          <div className="relative">
            <Search className="w-3.5 h-3.5 text-zinc-500 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Filter ticket holders or guest list by name, code, or band..."
              className="w-full bg-black border border-zinc-800 pl-9 pr-3 py-2.5 text-xs text-white placeholder-zinc-500 rounded-xl focus:outline-none focus:border-amber-400/70 transition-colors"
            />
          </div>
        </div>

        {/* Guest List Entries Section */}
        {(rosterFilter === 'all' || rosterFilter === 'guestlist') && filteredGuests.length > 0 && (
          <div className="space-y-1.5">
            <div className="text-[10px] font-bold uppercase tracking-wider text-emerald-400 flex items-center gap-1.5 px-1">
              <Users className="w-3.5 h-3.5" /> Guest List &amp; Comps ({guestCheckedInSpots}/{guestTotalSpots} In)
            </div>
            <div className="divide-y divide-zinc-800/70 border border-zinc-800/90 rounded-xl overflow-hidden bg-black/50">
              {filteredGuests.map((guest) => (
                <div
                  key={guest.id}
                  className={`flex justify-between items-center py-2.5 px-3.5 ${
                    guest.checkedIn ? 'bg-emerald-950/15 opacity-75' : ''
                  }`}
                >
                  <div className="min-w-0 pr-2">
                    <div className="text-xs font-bold text-white flex items-center gap-1.5 truncate">
                      <span className={guest.checkedIn ? 'line-through text-zinc-400' : ''}>
                        {guest.name}
                      </span>
                      {guest.plusOnes > 0 && (
                        <span className="text-[10px] text-amber-300 font-black">+{guest.plusOnes}</span>
                      )}
                    </div>
                    <div className="text-[10px] text-zinc-500 truncate">
                      {guest.allotmentLabel}
                      {guest.notes ? ` · ${guest.notes}` : ''}
                      {guest.checkedIn && guest.checkedInAt ? ` · In @ ${formatTimeShort(guest.checkedInAt)}` : ''}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => void handleToggleGuestCheckIn(guest)}
                    className={`px-3 py-1.5 rounded-lg text-[10px] font-black uppercase cursor-pointer shrink-0 border whitespace-nowrap ${
                      guest.checkedIn
                        ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/40'
                        : 'bg-zinc-900 text-amber-300 border-zinc-700 hover:border-amber-400'
                    }`}
                  >
                    {guest.checkedIn ? 'Inside' : 'Admit Comp'}
                  </button>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Ticket Holders Section */}
        {(rosterFilter === 'all' || rosterFilter === 'tickets') && (
          <div className="divide-y divide-zinc-800/70 border border-zinc-800/90 rounded-xl overflow-hidden bg-black/50">
            {filteredTickets.map((ticket, idx) => (
              <div
                key={`${ticket.id}-${idx}`}
                className={`flex justify-between items-center py-2.5 px-3.5 hover:bg-zinc-900/40 transition-colors ${
                  ticket.scanned ? 'opacity-70 bg-emerald-950/10' : ''
                }`}
              >
                <div className="flex flex-col min-w-0 pr-2">
                  <span
                    className={`text-zinc-100 font-bold text-xs sm:text-sm tracking-tight truncate ${
                      ticket.scanned ? 'line-through text-zinc-400' : ''
                    }`}
                  >
                    {ticket.name}
                  </span>
                  <span className="text-[10px] text-zinc-500 mt-0.5 truncate">
                    {ticket.sku} · {ticket.variant}
                    {ticket.scanned && ticket.checkedInAt ? ` · In @ ${formatTimeShort(ticket.checkedInAt)}` : ''}
                  </span>
                </div>

                <button
                  type="button"
                  onClick={() => void toggleScan(ticket)}
                  className={`text-[10px] font-black uppercase px-3 py-1.5 rounded-lg cursor-pointer shrink-0 border whitespace-nowrap transition-colors ${
                    ticket.scanned
                      ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/40'
                      : 'bg-zinc-900 text-amber-300 border-zinc-700 hover:border-amber-400'
                  }`}
                >
                  {ticket.scanned ? 'Inside' : 'Check In'}
                </button>
              </div>
            ))}

            {filteredTickets.length === 0 && (rosterFilter === 'tickets' || filteredGuests.length === 0) && (
              <div className="py-8 px-4 text-center text-zinc-500 text-xs">
                {tickets.length === 0 && guestEntries.length === 0
                  ? 'No QR passes or guest list entries for this show yet — log walk-up cash sales above.'
                  : 'No matching entries found.'}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
