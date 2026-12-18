import { jsPDF } from 'jspdf';
import { formatCurrency, normalizeCurrencyCode } from './localePreferences';

export function escapeCsvCell(value: unknown): string {
  const str = value === null || value === undefined ? '' : String(value);
  return `"${str.replace(/"/g, '""')}"`;
}

export function buildCsvString(headers: string[], rows: unknown[][]): string {
  const headerLine = headers.map(escapeCsvCell).join(',');
  const dataLines = rows.map((row) => row.map(escapeCsvCell).join(','));
  return '\uFEFF' + [headerLine, ...dataLines].join('\n');
}

function escapeXml(value: unknown): string {
  const str = value === null || value === undefined ? '' : String(value);
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

/**
 * Generates a SpreadsheetML 2003 XML workbook (.xls) so Microsoft Excel / LibreOffice / Numbers
 * opens columns, headers, and numeric values cleanly without needing binary XLSX encoding.
 */
export function buildExcelSpreadsheetXml(
  sheetName: string,
  headers: string[],
  rows: unknown[][]
): string {
  const safeSheet = escapeXml((sheetName || 'Finance Report').replace(/[\\/?*[\]:]/g, '').slice(0, 31) || 'Report');
  const headerCells = headers
    .map(
      (h) =>
        `<Cell ss:StyleID="Header"><Data ss:Type="String">${escapeXml(h)}</Data></Cell>`
    )
    .join('');

  const bodyRows = rows
    .map((row) => {
      const cells = row
        .map((cell) => {
          const isNumeric = typeof cell === 'number' && Number.isFinite(cell);
          return `<Cell><Data ss:Type="${isNumeric ? 'Number' : 'String'}">${escapeXml(cell)}</Data></Cell>`;
        })
        .join('');
      return `<Row>${cells}</Row>`;
    })
    .join('\n      ');

  return `<?xml version="1.0" encoding="UTF-8"?>
<?mso-application progid="Excel.Sheet"?>
<Workbook xmlns="urn:schemas-microsoft-com:office:spreadsheet"
 xmlns:o="urn:schemas-microsoft-com:office:office"
 xmlns:x="urn:schemas-microsoft-com:office:excel"
 xmlns:ss="urn:schemas-microsoft-com:office:spreadsheet">
 <Styles>
  <Style ss:ID="Header">
   <Font ss:Bold="1" ss:Color="#FFFFFF"/>
   <Interior ss:Color="#0F172A" ss:Pattern="Solid"/>
  </Style>
 </Styles>
 <Worksheet ss:Name="${safeSheet}">
  <Table>
   <Row>${headerCells}</Row>
   ${bodyRows}
  </Table>
 </Worksheet>
</Workbook>`;
}

export interface PdfReportLineSection {
  title: string;
  lines: string[];
}

export function generateFinancialPdfBlob(options: {
  bandName: string;
  reportType: string;
  currency: string;
  footerText?: string;
  whiteLabel?: boolean;
  sections: PdfReportLineSection[];
}): Blob {
  const doc = new jsPDF({ unit: 'pt', format: 'letter' });
  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const margin = 44;
  let y = 52;

  doc.setFillColor(12, 14, 18);
  doc.rect(0, 0, pageWidth, 88, 'F');

  doc.setTextColor(0, 255, 204);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(18);
  doc.text(`${(options.bandName || 'Artist').toUpperCase()} — TOUR FINANCIAL REPORT`, margin, 38);

  doc.setTextColor(212, 212, 216);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9.5);
  const subtitleParts = [
    `Report: ${options.reportType.replace(/_/g, ' ').toUpperCase()}`,
    `Currency: ${normalizeCurrencyCode(options.currency)}`,
    `Generated: ${new Date().toLocaleDateString()}`,
    ...(options.whiteLabel ? [] : ['Nexus Core Tour Finance']),
  ];
  doc.text(subtitleParts.join('  |  '), margin, 58);

  y = 114;

  const ensurePageSpace = (needed: number) => {
    if (y + needed > pageHeight - 54) {
      doc.addPage();
      y = 50;
    }
  };

  for (const section of options.sections) {
    ensurePageSpace(42);
    doc.setTextColor(15, 23, 42);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(11.5);
    doc.text(section.title.toUpperCase(), margin, y);
    doc.setDrawColor(203, 213, 225);
    doc.line(margin, y + 4, pageWidth - margin, y + 4);
    y += 18;

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(9.5);
    doc.setTextColor(39, 39, 42);

    const lines = section.lines.length > 0 ? section.lines : ['No entries recorded.'];
    for (const rawLine of lines) {
      const wrapped = doc.splitTextToSize(rawLine, pageWidth - margin * 2);
      ensurePageSpace(wrapped.length * 13 + 4);
      doc.text(wrapped, margin, y);
      y += wrapped.length * 13 + 3;
    }
    y += 10;
  }

  const totalPages = doc.getNumberOfPages();
  for (let p = 1; p <= totalPages; p++) {
    doc.setPage(p);
    doc.setFontSize(8.5);
    doc.setTextColor(113, 113, 122);
    doc.text(
      options.footerText || 'Confidential - For Internal Use Only',
      margin,
      pageHeight - 24
    );
    doc.text(`Page ${p} of ${totalPages}`, pageWidth - margin, pageHeight - 24, {
      align: 'right',
    });
  }

  return doc.output('blob');
}

function isCapacitorNativeRuntime(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    const cap = (window as any).Capacitor;
    if (typeof cap?.isNativePlatform === 'function') {
      return Boolean(cap.isNativePlatform());
    }
    if (cap?.platform && cap.platform !== 'web') {
      return true;
    }
  } catch {
    // ignore
  }
  return false;
}

async function blobToBase64(blob: Blob): Promise<string> {
  if (typeof FileReader !== 'undefined') {
    return new Promise((resolve, reject) => {
      try {
        const reader = new FileReader();
        reader.onloadend = () => {
          const result = typeof reader.result === 'string' ? reader.result : '';
          const commaIdx = result.indexOf(',');
          resolve(commaIdx >= 0 ? result.slice(commaIdx + 1) : result);
        };
        reader.onerror = () => reject(reader.error || new Error('Failed to encode file'));
        reader.readAsDataURL(blob);
      } catch (err) {
        reject(err);
      }
    });
  }
  const bytes = new Uint8Array(await blob.arrayBuffer());
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

async function tryCapacitorNativeFileShare(
  blob: Blob,
  filename: string
): Promise<boolean> {
  if (typeof window === 'undefined') return false;
  const plugins = (window as any).Capacitor?.Plugins;
  const filesystem = plugins?.Filesystem;
  const share = plugins?.Share;
  if (!filesystem?.writeFile || !share?.share) {
    return false;
  }
  try {
    const safeName = filename.replace(/[^a-zA-Z0-9._-]+/g, '_');
    const base64Data = await blobToBase64(blob);
    const writeRes = await filesystem.writeFile({
      path: `exports/${Date.now()}_${safeName}`,
      data: base64Data,
      directory: 'CACHE',
      recursive: true,
    });
    const uri = writeRes?.uri;
    if (!uri) return false;
    await share.share({
      title: filename,
      url: uri,
      dialogTitle: `Export ${filename}`,
    });
    return true;
  } catch {
    return false;
  }
}

export async function triggerSafeFileDownload(options: {
  content: Blob | string;
  filename: string;
  mimeType: string;
  plainTextFallback?: string;
  triggerNotification?: (msg: string) => void;
}): Promise<'downloaded' | 'shared' | 'copied' | 'failed'> {
  const { content, filename, mimeType, plainTextFallback, triggerNotification } = options;
  const blob = content instanceof Blob ? content : new Blob([content], { type: mimeType });
  const isCapacitorNative = isCapacitorNativeRuntime();

  // 1. Native Android/iOS Capacitor WebView path (never rely on broken <a download> blobs)
  if (isCapacitorNative) {
    const sharedViaCapPlugins = await tryCapacitorNativeFileShare(blob, filename);
    if (sharedViaCapPlugins) {
      triggerNotification?.(`Exported ${filename} via native share sheet.`);
      return 'shared';
    }

    if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
      try {
        const file = new File([blob], filename, { type: mimeType });
        const canShareFiles = (navigator as any).canShare?.({ files: [file] });
        if (canShareFiles) {
          await navigator.share({ title: filename, files: [file] });
          triggerNotification?.(`Shared ${filename} via native share sheet.`);
          return 'shared';
        }
      } catch {
        // fall through to text share / clipboard fallback
      }
    }

    const textBody =
      plainTextFallback ?? (typeof content === 'string' ? content : undefined);
    if (typeof navigator !== 'undefined') {
      if (textBody && typeof navigator.share === 'function') {
        try {
          await navigator.share({ title: filename, text: textBody });
          triggerNotification?.(`Shared ${filename} report data.`);
          return 'shared';
        } catch {
          // fall through to clipboard
        }
      }
      if (textBody && navigator.clipboard?.writeText) {
        try {
          await navigator.clipboard.writeText(textBody);
          triggerNotification?.(`Copied ${filename} contents to clipboard.`);
          return 'copied';
        } catch {
          // ignore
        }
      }
    }

    triggerNotification?.('Unable to open native export sheet on this device.');
    return 'failed';
  }

  // 2. Standard desktop/mobile browser Blob anchor download
  if (typeof document !== 'undefined' && typeof URL !== 'undefined' && typeof URL.createObjectURL === 'function') {
    try {
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = filename;
      link.style.display = 'none';
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      setTimeout(() => {
        try {
          URL.revokeObjectURL(url);
        } catch {
          // ignore
        }
      }, 1500);
      triggerNotification?.(`${filename} exported successfully.`);
      return 'downloaded';
    } catch {
      // fall through to share/clipboard fallback
    }
  }

  // 3. Fallback for restrictive sandbox WebViews: share text or copy CSV/JSON to clipboard
  if (typeof navigator !== 'undefined') {
    const textBody =
      plainTextFallback ?? (typeof content === 'string' ? content : undefined);
    if (textBody && typeof navigator.share === 'function') {
      try {
        await navigator.share({ title: filename, text: textBody });
        triggerNotification?.(`Shared ${filename} report summary.`);
        return 'shared';
      } catch {
        // user cancelled or unsupported
      }
    }
    if (textBody && navigator.clipboard?.writeText) {
      try {
        await navigator.clipboard.writeText(textBody);
        triggerNotification?.(`Copied ${filename} contents to clipboard.`);
        return 'copied';
      } catch {
        // ignore clipboard error
      }
    }
  }

  triggerNotification?.('Export could not be downloaded in this environment.');
  return 'failed';
}

export function triggerReportPrint(
  triggerNotification?: (msg: string) => void,
  nativePdfFallback?: () => void | Promise<void>
): void {
  if (isCapacitorNativeRuntime() && nativePdfFallback) {
    void nativePdfFallback();
    return;
  }
  if (typeof window === 'undefined' || typeof window.print !== 'function') {
    if (nativePdfFallback) {
      void nativePdfFallback();
      return;
    }
    triggerNotification?.('Print is not supported in this environment.');
    return;
  }
  try {
    window.print();
  } catch {
    if (nativePdfFallback) {
      void nativePdfFallback();
      return;
    }
    triggerNotification?.('Unable to open print dialog in this WebView.');
  }
}

export async function triggerSafeRemoteFileDownload(options: {
  url: string;
  filename: string;
  mimeType?: string;
  triggerNotification?: (msg: string) => void;
}): Promise<'downloaded' | 'shared' | 'copied' | 'failed'> {
  const { url, filename, mimeType = 'application/octet-stream', triggerNotification } = options;
  const cleanUrl = String(url || '').trim();
  if (!cleanUrl) {
    triggerNotification?.('No downloadable file URL available.');
    return 'failed';
  }

  const isCapacitorNative =
    typeof window !== 'undefined' &&
    Boolean((window as any).Capacitor?.isNativePlatform?.());

  // Fetch into a Blob when CORS allows so native share sheets receive the real file and desktop saves with filename
  try {
    if (typeof fetch === 'function') {
      const response = await fetch(cleanUrl, { mode: 'cors' });
      if (response.ok) {
        const blob = await response.blob();
        return triggerSafeFileDownload({
          content: blob,
          filename,
          mimeType: blob.type || mimeType,
          plainTextFallback: cleanUrl,
          triggerNotification,
        });
      }
    }
  } catch {
    // CORS or offline — fall through to native share URL or direct anchor fallback
  }

  if (isCapacitorNative && typeof navigator !== 'undefined') {
    if (typeof navigator.share === 'function') {
      try {
        await navigator.share({ title: filename, url: cleanUrl });
        triggerNotification?.(`Opened share sheet for ${filename}.`);
        return 'shared';
      } catch {
        // user cancelled or share failed — try clipboard fallback
      }
    }
    if (navigator.clipboard?.writeText) {
      try {
        await navigator.clipboard.writeText(cleanUrl);
        triggerNotification?.(`Copied direct link for ${filename} to clipboard.`);
        return 'copied';
      } catch {
        // ignore
      }
    }
  }

  if (!isCapacitorNative && typeof document !== 'undefined') {
    try {
      const link = document.createElement('a');
      link.href = cleanUrl;
      link.download = filename;
      link.rel = 'noopener noreferrer';
      link.style.display = 'none';
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      triggerNotification?.(`Downloading ${filename}...`);
      return 'downloaded';
    } catch {
      // ignore
    }
  }

  triggerNotification?.('Unable to download file in this environment.');
  return 'failed';
}

export async function openSafeExternalUrl(
  rawUrl: string,
  options?: {
    target?: string;
    features?: string;
    triggerNotification?: (msg: string) => void;
    label?: string;
  }
): Promise<'opened' | 'copied' | 'blocked'> {
  const cleanUrl = String(rawUrl || '').trim();
  const triggerNotification = options?.triggerNotification;
  if (!cleanUrl || !/^https?:\/\//i.test(cleanUrl)) {
    triggerNotification?.('Invalid or unavailable external link.');
    return 'blocked';
  }

  // 1. Native Android/iOS Capacitor Browser plugin (never relies on blocked window.open popups)
  if (isCapacitorNativeRuntime()) {
    try {
      const browserPlugin = (window as any)?.Capacitor?.Plugins?.Browser;
      if (browserPlugin && typeof browserPlugin.open === 'function') {
        await browserPlugin.open({ url: cleanUrl });
        return 'opened';
      }
    } catch {
      // fall through
    }
  }

  // 2. Standard browser window.open guarded against null return / iframe blockers
  if (typeof window !== 'undefined' && typeof window.open === 'function') {
    try {
      const win = window.open(
        cleanUrl,
        options?.target || '_blank',
        options?.features || 'noopener,noreferrer'
      );
      if (win && !win.closed) {
        return 'opened';
      }
    } catch {
      // fall through
    }
  }

  // 3. Programmatic anchor click fallback (bypassed popup blockers in many embedded WebViews)
  if (!isCapacitorNativeRuntime() && typeof document !== 'undefined') {
    try {
      const a = document.createElement('a');
      a.href = cleanUrl;
      a.target = '_blank';
      a.rel = 'noopener noreferrer';
      a.style.display = 'none';
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      return 'opened';
    } catch {
      // fall through
    }
  }

  // 4. Last-resort clipboard copy fallback with clear feedback
  if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(cleanUrl);
      triggerNotification?.(
        `Popup blocked in WebView — copied ${options?.label || 'link'} to clipboard.`
      );
      return 'copied';
    } catch {
      // ignore
    }
  }

  triggerNotification?.(
    `Unable to open ${options?.label || 'external link'} in this WebView.`
  );
  return 'blocked';
}

export function formatExportAmount(amount: number, currency: string): string {
  return formatCurrency(amount, normalizeCurrencyCode(currency));
}
