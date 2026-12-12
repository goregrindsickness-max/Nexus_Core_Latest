import React, { useState, useEffect, useRef, useCallback } from 'react';
import jsQR from 'jsqr';
import {
  Camera,
  CameraOff,
  CheckCircle2,
  AlertTriangle,
  XCircle,
  QrCode,
  RefreshCw,
} from 'lucide-react';
import MarqueeText from '../../MarqueeText';
import {
  EventTicketPass,
  fetchTicketsForShow,
  validateAndRedeemTicketCode,
  toggleTicketCheckInStatus,
} from '../../../services/ticketPassService';
import {
  useLocalePreferences,
  formatCurrency,
  normalizeCurrencyCode,
  formatTimeWithPreference,
} from '../../../utils/localePreferences';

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
  const [cameraActive, setCameraActive] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [decoderEngine, setDecoderEngine] = useState<'BarcodeDetector' | 'jsQR' | null>(null);
  const [bluetoothScanning, setBluetoothScanning] = useState(false);
  const [scanBuffer, setScanBuffer] = useState('');
  const [manualCode, setManualCode] = useState('');
  const [isValidating, setIsValidating] = useState(false);
  const [scanBanner, setScanBanner] = useState<ScanBannerState | null>(null);
  const [qrPasses, setQrPasses] = useState<EventTicketPass[]>([]);
  const [tickets, setTickets] = useState<Ticket[]>(initialTickets);
  const [searchQuery, setSearchQuery] = useState('');
  const [isSyncingPasses, setIsSyncingPasses] = useState(false);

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
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const lastScannedRef = useRef<{ code: string; at: number }>({ code: '', at: 0 });
  const bannerTimerRef = useRef<number | null>(null);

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

  // Merge Supabase/local QR passes for this show with initialTickets
  const refreshShowPasses = useCallback(async () => {
    if (!eventId) {
      setQrPasses([]);
      return;
    }
    setIsSyncingPasses(true);
    try {
      const passes = await fetchTicketsForShow(eventId);
      setQrPasses(passes);
    } finally {
      setIsSyncingPasses(false);
    }
  }, [eventId]);

  useEffect(() => {
    refreshShowPasses();
    const onTicketsUpdated = () => {
      refreshShowPasses();
    };
    window.addEventListener('nexus_tickets_updated', onTicketsUpdated);
    return () => window.removeEventListener('nexus_tickets_updated', onTicketsUpdated);
  }, [refreshShowPasses]);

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

  useEffect(() => {
    if (!eventId) return;
    try {
      const raw = localStorage.getItem(`nexus_door_walkup_${eventId}`);
      if (raw) {
        const parsed = JSON.parse(raw);
        setDoorSales(Math.max(0, Number(parsed?.doorSales) || 0));
      } else {
        setDoorSales(0);
      }
    } catch {
      // ignore
    }
  }, [eventId]);

  const totalCapacity = typeof venueCapacity === 'number' && venueCapacity >= 0 ? venueCapacity : 0;
  const totalTickets = tickets.length;
  const scannedTickets = tickets.filter((t) => t.scanned).length;
  const insideOccupancy = scannedTickets + doorSales;
  const doorCashPrice = typeof doorTicketPrice === 'number' && doorTicketPrice > 0 ? doorTicketPrice : 25.0;
  const doorCashFloat = doorSales * doorCashPrice;

  useEffect(() => {
    if (!eventId) return;
    try {
      localStorage.setItem(
        `nexus_door_walkup_${eventId}`,
        JSON.stringify({
          doorSales,
          doorCashPrice,
          doorCashFloat,
          updated_at: new Date().toISOString(),
        })
      );
      window.dispatchEvent(new CustomEvent('nexus_door_sales_updated', { detail: { eventId, doorSales, doorCashPrice } }));
    } catch {
      // ignore
    }
  }, [eventId, doorSales, doorCashPrice, doorCashFloat]);

  // Unified QR / Ticket Code validation handler (used by Camera, Manual input, and Bluetooth gun)
  const handleValidateTicketCode = useCallback(
    async (rawInput: string, fromCamera = false) => {
      const trimmed = String(rawInput || '').trim();
      if (!trimmed) return;

      // Cooldown deduplication for continuous camera scanning (prevents double-scan on next frame)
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
            subtitle: `${result.pass.buyer_name} • ${result.pass.tier_name}`,
            code: result.pass.ticket_code,
          });
          triggerNotification(`✅ VALID PASS — ADMIT 1 (${result.pass.buyer_name} · ${result.pass.tier_name})`);
          await refreshShowPasses();
          return;
        }

        if (result.outcome === 'already_scanned' && result.pass) {
          playLocalBeep(180, 'sawtooth', 0.42);
          const scanTime = formatTimeShort(result.checkedInAt || result.pass.checked_in_at);
          flashBanner({
            type: 'duplicate',
            title: `ALREADY SCANNED AT ${scanTime}`,
            subtitle: `${result.pass.buyer_name} • ${result.pass.tier_name} — DO NOT RE-ADMIT`,
            code: result.pass.ticket_code,
          });
          triggerNotification(`⛔ ALREADY SCANNED AT ${scanTime} (${result.pass.buyer_name})`);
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
          triggerNotification('❌ INVALID TICKET FOR THIS EVENT');
          return;
        }

        // Fallback check against legacy non-QR roster SKUs (e.g. hardware barcode gun)
        const legacyMatch = tickets.find(
          (t) => !t.isQrPass && t.sku.toLowerCase() === trimmed.toLowerCase()
        );
        if (legacyMatch) {
          if (!legacyMatch.scanned) {
            setTickets((prev) =>
              prev.map((t) => (t.id === legacyMatch.id ? { ...t, scanned: true, checkedInAt: new Date().toISOString() } : t))
            );
            playLocalBeep(1200, 'sine', 0.16);
            flashBanner({
              type: 'valid',
              title: 'VALID PASS — ADMIT 1',
              subtitle: `${legacyMatch.name} • ${legacyMatch.variant}`,
              code: legacyMatch.sku,
            });
            triggerNotification(`✅ VALID PASS — ADMIT 1 (${legacyMatch.name})`);
          } else {
            const scanTime = formatTimeShort(legacyMatch.checkedInAt);
            playLocalBeep(180, 'sawtooth', 0.42);
            flashBanner({
              type: 'duplicate',
              title: `ALREADY SCANNED AT ${scanTime}`,
              subtitle: `${legacyMatch.name} • ${legacyMatch.variant}`,
              code: legacyMatch.sku,
            });
            triggerNotification(`⛔ ALREADY SCANNED AT ${scanTime}`);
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
        triggerNotification('❌ INVALID TICKET FOR THIS EVENT');
      } finally {
        setIsValidating(false);
      }
    },
    [eventId, tickets, playLocalBeep, flashBanner, triggerNotification, refreshShowPasses]
  );

  // Stop camera helper
  const stopCameraStream = useCallback(() => {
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
  }, []);

  // Manage real getUserMedia camera + BarcodeDetector / jsQR loop
  useEffect(() => {
    if (!cameraActive) {
      stopCameraStream();
      setDecoderEngine(null);
      return;
    }

    let cancelled = false;
    let intervalId: number | null = null;
    let barcodeDetector: any = null;

    const startCamera = async () => {
      setCameraError(null);
      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
        setCameraError('Camera API unavailable in this browser. Use manual ticket code entry below.');
        setCameraActive(false);
        return;
      }

      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          video: {
            facingMode: { ideal: 'environment' },
            width: { ideal: 1280 },
            height: { ideal: 720 },
          },
          audio: false,
        });

        if (cancelled) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }

        streamRef.current = stream;
        const videoEl = videoRef.current;
        if (videoEl) {
          videoEl.srcObject = stream;
          await videoEl.play().catch(() => {});
        }

        // Prefer native BarcodeDetector when available, fall back seamlessly to jsQR canvas decoding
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
        intervalId = window.setInterval(async () => {
          if (cancelled || decodingFrame) return;
          const v = videoRef.current;
          if (!v || v.readyState < 2 || v.videoWidth === 0 || v.videoHeight === 0) return;

          decodingFrame = true;
          try {
            if (barcodeDetector) {
              const codes = await barcodeDetector.detect(v);
              if (Array.isArray(codes) && codes.length > 0 && codes[0]?.rawValue) {
                await handleValidateTicketCode(codes[0].rawValue, true);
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
                    inversionAttempts: 'dontInvert',
                  });
                  if (decoded?.data) {
                    await handleValidateTicketCode(decoded.data, true);
                  }
                }
              }
            }
          } catch {
            // ignore transient frame decode errors
          } finally {
            decodingFrame = false;
          }
        }, 220);
      } catch (err: any) {
        if (!cancelled) {
          const msg =
            err?.name === 'NotAllowedError'
              ? 'Camera permission denied. Allow camera access or enter the ticket code manually below.'
              : err?.name === 'NotFoundError'
              ? 'No camera hardware detected on this device. Use manual ticket code entry below.'
              : 'Could not start camera scanner. Use manual ticket code entry below.';
          setCameraError(msg);
          setCameraActive(false);
        }
      }
    };

    startCamera();

    return () => {
      cancelled = true;
      if (intervalId) window.clearInterval(intervalId);
      stopCameraStream();
    };
  }, [cameraActive, handleValidateTicketCode, stopCameraStream]);

  // Clear banner timer on unmount
  useEffect(() => {
    return () => {
      if (bannerTimerRef.current) window.clearTimeout(bannerTimerRef.current);
      stopCameraStream();
    };
  }, [stopCameraStream]);

  const filteredTickets = tickets.filter(
    (t) =>
      t.name.toLowerCase().includes(searchQuery.toLowerCase()) ||
      t.sku.toLowerCase().includes(searchQuery.toLowerCase()) ||
      t.variant.toLowerCase().includes(searchQuery.toLowerCase())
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
      triggerNotification(`✅ [ENTRY AUTHORIZED] ${ticket.name} (${ticket.variant}) checked in.`);
      playLocalBeep(1200, 'sine', 0.15);
      flashBanner({
        type: 'valid',
        title: 'VALID PASS — ADMIT 1',
        subtitle: `${ticket.name} • ${ticket.variant}`,
        code: ticket.sku,
      });
    } else {
      triggerNotification(`⚠️ [UNDO REDEMPTION] ${ticket.name} check-in cancelled.`);
      playLocalBeep(440, 'sine', 0.15);
    }
  };

  // Programmatic Background Scan Capture Hook (Bluetooth barcode gun)
  useEffect(() => {
    const handleGlobalKeyDown = () => {
      if (document.activeElement?.tagName !== 'INPUT' && document.activeElement?.tagName !== 'TEXTAREA') {
        hiddenInputRef.current?.focus();
      }
    };

    window.addEventListener('keydown', handleGlobalKeyDown);
    return () => window.removeEventListener('keydown', handleGlobalKeyDown);
  }, []);

  const handleHiddenInputKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter') {
      const payload = scanBuffer.trim();
      if (payload) {
        handleValidateTicketCode(payload, false);
        setScanBuffer('');
        if (hiddenInputRef.current) {
          hiddenInputRef.current.value = '';
        }
      }
    }
  };

  const handleManualSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!manualCode.trim()) return;
    handleValidateTicketCode(manualCode.trim(), false);
    setManualCode('');
  };

  return (
    <div className="w-full h-full bg-black text-amber-500 border border-zinc-900 font-mono flex flex-col">
      {/* Hidden Form Listener for Bluetooth Gun */}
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

      {/* Offscreen canvas for jsQR fallback decoding */}
      <canvas ref={canvasRef} className="hidden" />

      {/* Root Component Frame & Header Setup */}
      <div className="flex justify-between items-center p-3 border-b border-zinc-900 shrink-0 gap-2">
        <div className="min-w-0">
          <span className="font-black tracking-widest text-xs sm:text-sm uppercase block truncate">
            ⚡ CREW TERMINAL MODE // TACTICAL ACCESS CONTROL
          </span>
          {showName && (
            <span className="text-[10px] text-zinc-400 uppercase tracking-wider block truncate">
              ACTIVE SHOW: {showName}
            </span>
          )}
        </div>
        <button
          type="button"
          onClick={() => {
            stopCameraStream();
            onClose();
          }}
          className="bg-zinc-900 hover:bg-zinc-800 text-zinc-300 font-mono text-xs px-3 py-1.5 rounded transition-colors shrink-0 cursor-pointer"
        >
          ❌ CLOSE PORTAL
        </button>
      </div>

      {/* Marquee & Sync Bar */}
      <div className="flex flex-col border-b border-zinc-900 bg-black shrink-0">
        <div className="flex items-center px-4 py-2 border-b border-zinc-900/50">
          <MarqueeText
            text="✦ LIVE TACTICAL TERMINAL ACTIVE ✦ DOORS OPEN ✦ QR PASS VERIFICATION ONLINE ✦ ALL GUEST LISTS SYNCED ✦"
            className="text-yellow-500 font-black tracking-[0.2em] text-[10px] uppercase"
          />
        </div>
        <div className="flex items-center justify-between p-3">
          <span className="text-[10px] text-zinc-500 font-mono uppercase tracking-widest">
            GATE ENGINE: {cameraActive ? `LIVE QR (${decoderEngine || 'INIT'})` : 'STANDBY'}
          </span>
          <button
            type="button"
            onClick={() => {
              playLocalBeep(880, 'sine', 0.08);
              refreshShowPasses();
            }}
            className="bg-emerald-950/40 text-emerald-500 border border-emerald-900 hover:bg-emerald-900/50 text-xs font-mono font-bold px-3.5 py-1.5 rounded transition-colors flex items-center gap-2 cursor-pointer"
          >
            <RefreshCw className={`w-3 h-3 ${isSyncingPasses ? 'animate-spin' : ''}`} />
            LIVE SYNC
          </button>
        </div>
      </div>

      <div className="p-4 sm:p-6 space-y-4">
        {/* Full-Width Scan Validation Flash Banner */}
        {scanBanner && (
          <div
            role="status"
            className={`w-full rounded-xl p-4 border-2 shadow-2xl flex items-center justify-between gap-3 transition-all ${
              scanBanner.type === 'valid'
                ? 'bg-emerald-600/20 border-emerald-400 text-emerald-200 shadow-emerald-950/60'
                : 'bg-red-600/20 border-red-500 text-red-200 shadow-red-950/60'
            }`}
          >
            <div className="flex items-center gap-3 min-w-0">
              {scanBanner.type === 'valid' ? (
                <CheckCircle2 className="w-8 h-8 text-emerald-400 shrink-0" />
              ) : scanBanner.type === 'duplicate' ? (
                <AlertTriangle className="w-8 h-8 text-red-400 shrink-0" />
              ) : (
                <XCircle className="w-8 h-8 text-red-400 shrink-0" />
              )}
              <div className="min-w-0 text-left">
                <div
                  className={`text-sm sm:text-base font-black uppercase tracking-wider leading-tight ${
                    scanBanner.type === 'valid' ? 'text-emerald-300' : 'text-red-300'
                  }`}
                >
                  {scanBanner.title}
                </div>
                <div className="text-[11px] text-white/90 font-sans mt-0.5 truncate">
                  {scanBanner.subtitle}
                </div>
                {scanBanner.code && (
                  <div className="text-[9.5px] font-mono text-zinc-300 mt-0.5 uppercase tracking-wider">
                    PASS CODE: {scanBanner.code}
                  </div>
                )}
              </div>
            </div>
            <button
              type="button"
              onClick={() => setScanBanner(null)}
              className="text-[10px] font-mono font-bold px-2 py-1 rounded bg-black/40 border border-white/15 text-zinc-200 hover:text-white shrink-0 cursor-pointer"
            >
              DISMISS
            </button>
          </div>
        )}

        {/* Re-Architected Apex Metric & Audit Module */}
        <div className="flex flex-col gap-2 p-3 bg-zinc-950/60 border border-zinc-900 rounded-xl">
          <div className="text-sm font-mono tracking-wider text-amber-500 font-black bg-black p-2 rounded border border-zinc-900 text-center">
            🔥 INSIDE CAPACITY: {insideOccupancy} / {totalCapacity}
          </div>

          <div className="grid grid-cols-2 gap-2 pt-1">
            <div className="flex flex-col">
              <span className="text-[9px] font-mono tracking-wider text-zinc-500 uppercase text-left">
                ONLINE REDEEMED
              </span>
              <span className="text-sm font-mono font-bold text-zinc-200 text-left">
                {scannedTickets} / {totalTickets} SCAN
              </span>
            </div>
            <div className="flex flex-col">
              <span className="text-[9px] font-mono tracking-wider text-zinc-500 uppercase text-right">
                DOOR CASH BOX AUDIT
              </span>
              <span className="text-sm font-mono font-bold text-emerald-400 text-right">
                {doorSales} SOLD ({formatCurrency(doorCashFloat, activeCurrency)})
              </span>
            </div>
          </div>
        </div>

        {/* Camera Scanner & Bluetooth Controls */}
        <div className="space-y-2.5">
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => {
                setCameraError(null);
                setCameraActive((prev) => !prev);
                playLocalBeep(cameraActive ? 330 : 660, 'square', 0.09);
              }}
              className={`w-full border text-xs font-mono py-2.5 px-3 rounded-lg font-black uppercase tracking-wider transition-all cursor-pointer flex items-center justify-center gap-2 ${
                cameraActive
                  ? 'bg-red-950/50 border-red-500/60 text-red-300 hover:bg-red-950/80'
                  : 'bg-amber-500 border-amber-400 text-black hover:bg-amber-400'
              }`}
            >
              {cameraActive ? (
                <>
                  <CameraOff className="w-4 h-4 shrink-0" />
                  <span>STOP CAMERA</span>
                </>
              ) : (
                <>
                  <Camera className="w-4 h-4 shrink-0" />
                  <span>START CAMERA SCANNER</span>
                </>
              )}
            </button>
            <button
              type="button"
              onClick={() => {
                hiddenInputRef.current?.focus();
                setBluetoothScanning(true);
                setTimeout(() => setBluetoothScanning(false), 1500);
                playLocalBeep(880, 'sine', 0.09);
              }}
              className="w-full bg-zinc-900 border border-zinc-800 text-zinc-300 text-xs font-mono py-2.5 px-3 rounded-lg font-bold uppercase tracking-wider transition-all hover:bg-zinc-800 cursor-pointer"
            >
              {bluetoothScanning ? '📡 READING GUN...' : '🔊 BLUETOOTH GUN'}
            </button>
          </div>

          {cameraError && (
            <div className="p-3 rounded-lg bg-red-950/30 border border-red-500/40 text-red-300 text-[11px] font-sans">
              {cameraError}
            </div>
          )}

          {/* Live Camera Viewfinder */}
          {cameraActive && (
            <div className="w-full max-w-md mx-auto aspect-video border-2 border-amber-500/50 bg-black rounded-xl relative overflow-hidden flex items-center justify-center shadow-2xl">
              <video
                ref={videoRef}
                playsInline
                muted
                autoPlay
                className="w-full h-full object-cover"
              />
              {/* Tactical QR Target Reticle Overlay */}
              <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
                <div className="w-44 h-44 border-2 border-amber-400/80 rounded-xl relative shadow-[0_0_0_9999px_rgba(0,0,0,0.42)]">
                  <span className="absolute -top-1 -left-1 w-5 h-5 border-t-4 border-l-4 border-amber-400 rounded-tl" />
                  <span className="absolute -top-1 -right-1 w-5 h-5 border-t-4 border-r-4 border-amber-400 rounded-tr" />
                  <span className="absolute -bottom-1 -left-1 w-5 h-5 border-b-4 border-l-4 border-amber-400 rounded-bl" />
                  <span className="absolute -bottom-1 -right-1 w-5 h-5 border-b-4 border-r-4 border-amber-400 rounded-br" />
                </div>
              </div>
              <div className="pointer-events-none absolute bottom-2 inset-x-2 flex items-center justify-between px-2.5 py-1 rounded bg-black/75 border border-zinc-800 text-[9px] font-mono text-amber-300 uppercase tracking-widest">
                <span>ALIGN QR PASS INSIDE FRAME</span>
                <span className="text-emerald-400">{decoderEngine || 'ACTIVE'}</span>
              </div>
            </div>
          )}

          {/* Manual Ticket Code Validation Fallback */}
          <form onSubmit={handleManualSubmit} className="flex gap-2">
            <div className="relative flex-1">
              <QrCode className="w-4 h-4 text-zinc-500 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={manualCode}
                onChange={(e) => setManualCode(e.target.value)}
                placeholder="MANUAL CODE ENTRY (NXS-TIX-...)"
                className="w-full bg-zinc-950 border border-zinc-800 pl-9 pr-3 py-2.5 text-xs font-mono text-amber-300 placeholder-zinc-600 rounded-lg focus:outline-none focus:border-amber-500 uppercase"
              />
            </div>
            <button
              type="submit"
              disabled={isValidating || !manualCode.trim()}
              className="px-4 py-2.5 rounded-lg bg-zinc-900 hover:bg-zinc-800 border border-amber-500/40 text-amber-400 font-mono text-xs font-black uppercase tracking-wider disabled:opacity-40 cursor-pointer shrink-0 transition-colors"
            >
              {isValidating ? 'CHECKING...' : 'VERIFY'}
            </button>
          </form>
        </div>

        {/* Quick Door Cash Sale & Guest Lookup */}
        <button
          type="button"
          onClick={() => {
            setDoorSales((prev) => prev + 1);
            triggerNotification('💵 Quick Cash Door Sale processed successfully.');
            playLocalBeep(880, 'sine', 0.1);
          }}
          className="w-full bg-amber-500 hover:bg-amber-400 text-neutral-950 font-black text-xs py-2.5 rounded-lg font-mono uppercase cursor-pointer transition-colors"
        >
          ➕ QUICK DOOR CASH TICKET SALE ({formatCurrency(doorCashPrice, activeCurrency)})
        </button>

        <input
          type="text"
          value={searchQuery}
          onChange={(e) => setSearchQuery(e.target.value)}
          placeholder="🔍 FILTER GUEST LIST BY NAME, CODE, OR TIER..."
          className="w-full bg-zinc-950 border border-zinc-800 p-2.5 text-xs font-mono text-amber-400 placeholder-zinc-600 rounded-lg focus:outline-none focus:border-amber-500/50 transition-colors"
        />

        {/* Guest & QR Ticket Roster */}
        <div className="space-y-1">
          {filteredTickets.map((ticket, idx) => (
            <div
              key={`${ticket.id}-${idx}`}
              className={`flex justify-between items-center py-2.5 px-3 bg-zinc-950/50 border-b border-zinc-900 hover:bg-zinc-900/40 transition-colors ${
                ticket.scanned ? 'opacity-65' : ''
              }`}
            >
              <div className="flex flex-col min-w-0 pr-2">
                <span
                  className={`text-amber-100 font-bold text-sm tracking-tight truncate ${
                    ticket.scanned ? 'line-through' : ''
                  }`}
                >
                  {ticket.name}
                </span>
                <span
                  className={`text-[10px] text-zinc-500 mt-0.5 truncate ${
                    ticket.scanned ? 'line-through' : ''
                  }`}
                >
                  [{ticket.sku}] // {ticket.variant}
                  {ticket.scanned && ticket.checkedInAt ? ` • IN @ ${formatTimeShort(ticket.checkedInAt)}` : ''}
                </span>
              </div>

              {!ticket.scanned ? (
                <button
                  type="button"
                  onClick={() => toggleScan(ticket)}
                  className="bg-zinc-900 text-amber-500 border border-zinc-800 font-mono text-[10px] px-3 py-1.5 rounded cursor-pointer hover:bg-zinc-800 transition-colors shrink-0"
                >
                  🔲 MARK IN
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => toggleScan(ticket)}
                  className="bg-emerald-950/50 text-emerald-400 border border-emerald-500/30 font-mono text-[10px] px-3 py-1.5 rounded cursor-pointer shrink-0"
                >
                  ✅ INSIDE
                </button>
              )}
            </div>
          ))}

          {filteredTickets.length === 0 && (
            <div className="py-8 text-center text-zinc-500 text-xs tracking-widest uppercase">
              {tickets.length === 0
                ? 'No QR passes issued yet for this show — log door cash sales above or share your checkout link'
                : 'No matching tickets found'}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
