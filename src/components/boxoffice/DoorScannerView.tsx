import React, { useEffect, useRef, useState, useCallback, useMemo } from 'react';
import jsQR from 'jsqr';
import {
  Camera,
  CameraOff,
  CheckCircle2,
  XCircle,
  Search,
  RefreshCw,
  ShieldCheck,
  AlertTriangle,
  Users,
  QrCode,
  ArrowLeft,
  Upload,
  Keyboard,
} from 'lucide-react';
import { getApiEndpoint } from '../../utils/apiConfig';
import {
  requestNativeCameraPermissionIfNeeded,
  isNativeAndroidWebView,
  decodeQrFromImageFile,
} from '../../utils/nativeCameraPermission';

interface DoorScannerViewProps {
  showId: string;
  token: string;
  onExit?: () => void;
}

interface RosterTicket {
  id: string;
  attendee_name?: string | null;
  attendee_email?: string | null;
  tier_name?: string | null;
  status: string;
  checked_in_at?: string | null;
}

interface ScanFlashResult {
  valid: boolean;
  headline: string;
  message: string;
  attendeeName?: string;
  tierName?: string;
  timestamp: number;
}

export const DoorScannerView: React.FC<DoorScannerViewProps> = ({ showId, token, onExit }) => {
  const [loading, setLoading] = useState(true);
  const [accessError, setAccessError] = useState<string | null>(null);
  const [showMeta, setShowMeta] = useState<any>(null);
  const [stats, setStats] = useState({
    checkedInCount: 0,
    ticketsSold: 0,
    validRemaining: 0,
    listedForResaleCount: 0,
  });
  const [roster, setRoster] = useState<RosterTicket[]>([]);
  const [manualCode, setManualCode] = useState('');
  const [searchQuery, setSearchQuery] = useState('');
  const [isCheckingIn, setIsCheckingIn] = useState(false);
  const [flashResult, setFlashResult] = useState<ScanFlashResult | null>(null);

  // Camera & HID Scanner state
  const [cameraActive, setCameraActive] = useState(false);
  const [cameraNotice, setCameraNotice] = useState<string | null>(null);
  const [hidPulseActive, setHidPulseActive] = useState(false);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const qrPhotoInputRef = useRef<HTMLInputElement | null>(null);
  const manualInputRef = useRef<HTMLInputElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const scanLoopRef = useRef<number | null>(null);
  const hidBurstRef = useRef<{ buffer: string; lastKeyAt: number }>({ buffer: '', lastKeyAt: 0 });
  const hidPulseTimerRef = useRef<number | null>(null);
  const lastScannedCodeRef = useRef<{ code: string; at: number }>({ code: '', at: 0 });
  const triggerCheckInRef = useRef<(payload: { qrSecret?: string; ticketId?: string }) => Promise<void>>(async () => {});

  const loadDoorState = useCallback(async () => {
    try {
      setLoading(true);
      setAccessError(null);
      const res = await fetch(
        getApiEndpoint(`/api/door-scan/${encodeURIComponent(showId)}/${encodeURIComponent(token)}`),
        { method: 'GET', headers: { Accept: 'application/json' } }
      );
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setAccessError(data.error || 'Door scanner link is invalid or outside the 24-hour show window.');
        return;
      }
      setShowMeta(data.show || null);
      if (data.stats) setStats(data.stats);
      setRoster(Array.isArray(data.roster) ? data.roster : []);
    } catch (err: any) {
      setAccessError(err?.message || 'Unable to reach box office verification service.');
    } finally {
      setLoading(false);
    }
  }, [showId, token]);

  useEffect(() => {
    loadDoorState();
  }, [loadDoorState]);

  const stopCamera = useCallback(() => {
    if (scanLoopRef.current) {
      window.clearInterval(scanLoopRef.current);
      scanLoopRef.current = null;
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    setCameraActive(false);
  }, []);

  useEffect(() => {
    return () => stopCamera();
  }, [stopCamera]);

  const triggerCheckIn = useCallback(
    async (payload: { qrSecret?: string; ticketId?: string }) => {
      if (isCheckingIn) return;
      setIsCheckingIn(true);
      try {
        const res = await fetch(
          getApiEndpoint(`/api/door-scan/${encodeURIComponent(showId)}/${encodeURIComponent(token)}/check-in`),
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(payload),
          }
        );
        const data = await res.json().catch(() => ({}));
        const isValid = Boolean(res.ok && data.valid);

        setFlashResult({
          valid: isValid,
          headline: data.headline || (isValid ? 'VALID — CHECKED IN' : 'ALREADY SCANNED / INVALID'),
          message: data.message || data.error || (isValid ? 'Attendee admitted.' : 'Pass rejected.'),
          attendeeName: data.ticket?.attendee_name || undefined,
          tierName: data.ticket?.tier_name || undefined,
          timestamp: Date.now(),
        });

        if (data.stats) {
          setStats((prev) => ({ ...prev, ...data.stats }));
        }
        if (data.ticket?.id && isValid) {
          setRoster((prev) =>
            prev.map((row) =>
              row.id === data.ticket.id
                ? { ...row, status: 'checked_in', checked_in_at: data.ticket.checked_in_at || new Date().toISOString() }
                : row
            )
          );
        }
        setManualCode('');
      } catch (err: any) {
        setFlashResult({
          valid: false,
          headline: 'NETWORK ERROR',
          message: err?.message || 'Could not reach box office server.',
          timestamp: Date.now(),
        });
      } finally {
        setIsCheckingIn(false);
      }
    },
    [isCheckingIn, showId, token]
  );

  useEffect(() => {
    triggerCheckInRef.current = triggerCheckIn;
  }, [triggerCheckIn]);

  // Global HID Bluetooth/USB barcode scanner listener (zero browser popups)
  useEffect(() => {
    const handleGlobalKeyDown = (e: KeyboardEvent) => {
      const activeEl = document.activeElement as HTMLElement | null;
      const tag = activeEl?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || activeEl?.isContentEditable) return;

      const now = Date.now();
      if (e.key === 'Enter' || e.key === 'Tab') {
        const candidate = hidBurstRef.current.buffer.trim();
        hidBurstRef.current = { buffer: '', lastKeyAt: 0 };
        if (candidate.length >= 4) {
          e.preventDefault();
          setHidPulseActive(true);
          if (hidPulseTimerRef.current) window.clearTimeout(hidPulseTimerRef.current);
          hidPulseTimerRef.current = window.setTimeout(() => setHidPulseActive(false), 1200);
          void triggerCheckInRef.current({ qrSecret: candidate });
        }
        return;
      }

      if (e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey) {
        if (now - hidBurstRef.current.lastKeyAt > 220) {
          hidBurstRef.current.buffer = '';
        }
        hidBurstRef.current.buffer += e.key;
        hidBurstRef.current.lastKeyAt = now;
      }
    };
    window.addEventListener('keydown', handleGlobalKeyDown);
    return () => {
      window.removeEventListener('keydown', handleGlobalKeyDown);
      if (hidPulseTimerRef.current) window.clearTimeout(hidPulseTimerRef.current);
    };
  }, []);

  const handleQrPhotoFile = useCallback(async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    const decoded = await decodeQrFromImageFile(file, canvasRef.current);
    if (decoded) {
      void triggerCheckInRef.current({ qrSecret: decoded });
    } else {
      setCameraNotice('No QR code detected in photo. Hold ticket closer with good lighting and retry.');
    }
  }, []);

  const startCamera = useCallback(async () => {
    setCameraNotice(null);
    const isAndroidApp = isNativeAndroidWebView();

    if (!navigator.mediaDevices?.getUserMedia) {
      setCameraNotice('Live camera stream unavailable here. Tap "Scan Photo" or use HID / manual entry below.');
      return;
    }

    try {
      const permResult = await requestNativeCameraPermissionIfNeeded();
      if (!permResult.granted) {
        setCameraNotice(
          isAndroidApp
            ? 'Camera permission denied. Enable Camera in Android App Settings or tap "Scan Photo" below.'
            : 'Camera permission denied. Allow camera access or tap "Scan Photo" below.'
        );
        return;
      }

      let stream: MediaStream;
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: { ideal: 'environment' } },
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
      setCameraActive(true);

      window.setTimeout(() => {
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          videoRef.current.play().catch(() => {});
        }
      }, 60);

      let detector: any = null;
      const BarcodeDetectorCtor = (window as any).BarcodeDetector;
      if (BarcodeDetectorCtor) {
        try {
          detector = new BarcodeDetectorCtor({ formats: ['qr_code'] });
        } catch {
          detector = null;
        }
      }

      scanLoopRef.current = window.setInterval(async () => {
        const video = videoRef.current;
        if (!video || video.readyState < 2 || !video.videoWidth || !video.videoHeight) return;
        try {
          let rawVal = '';
          if (detector) {
            const barcodes = await detector.detect(video);
            rawVal = barcodes?.[0]?.rawValue?.trim() || '';
          }
          if (!rawVal) {
            const canvas = canvasRef.current || document.createElement('canvas');
            canvas.width = video.videoWidth;
            canvas.height = video.videoHeight;
            const ctx = canvas.getContext('2d', { willReadFrequently: true });
            if (ctx) {
              ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
              const imageData = ctx.getImageData(0, 0, canvas.width, canvas.height);
              const decoded = jsQR(imageData.data, canvas.width, canvas.height, {
                inversionAttempts: 'attemptBoth',
              });
              rawVal = decoded?.data?.trim() || '';
            }
          }
          if (!rawVal) return;
          const now = Date.now();
          if (
            lastScannedCodeRef.current.code === rawVal &&
            now - lastScannedCodeRef.current.at < 3000
          ) {
            return;
          }
          lastScannedCodeRef.current = { code: rawVal, at: now };
          void triggerCheckInRef.current({ qrSecret: rawVal });
        } catch {
          // Ignore single-frame decode errors
        }
      }, 300);
    } catch {
      setCameraNotice(
        isAndroidApp
          ? 'Camera permission denied. Enable Camera in Android App Settings or tap "Scan Photo" below.'
          : 'Camera permission denied. Tap "Scan Photo" or use manual QR code / roster lookup below.'
      );
      stopCamera();
    }
  }, [stopCamera]);

  const filteredRoster = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return roster;
    return roster.filter((t) => {
      const hay = `${t.attendee_name || ''} ${t.attendee_email || ''} ${t.tier_name || ''} ${t.id}`.toLowerCase();
      return hay.includes(q);
    });
  }, [roster, searchQuery]);

  const progressPct =
    stats.ticketsSold > 0 ? Math.min(100, Math.round((stats.checkedInCount / stats.ticketsSold) * 100)) : 0;

  if (loading) {
    return (
      <div className="min-h-screen bg-[#09090b] text-zinc-100 flex items-center justify-center p-6">
        <div className="max-w-sm w-full bg-[#121216] border border-zinc-800 rounded-2xl p-6 text-center space-y-3">
          <QrCode className="w-8 h-8 text-[#00ffcc] mx-auto animate-pulse" />
          <p className="text-xs font-mono uppercase tracking-widest text-zinc-400">
            Verifying Door Crew Access Token...
          </p>
        </div>
      </div>
    );
  }

  if (accessError) {
    return (
      <div className="min-h-screen bg-[#09090b] text-zinc-100 flex items-center justify-center p-6">
        <div className="max-w-md w-full bg-[#121216] border border-[#E11D48]/60 rounded-2xl p-6 space-y-4">
          <div className="flex items-center gap-3 text-[#E11D48]">
            <AlertTriangle className="w-7 h-7 shrink-0" />
            <div>
              <h1 className="text-base font-black uppercase tracking-wider">Door Scanner Locked</h1>
              <p className="text-[11px] font-mono text-zinc-400">Tokenized Access Denied</p>
            </div>
          </div>
          <p className="text-sm text-zinc-300 leading-relaxed">{accessError}</p>
          <div className="flex gap-2 pt-2">
            <button
              type="button"
              onClick={loadDoorState}
              className="flex-1 min-h-[44px] bg-[#18181b] hover:bg-zinc-800 border border-zinc-700 text-zinc-200 rounded-xl text-xs font-mono font-bold uppercase tracking-wider cursor-pointer"
            >
              Retry
            </button>
            {onExit && (
              <button
                type="button"
                onClick={onExit}
                className="flex-1 min-h-[44px] bg-[#A855F7]/20 hover:bg-[#A855F7]/30 border border-[#A855F7]/50 text-purple-200 rounded-xl text-xs font-mono font-bold uppercase tracking-wider cursor-pointer"
              >
                Back to App
              </button>
            )}
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#09090b] text-zinc-100 pb-10">
      {/* Top Industrial Header */}
      <header className="sticky top-0 z-30 bg-[#09090b]/95 backdrop-blur border-b border-zinc-800/90 px-4 py-3">
        <div className="max-w-xl mx-auto flex items-center justify-between gap-3">
          <div className="min-w-0">
            <div className="flex items-center gap-2 text-[10px] font-mono uppercase tracking-widest text-[#00ffcc]">
              <ShieldCheck className="w-3.5 h-3.5 shrink-0" />
              <span>Door Crew Scanner</span>
            </div>
            <h1 className="text-base font-black text-white truncate">
              {showMeta?.headliner || showMeta?.name || 'Live Show Check-In'}
            </h1>
            <p className="text-[11px] font-mono text-zinc-400 truncate">
              {showMeta?.date || 'Show Day'} {showMeta?.city ? `• ${showMeta.city}` : ''}
            </p>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={loadDoorState}
              className="min-w-[44px] min-h-[44px] rounded-xl bg-[#18181b] border border-zinc-800 hover:border-[#00ffcc]/50 text-zinc-300 hover:text-[#00ffcc] flex items-center justify-center cursor-pointer"
              title="Refresh Headcount"
            >
              <RefreshCw className="w-4 h-4" />
            </button>
            {onExit && (
              <button
                type="button"
                onClick={onExit}
                className="min-w-[44px] min-h-[44px] px-3 rounded-xl bg-[#18181b] border border-zinc-800 text-zinc-300 hover:text-white flex items-center justify-center gap-1 text-xs font-mono cursor-pointer"
              >
                <ArrowLeft className="w-4 h-4" />
              </button>
            )}
          </div>
        </div>
      </header>

      <main className="max-w-xl mx-auto px-4 pt-4 space-y-4">
        {/* Live Headcount Telemetry Strip */}
        <section className="bg-[#121216] border border-zinc-800 rounded-2xl p-4 space-y-3">
          <div className="flex items-end justify-between gap-3">
            <div>
              <div className="text-[10px] font-mono uppercase tracking-widest text-zinc-400">
                Live Door Headcount
              </div>
              <div className="text-3xl font-black tabular-nums text-white mt-0.5">
                <span className="text-[#00ffcc]">{stats.checkedInCount}</span>
                <span className="text-zinc-600 mx-1">/</span>
                <span>{stats.ticketsSold}</span>
              </div>
            </div>
            <div className="text-right font-mono text-xs tabular-nums">
              <div className="text-[#00ffcc] font-bold">{progressPct}% ADMITTED</div>
              <div className="text-zinc-400">{stats.validRemaining} Remaining</div>
            </div>
          </div>
          <div className="h-2.5 bg-[#09090b] rounded-full overflow-hidden border border-zinc-800">
            <div
              className="h-full bg-[#00ffcc] transition-all duration-300"
              style={{ width: `${progressPct}%` }}
            />
          </div>
        </section>

        {/* High-Contrast Instant Check-In Flash Card */}
        {flashResult && (
          <section
            role="status"
            aria-live="assertive"
            className={`rounded-2xl p-5 border-2 transition-all ${
              flashResult.valid
                ? 'bg-[#00ffcc]/15 border-[#00ffcc] text-[#00ffcc]'
                : 'bg-[#E11D48]/15 border-[#E11D48] text-[#E11D48]'
            }`}
          >
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-start gap-3">
                {flashResult.valid ? (
                  <CheckCircle2 className="w-8 h-8 shrink-0 text-[#00ffcc]" />
                ) : (
                  <XCircle className="w-8 h-8 shrink-0 text-[#E11D48]" />
                )}
                <div>
                  <h2 className="text-lg font-black uppercase tracking-wider">
                    {flashResult.headline}
                  </h2>
                  {flashResult.attendeeName && (
                    <div className="text-sm font-bold text-white mt-0.5">
                      {flashResult.attendeeName}
                      {flashResult.tierName ? ` • ${flashResult.tierName}` : ''}
                    </div>
                  )}
                  <p className="text-xs font-mono text-zinc-200 mt-1">{flashResult.message}</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setFlashResult(null)}
                className="text-xs font-mono uppercase px-2 py-1 rounded bg-black/40 text-zinc-300 hover:text-white cursor-pointer"
              >
                Clear
              </button>
            </div>
          </section>
        )}

        {/* Camera QR Scanner Controls */}
        <section className="bg-[#121216] border border-zinc-800 rounded-2xl p-4 space-y-3">
          <input
            ref={qrPhotoInputRef}
            type="file"
            accept="image/*"
            capture="environment"
            onChange={handleQrPhotoFile}
            className="hidden"
          />
          <canvas ref={canvasRef} className="hidden" />

          <div className="flex items-center justify-between gap-2 flex-wrap">
            <h2 className="text-xs font-mono font-bold uppercase tracking-widest text-zinc-300 flex items-center gap-2">
              <QrCode className="w-4 h-4 text-[#A855F7]" /> QR Camera & Code Scan
            </h2>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => qrPhotoInputRef.current?.click()}
                className="min-h-[44px] px-3 rounded-xl bg-[#18181b] border border-zinc-700 hover:border-[#00ffcc]/50 text-zinc-200 text-xs font-mono font-bold uppercase tracking-wider flex items-center gap-1.5 cursor-pointer transition-colors"
              >
                <Upload className="w-4 h-4 text-[#00ffcc]" />
                Photo
              </button>
              <button
                type="button"
                onClick={cameraActive ? stopCamera : startCamera}
                className={`min-h-[44px] px-4 rounded-xl text-xs font-mono font-bold uppercase tracking-wider flex items-center gap-2 cursor-pointer transition-colors ${
                  cameraActive
                    ? 'bg-[#E11D48]/20 border border-[#E11D48]/60 text-rose-300'
                    : 'bg-[#00ffcc] text-black hover:bg-[#33ffd6]'
                }`}
              >
                {cameraActive ? <CameraOff className="w-4 h-4" /> : <Camera className="w-4 h-4" />}
                {cameraActive ? 'Stop Camera' : 'Scan QR'}
              </button>
            </div>
          </div>

          <div
            className={`flex items-center justify-between gap-2 px-3 py-1.5 rounded-xl border text-[10px] font-mono transition-colors ${
              hidPulseActive
                ? 'bg-[#00ffcc]/15 border-[#00ffcc]/60 text-[#00ffcc]'
                : 'bg-[#09090b] border-zinc-800 text-zinc-400'
            }`}
          >
            <div className="flex items-center gap-2 min-w-0">
              <span
                className={`w-2 h-2 rounded-full shrink-0 ${
                  hidPulseActive ? 'bg-[#00ffcc] animate-ping' : 'bg-[#00ffcc]/80'
                }`}
              />
              <Keyboard className="w-3.5 h-3.5 text-[#00ffcc] shrink-0" />
              <span className="font-bold uppercase tracking-wider text-zinc-200 whitespace-nowrap">
                HID Scanner Ready
              </span>
            </div>
            <button
              type="button"
              onClick={() => manualInputRef.current?.focus()}
              className="text-[10px] font-bold uppercase text-[#00ffcc] hover:underline shrink-0 cursor-pointer"
            >
              Focus Field
            </button>
          </div>

          {cameraActive && (
            <div className="relative rounded-xl overflow-hidden bg-black border border-[#00ffcc]/40 aspect-[4/3]">
              <video ref={videoRef} playsInline muted autoPlay className="w-full h-full object-cover" />
              <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
                <div className="w-48 h-48 border-2 border-[#00ffcc] rounded-xl shadow-[0_0_0_9999px_rgba(9,9,11,0.55)]" />
              </div>
            </div>
          )}

          {cameraNotice && (
            <p className="text-[11px] font-mono text-zinc-400 bg-[#18181b] border border-zinc-800 rounded-lg px-3 py-2">
              {cameraNotice}
            </p>
          )}

          {/* Manual / HID QR Secret Entry */}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (manualCode.trim()) {
                triggerCheckIn({ qrSecret: manualCode.trim() });
              }
            }}
            className="flex gap-2"
          >
            <input
              ref={manualInputRef}
              type="text"
              value={manualCode}
              onChange={(e) => setManualCode(e.target.value)}
              placeholder="Scan, paste, or type QR ticket code..."
              autoComplete="off"
              autoCorrect="off"
              spellCheck={false}
              className="flex-1 min-h-[44px] bg-[#18181b] border border-zinc-800 focus:border-[#00ffcc] rounded-xl px-3.5 text-sm font-mono text-white placeholder:text-zinc-500 focus:outline-none"
            />
            <button
              type="submit"
              disabled={!manualCode.trim() || isCheckingIn}
              className="min-h-[44px] px-4 rounded-xl bg-[#A855F7] hover:bg-purple-500 disabled:opacity-40 text-white text-xs font-mono font-bold uppercase tracking-wider cursor-pointer"
            >
              Verify
            </button>
          </form>
        </section>

        {/* Manual Attendee Name / Roster Lookup */}
        <section className="bg-[#121216] border border-zinc-800 rounded-2xl p-4 space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-xs font-mono font-bold uppercase tracking-widest text-zinc-300 flex items-center gap-2">
              <Users className="w-4 h-4 text-[#00ffcc]" /> Ticket Roster ({filteredRoster.length})
            </h2>
          </div>

          <div className="relative">
            <Search className="w-4 h-4 text-zinc-500 absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search attendee name, email, or tier..."
              className="w-full min-h-[44px] bg-[#18181b] border border-zinc-800 focus:border-[#00ffcc] rounded-xl pl-10 pr-3 text-sm text-white placeholder:text-zinc-500 focus:outline-none"
            />
          </div>

          <div className="space-y-2 max-h-[360px] overflow-y-auto pr-1">
            {filteredRoster.length === 0 ? (
              <div className="text-center py-8 text-xs font-mono text-zinc-500 uppercase">
                No matching passes on roster.
              </div>
            ) : (
              filteredRoster.map((ticket) => {
                const isCheckedIn = ticket.status === 'checked_in';
                const isListed = ticket.status === 'listed_for_resale';
                return (
                  <div
                    key={ticket.id}
                    className="bg-[#18181b] border border-zinc-800 rounded-xl p-3 flex items-center justify-between gap-3"
                  >
                    <div className="min-w-0">
                      <div className="text-sm font-bold text-white truncate">
                        {ticket.attendee_name || 'Ticket Holder'}
                      </div>
                      <div className="text-[11px] font-mono text-zinc-400 truncate">
                        {ticket.tier_name || 'General Admission'}
                        {ticket.attendee_email ? ` • ${ticket.attendee_email}` : ''}
                      </div>
                    </div>
                    {isCheckedIn ? (
                      <span className="shrink-0 px-2.5 py-1.5 rounded-lg bg-[#00ffcc]/10 border border-[#00ffcc]/40 text-[#00ffcc] text-[10px] font-mono font-bold uppercase">
                        Checked In
                      </span>
                    ) : isListed ? (
                      <span className="shrink-0 px-2.5 py-1.5 rounded-lg bg-[#E11D48]/15 border border-[#E11D48]/50 text-[#E11D48] text-[10px] font-mono font-bold uppercase">
                        Listed Resale
                      </span>
                    ) : (
                      <button
                        type="button"
                        disabled={isCheckingIn}
                        onClick={() => triggerCheckIn({ ticketId: ticket.id })}
                        className="shrink-0 min-h-[40px] px-3.5 rounded-lg bg-[#00ffcc] hover:bg-[#33ffd6] disabled:opacity-40 text-black text-xs font-mono font-extrabold uppercase tracking-wider cursor-pointer"
                      >
                        Admit
                      </button>
                    )}
                  </div>
                );
              })
            )}
          </div>
        </section>
      </main>
    </div>
  );
};

export default DoorScannerView;
