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

export async function triggerSafeFileDownload(options: {
  content: Blob | string;
  filename: string;
  mimeType: string;
  plainTextFallback?: string;
  triggerNotification?: (msg: string) => void;
}): Promise<'downloaded' | 'shared' | 'copied' | 'failed'> {
  const { content, filename, mimeType, plainTextFallback, triggerNotification } = options;
  const blob = content instanceof Blob ? content : new Blob([content], { type: mimeType });
  const isCapacitorNative =
    typeof window !== 'undefined' &&
    Boolean((window as any).Capacitor?.isNativePlatform?.());

  // On native mobile WebViews, try Web Share with File first when supported
  if (isCapacitorNative && typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
    try {
      const file = new File([blob], filename, { type: mimeType });
      const canShareFiles = (navigator as any).canShare?.({ files: [file] });
      if (canShareFiles) {
        await navigator.share({ title: filename, files: [file] });
        triggerNotification?.(`Shared ${filename} via native share sheet.`);
        return 'shared';
      }
    } catch {
      // fall through to standard Blob link / clipboard fallback
    }
  }

  // Standard browser Blob anchor download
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
      if (!isCapacitorNative) {
        triggerNotification?.(`${filename} exported successfully.`);
        return 'downloaded';
      }
    } catch {
      // fall through to share/clipboard fallback
    }
  }

  // Fallback for restrictive sandbox WebViews: share text or copy CSV/JSON to clipboard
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

export function triggerReportPrint(triggerNotification?: (msg: string) => void): void {
  if (typeof window === 'undefined' || typeof window.print !== 'function') {
    triggerNotification?.('Print is not supported in this environment.');
    return;
  }
  try {
    window.print();
  } catch {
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

export function formatExportAmount(amount: number, currency: string): string {
  return formatCurrency(amount, normalizeCurrencyCode(currency));
}
