import { Capacitor } from '@capacitor/core';
import jsQR from 'jsqr';

interface NativeCameraBridgeWindow extends Window {
  NexusNativeCamera?: {
    hasCameraPermission?: () => boolean;
    requestCameraPermission?: () => void;
  };
  Capacitor?: {
    Plugins?: {
      Camera?: {
        checkPermissions?: () => Promise<{ camera?: string }>;
        requestPermissions?: (opts?: { permissions?: string[] }) => Promise<{ camera?: string }>;
      };
    };
  };
}

export interface NativeCameraPermissionResult {
  granted: boolean;
  denied?: boolean;
  via: 'native_bridge' | 'capacitor_camera' | 'web';
}

export function isNativeAndroidWebView(): boolean {
  if (typeof window === 'undefined') return false;
  const win = window as NativeCameraBridgeWindow;
  if (win.NexusNativeCamera) return true;
  try {
    return Capacitor.isNativePlatform() && Capacitor.getPlatform() === 'android';
  } catch {
    return false;
  }
}

/**
 * Requests Android runtime CAMERA permission on demand (call ONLY from a user tap/click).
 * On standard web browsers, resolves immediately so getUserMedia handles the browser prompt.
 */
export async function requestNativeCameraPermissionIfNeeded(): Promise<NativeCameraPermissionResult> {
  if (typeof window === 'undefined') {
    return { granted: false, denied: true, via: 'web' };
  }

  const win = window as NativeCameraBridgeWindow;

  // 1. Primary path inside compiled Android APK: MainActivity.NativeCameraBridge
  const nativeBridge = win.NexusNativeCamera;
  if (nativeBridge && typeof nativeBridge.requestCameraPermission === 'function') {
    try {
      if (typeof nativeBridge.hasCameraPermission === 'function' && nativeBridge.hasCameraPermission()) {
        return { granted: true, via: 'native_bridge' };
      }

      return await new Promise<NativeCameraPermissionResult>((resolve) => {
        let settled = false;
        const finish = (granted: boolean) => {
          if (settled) return;
          settled = true;
          window.removeEventListener('nexus_native_camera_permission', onResult as EventListener);
          window.clearTimeout(timer);
          resolve({ granted, denied: !granted, via: 'native_bridge' });
        };

        const onResult = (ev: CustomEvent<{ granted?: boolean }>) => {
          finish(Boolean(ev?.detail?.granted));
        };

        // Fallback safety timeout so the UI never stays stuck waiting
        const timer = window.setTimeout(() => {
          const hasPerm =
            typeof nativeBridge.hasCameraPermission === 'function'
              ? Boolean(nativeBridge.hasCameraPermission())
              : false;
          finish(hasPerm);
        }, 30000);

        window.addEventListener('nexus_native_camera_permission', onResult as EventListener);
        nativeBridge.requestCameraPermission?.();
      });
    } catch {
      // Fall through to Capacitor Camera plugin or WebView onPermissionRequest
    }
  }

  // 2. Optional @capacitor/camera plugin path if installed
  const capCamera = win.Capacitor?.Plugins?.Camera;
  if (Capacitor.isNativePlatform() && capCamera && typeof capCamera.requestPermissions === 'function') {
    try {
      if (typeof capCamera.checkPermissions === 'function') {
        const current = await capCamera.checkPermissions();
        if (current?.camera === 'granted') {
          return { granted: true, via: 'capacitor_camera' };
        }
      }
      const res = await capCamera.requestPermissions({ permissions: ['camera'] });
      const granted = res?.camera === 'granted';
      return { granted, denied: !granted, via: 'capacitor_camera' };
    } catch {
      // Fall through to getUserMedia which triggers MainActivity.onPermissionRequest
    }
  }

  // 3. Standard browser or WebView onPermissionRequest fallback
  return { granted: true, via: 'web' };
}

/**
 * Decodes a QR code from a photo selected or captured via `<input type="file" accept="image/*" capture="environment" />`.
 * Works reliably on Android WebView, iOS Safari, and desktop browsers even if live getUserMedia is unavailable.
 */
export async function decodeQrFromImageFile(
  file: File,
  targetCanvas?: HTMLCanvasElement | null
): Promise<string | null> {
  return new Promise<string | null>((resolve) => {
    const reader = new FileReader();
    reader.onerror = () => resolve(null);
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => resolve(null);
      img.onload = async () => {
        try {
          const canvas = targetCanvas || document.createElement('canvas');
          const maxDim = 1400;
          const scale = Math.min(1, maxDim / Math.max(img.width || 1, img.height || 1));
          canvas.width = Math.max(1, Math.round(img.width * scale));
          canvas.height = Math.max(1, Math.round(img.height * scale));
          const ctx = canvas.getContext('2d', { willReadFrequently: true });
          if (!ctx) {
            resolve(null);
            return;
          }
          ctx.drawImage(img, 0, 0, canvas.width, canvas.height);

          // Try jsQR first (universal across Android WebViews)
          const imageData = ctx.getImageData(0, 0, canvas.width, canvas.height);
          const decoded = jsQR(imageData.data, canvas.width, canvas.height, {
            inversionAttempts: 'attemptBoth',
          });
          if (decoded?.data) {
            resolve(decoded.data.trim());
            return;
          }

          // Secondary fallback via native BarcodeDetector when present
          const BarcodeDetectorCtor = (window as any).BarcodeDetector;
          if (BarcodeDetectorCtor) {
            try {
              const detector = new BarcodeDetectorCtor({ formats: ['qr_code', 'code_128', 'code_39', 'ean_13'] });
              const results = await detector.detect(canvas);
              const val = results?.[0]?.rawValue?.trim();
              if (val) {
                resolve(val);
                return;
              }
            } catch {
              // ignore
            }
          }

          resolve(null);
        } catch {
          resolve(null);
        }
      };
      img.src = String(reader.result || '');
    };
    reader.readAsDataURL(file);
  });
}
