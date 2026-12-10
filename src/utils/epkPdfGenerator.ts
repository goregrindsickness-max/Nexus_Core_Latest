import { jsPDF } from 'jspdf';
import { Band, Show, TechRiderSpecs } from '../types';
import { normalizeTechRiderSpecs } from '../components/portals/Band/TechRiderEditor';
import { getNormalizedShowDate, isShowSettled } from '../components/portals/Band/showsPipelineUtils';

export interface EpkReleaseItem {
  id?: string;
  title: string;
  type?: string;
  release_date?: string;
  releaseDate?: string;
  year?: string | number;
  label?: string;
  catalog_id?: string;
  catalogId?: string;
}

export interface EpkPdfInput {
  band: Partial<Band> & {
    band_name?: string;
    name?: string;
    homebase?: string;
    spotify_url?: string;
    bandcamp_url?: string;
    lineup?: any;
  };
  releases?: EpkReleaseItem[];
  shows?: Show[];
}

export function hasStructuredTechRider(raw: any): boolean {
  const specs = normalizeTechRiderSpecs(raw);
  return Boolean(
    specs.inputList.length > 0 ||
      specs.stagePlotNotes.trim() ||
      specs.backlineRequirements.trim() ||
      specs.merchTableNeeds.trim() ||
      specs.hospitalityLodgingSpecs.trim()
  );
}

async function tryLoadImageAsDataUrl(url?: string): Promise<string | null> {
  if (!url || typeof window === 'undefined' || typeof Image === 'undefined' || typeof document === 'undefined') {
    return null;
  }
  const cleanUrl = String(url).trim();
  if (!cleanUrl) return null;
  if (cleanUrl.startsWith('data:image/')) return cleanUrl;

  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    const timer = window.setTimeout(() => resolve(null), 1800);
    img.onload = () => {
      window.clearTimeout(timer);
      try {
        const canvas = document.createElement('canvas');
        const maxDim = 256;
        const scale = Math.min(1, maxDim / Math.max(img.width || 1, img.height || 1));
        canvas.width = Math.max(1, Math.round((img.width || 128) * scale));
        canvas.height = Math.max(1, Math.round((img.height || 128) * scale));
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve(null);
          return;
        }
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        resolve(canvas.toDataURL('image/png'));
      } catch {
        resolve(null);
      }
    };
    img.onerror = () => {
      window.clearTimeout(timer);
      resolve(null);
    };
    img.src = cleanUrl;
  });
}

function parseLineupForPdf(rawLineup: any): Array<{ name: string; role: string }> {
  if (!rawLineup) return [];
  let list: any[] = [];
  if (Array.isArray(rawLineup)) {
    list = rawLineup;
  } else if (typeof rawLineup === 'string') {
    try {
      const parsed = JSON.parse(rawLineup);
      if (Array.isArray(parsed)) list = parsed;
    } catch {
      list = rawLineup
        .split(/[,;\n]+/)
        .map((entry) => entry.trim())
        .filter(Boolean)
        .map((entry) => ({ name: entry, role: 'Member' }));
    }
  }
  return list
    .map((m) => ({
      name: String(m?.name || m?.member || '').trim(),
      role: String(m?.role || m?.instrument || 'Member').trim(),
    }))
    .filter((m) => m.name.length > 0);
}

export async function buildEpkDocument({ band, releases = [], shows = [] }: EpkPdfInput): Promise<{
  doc: jsPDF;
  filename: string;
}> {
  const doc = new jsPDF({
    orientation: 'portrait',
    unit: 'pt',
    format: 'letter',
  });

  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const margin = 40;
  const contentWidth = pageWidth - margin * 2;
  let y = margin;

  const paintDarkCanvas = () => {
    doc.setFillColor(9, 9, 11); // #09090b
    doc.rect(0, 0, pageWidth, pageHeight, 'F');
    // Subtle top accent bar
    doc.setFillColor(168, 85, 247); // #A855F7
    doc.rect(0, 0, pageWidth * 0.65, 3, 'F');
    doc.setFillColor(0, 255, 204); // #00ffcc
    doc.rect(pageWidth * 0.65, 0, pageWidth * 0.35, 3, 'F');
  };

  const paintFooter = (pageNum: number) => {
    doc.setFont('courier', 'normal');
    doc.setFontSize(8);
    doc.setTextColor(113, 113, 122);
    const bandLabel = (band.band_name || band.name || 'ARTIST').toUpperCase();
    doc.text(`NEXUS CORE // ELECTRONIC PRESS KIT — ${bandLabel}`, margin, pageHeight - 20);
    doc.text(`PAGE ${pageNum}`, pageWidth - margin, pageHeight - 20, { align: 'right' });
  };

  paintDarkCanvas();

  let pageNumber = 1;
  const ensureSpace = (needed: number) => {
    if (y + needed > pageHeight - 44) {
      paintFooter(pageNumber);
      doc.addPage();
      pageNumber += 1;
      paintDarkCanvas();
      y = margin + 4;
    }
  };

  const drawSectionHeader = (title: string, accent: 'cyan' | 'purple' | 'crimson' = 'cyan') => {
    ensureSpace(34);
    y += 8;
    doc.setFillColor(24, 24, 27); // #18181b
    doc.setDrawColor(39, 39, 42);
    doc.roundedRect(margin, y, contentWidth, 22, 4, 4, 'FD');

    if (accent === 'purple') doc.setFillColor(168, 85, 247);
    else if (accent === 'crimson') doc.setFillColor(225, 29, 72);
    else doc.setFillColor(0, 255, 204);
    doc.rect(margin, y, 4, 22, 'F');

    doc.setFont('courier', 'bold');
    doc.setFontSize(10);
    doc.setTextColor(244, 244, 245);
    doc.text(title.toUpperCase(), margin + 12, y + 14.5);
    y += 30;
  };

  const drawWrappedText = (text: string, fontSize = 9.5, color: [number, number, number] = [212, 212, 216], xOffset = 0, maxWidth = contentWidth) => {
    const clean = String(text || '').trim();
    if (!clean) return;
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(fontSize);
    doc.setTextColor(color[0], color[1], color[2]);
    const lines: string[] = doc.splitTextToSize(clean, maxWidth);
    for (const line of lines) {
      ensureSpace(fontSize + 5);
      doc.text(line, margin + xOffset, y);
      y += fontSize + 4;
    }
  };

  const bandTitle = String(band.band_name || band.name || 'Artist Profile').trim();
  const locationParts = [band.city, band.state_province, band.country].filter(Boolean);
  const locationLabel = locationParts.length > 0 ? locationParts.join(', ') : (band.homebase || 'Independent Touring Roster');
  const genresList = Array.isArray(band.micro_genres) && band.micro_genres.length > 0
    ? band.micro_genres.join('  /  ')
    : (band.genre || 'Heavy / Underground');

  // Masthead Card
  const logoDataUrl = await tryLoadImageAsDataUrl(band.logo_url);
  const mastheadHeight = 104;
  doc.setFillColor(18, 18, 22); // #121216
  doc.setDrawColor(63, 63, 70);
  doc.roundedRect(margin, y, contentWidth, mastheadHeight, 6, 6, 'FD');

  let textStartX = margin + 16;
  if (logoDataUrl) {
    try {
      doc.setFillColor(9, 9, 11);
      doc.roundedRect(margin + 12, y + 12, 80, 80, 4, 4, 'F');
      doc.addImage(logoDataUrl, 'PNG', margin + 12, y + 12, 80, 80);
      textStartX = margin + 106;
    } catch {
      textStartX = margin + 16;
    }
  }

  doc.setFont('courier', 'bold');
  doc.setFontSize(8.5);
  doc.setTextColor(0, 255, 204);
  const headerTag = band.is_verified ? 'OFFICIAL ELECTRONIC PRESS KIT  //  VERIFIED ARTIST' : 'ELECTRONIC PRESS KIT  //  ARTIST ROSTER';
  doc.text(headerTag, textStartX, y + 22);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(20);
  doc.setTextColor(255, 255, 255);
  doc.text(bandTitle.toUpperCase(), textStartX, y + 44, { maxWidth: contentWidth - (textStartX - margin) - 14 });

  doc.setFont('courier', 'normal');
  doc.setFontSize(9);
  doc.setTextColor(161, 161, 170);
  const metaLine = `${locationLabel}${band.founded_year ? `  •  EST. ${band.founded_year}` : ''}${band.record_label ? `  •  ${band.record_label}` : ''}`;
  doc.text(metaLine, textStartX, y + 62, { maxWidth: contentWidth - (textStartX - margin) - 14 });

  doc.setFont('courier', 'bold');
  doc.setFontSize(8.5);
  doc.setTextColor(168, 85, 247);
  doc.text(genresList.toUpperCase(), textStartX, y + 78, { maxWidth: contentWidth - (textStartX - margin) - 14 });

  if (band.custom_slug) {
    doc.setFont('courier', 'normal');
    doc.setFontSize(8);
    doc.setTextColor(113, 113, 122);
    doc.text(`@${String(band.custom_slug).replace(/^@+/, '')}`, textStartX, y + 92);
  }

  y += mastheadHeight + 12;

  // Booking Contact & Links Grid
  const contactRows: Array<[string, string]> = [
    ['BOOKING EMAIL', band.booking_email || 'Not Listed'],
    ['BOOKING PHONE', band.booking_phone || 'Not Listed'],
    ['TOURING RIG', band.tour_vehicle || 'Van + Trailer'],
    ['SPOTIFY', (band as any).spotify_url || band.spotify || '—'],
    ['BANDCAMP', (band as any).bandcamp_url || band.bandcamp || '—'],
    ['YOUTUBE / VIDEO', band.featured_youtube_url || '—'],
    ['METAL-ARCHIVES', band.metal_archives_url || '—'],
    ['STREAMING / WEB', band.streaming_url || band.website || '—'],
  ].filter(([, val]) => val && val !== '—') as Array<[string, string]>;

  if (contactRows.length > 0) {
    const gridRows = Math.ceil(contactRows.length / 2);
    const boxHeight = gridRows * 26 + 14;
    ensureSpace(boxHeight);
    doc.setFillColor(18, 18, 22);
    doc.setDrawColor(39, 39, 42);
    doc.roundedRect(margin, y, contentWidth, boxHeight, 5, 5, 'FD');

    const halfWidth = (contentWidth - 28) / 2;
    contactRows.forEach(([label, value], idx) => {
      const col = idx % 2;
      const row = Math.floor(idx / 2);
      const cx = margin + 12 + col * (halfWidth + 8);
      const cy = y + 16 + row * 26;
      doc.setFont('courier', 'bold');
      doc.setFontSize(7.5);
      doc.setTextColor(113, 113, 122);
      doc.text(label, cx, cy);

      doc.setFont('helvetica', 'normal');
      doc.setFontSize(8.5);
      doc.setTextColor(228, 228, 231);
      doc.text(String(value).slice(0, 52), cx, cy + 11, { maxWidth: halfWidth });
    });
    y += boxHeight + 10;
  }

  // Biography & Lineup
  const bioText = String(band.bio || '').trim();
  const lineup = parseLineupForPdf(band.lineup);
  if (bioText || lineup.length > 0) {
    drawSectionHeader('Biography & Touring Lineup', 'purple');
    if (bioText) {
      drawWrappedText(bioText, 9.5, [228, 228, 231]);
      y += 4;
    }
    if (lineup.length > 0) {
      ensureSpace(22);
      doc.setFont('courier', 'bold');
      doc.setFontSize(8.5);
      doc.setTextColor(0, 255, 204);
      doc.text('CURRENT LINEUP:', margin, y);
      y += 13;
      const lineupLine = lineup.map((m) => `${m.name} (${m.role})`).join('   •   ');
      drawWrappedText(lineupLine, 9, [212, 212, 216]);
    }
  }

  // Structured Tech & Hospitality Rider
  const rider: TechRiderSpecs = normalizeTechRiderSpecs(band.tech_rider_json);
  const hasRiderData = hasStructuredTechRider(rider) || Boolean(band.tech_rider_url);
  if (hasRiderData) {
    drawSectionHeader('Technical & Hospitality Rider', 'cyan');

    if (band.tech_rider_url) {
      doc.setFont('courier', 'bold');
      doc.setFontSize(8);
      doc.setTextColor(168, 85, 247);
      doc.text(`EXTERNAL RIDER PACKET: ${band.tech_rider_url}`, margin, y, { maxWidth: contentWidth });
      y += 14;
    }

    const specBlocks: Array<[string, string]> = [
      ['STAGE PLOT & RISER NOTES', rider.stagePlotNotes],
      ['BACKLINE & MONITOR REQUIREMENTS', rider.backlineRequirements],
      ['MERCH TABLE & POWER NEEDS', rider.merchTableNeeds],
      ['HOSPITALITY & LODGING SPECS', rider.hospitalityLodgingSpecs],
    ];

    for (const [label, body] of specBlocks) {
      if (!body.trim()) continue;
      ensureSpace(32);
      doc.setFont('courier', 'bold');
      doc.setFontSize(8);
      doc.setTextColor(0, 255, 204);
      doc.text(label, margin, y);
      y += 12;
      drawWrappedText(body, 9, [228, 228, 231]);
      y += 4;
    }

    if (rider.inputList.length > 0) {
      ensureSpace(40);
      doc.setFont('courier', 'bold');
      doc.setFontSize(8.5);
      doc.setTextColor(244, 244, 245);
      doc.text(`INPUT PATCH LIST (${rider.inputList.length} CHANNELS)`, margin, y);
      y += 10;

      // Table Header
      doc.setFillColor(24, 24, 27);
      doc.rect(margin, y, contentWidth, 18, 'F');
      doc.setFont('courier', 'bold');
      doc.setFontSize(7.5);
      doc.setTextColor(161, 161, 170);
      doc.text('CH', margin + 8, y + 12);
      doc.text('INSTRUMENT / SOURCE', margin + 62, y + 12);
      doc.text('MIC / DI', margin + 225, y + 12);
      doc.text('STAND / NOTES', margin + 355, y + 12);
      y += 18;

      rider.inputList.forEach((ch, idx) => {
        ensureSpace(18);
        doc.setFillColor(idx % 2 === 0 ? 12 : 18, idx % 2 === 0 ? 12 : 18, idx % 2 === 0 ? 15 : 22);
        doc.rect(margin, y, contentWidth, 17, 'F');
        doc.setFont('courier', 'bold');
        doc.setFontSize(8);
        doc.setTextColor(0, 255, 204);
        doc.text(String(ch.channel || `CH ${idx + 1}`).slice(0, 8), margin + 8, y + 11.5);

        doc.setFont('helvetica', 'normal');
        doc.setTextColor(244, 244, 245);
        doc.text(String(ch.instrument || '—').slice(0, 30), margin + 62, y + 11.5);
        doc.text(String(ch.micOrDi || '—').slice(0, 24), margin + 225, y + 11.5);
        doc.setTextColor(161, 161, 170);
        doc.text(String(ch.standOrNotes || '—').slice(0, 32), margin + 355, y + 11.5);
        y += 17;
      });
      y += 8;
    }
  }

  // Discography Section
  const validReleases = (releases || []).filter((r) => r && r.title);
  if (validReleases.length > 0) {
    drawSectionHeader(`Official Discography (${validReleases.length})`, 'purple');

    const sortedReleases = [...validReleases].sort((a, b) => {
      const ya = String(a.year || a.release_date || a.releaseDate || '0000');
      const yb = String(b.year || b.release_date || b.releaseDate || '0000');
      return yb.localeCompare(ya);
    });

    doc.setFillColor(24, 24, 27);
    doc.rect(margin, y, contentWidth, 18, 'F');
    doc.setFont('courier', 'bold');
    doc.setFontSize(7.5);
    doc.setTextColor(161, 161, 170);
    doc.text('YEAR', margin + 8, y + 12);
    doc.text('RELEASE TITLE', margin + 60, y + 12);
    doc.text('FORMAT', margin + 310, y + 12);
    doc.text('LABEL', margin + 390, y + 12);
    y += 18;

    sortedReleases.slice(0, 25).forEach((rel, idx) => {
      ensureSpace(18);
      const yearStr = rel.year
        ? String(rel.year)
        : (rel.release_date || rel.releaseDate ? String(rel.release_date || rel.releaseDate).slice(0, 4) : '—');
      doc.setFillColor(idx % 2 === 0 ? 12 : 18, idx % 2 === 0 ? 12 : 18, idx % 2 === 0 ? 15 : 22);
      doc.rect(margin, y, contentWidth, 17, 'F');

      doc.setFont('courier', 'bold');
      doc.setFontSize(8);
      doc.setTextColor(168, 85, 247);
      doc.text(yearStr.slice(0, 6), margin + 8, y + 11.5);

      doc.setFont('helvetica', 'bold');
      doc.setTextColor(244, 244, 245);
      doc.text(String(rel.title || '').slice(0, 44), margin + 60, y + 11.5);

      doc.setFont('courier', 'normal');
      doc.setTextColor(161, 161, 170);
      doc.text(String(rel.type || 'Album').slice(0, 14), margin + 310, y + 11.5);
      doc.text(String(rel.label || 'Independent').slice(0, 26), margin + 390, y + 11.5);
      y += 17;
    });

    if (sortedReleases.length > 25) {
      y += 4;
      doc.setFont('courier', 'normal');
      doc.setFontSize(8);
      doc.setTextColor(113, 113, 122);
      doc.text(`+ ${sortedReleases.length - 25} additional archival releases on Nexus Core`, margin, y);
      y += 12;
    } else {
      y += 6;
    }
  }

  // Verified Show History
  const verifiedHistory = (shows || [])
    .filter((s) => isShowSettled(s))
    .sort((a, b) => {
      const da = getNormalizedShowDate(a) || '';
      const db = getNormalizedShowDate(b) || '';
      return db.localeCompare(da);
    });

  if (verifiedHistory.length > 0) {
    drawSectionHeader(`Verified Show History (${verifiedHistory.length})`, 'crimson');

    doc.setFillColor(24, 24, 27);
    doc.rect(margin, y, contentWidth, 18, 'F');
    doc.setFont('courier', 'bold');
    doc.setFontSize(7.5);
    doc.setTextColor(161, 161, 170);
    doc.text('DATE', margin + 8, y + 12);
    doc.text('VENUE / EVENT', margin + 90, y + 12);
    doc.text('LOCATION', margin + 305, y + 12);
    doc.text('BILLING', margin + 455, y + 12);
    y += 18;

    verifiedHistory.slice(0, 25).forEach((show, idx) => {
      ensureSpace(18);
      const dateStr = getNormalizedShowDate(show) || String(show.date || 'TBA').slice(0, 10);
      const venueStr = String(show.venue_name || show.venue || show.name || 'Venue').trim();
      const locStr = [show.city, show.state_province].filter(Boolean).join(', ') || show.country || '—';
      const billingStr = String(show.show_type || (show.festival_name ? 'festival' : 'show')).toUpperCase();

      doc.setFillColor(idx % 2 === 0 ? 12 : 18, idx % 2 === 0 ? 12 : 18, idx % 2 === 0 ? 15 : 22);
      doc.rect(margin, y, contentWidth, 17, 'F');

      doc.setFont('courier', 'bold');
      doc.setFontSize(8);
      doc.setTextColor(225, 29, 72);
      doc.text(dateStr.slice(0, 10), margin + 8, y + 11.5);

      doc.setFont('helvetica', 'normal');
      doc.setTextColor(244, 244, 245);
      doc.text(venueStr.slice(0, 38), margin + 90, y + 11.5);

      doc.setTextColor(161, 161, 170);
      doc.text(locStr.slice(0, 24), margin + 305, y + 11.5);
      doc.setFont('courier', 'normal');
      doc.text(billingStr.slice(0, 12), margin + 455, y + 11.5);
      y += 17;
    });

    if (verifiedHistory.length > 25) {
      y += 4;
      doc.setFont('courier', 'normal');
      doc.setFontSize(8);
      doc.setTextColor(113, 113, 122);
      doc.text(`+ ${verifiedHistory.length - 25} earlier completed dates archived`, margin, y);
      y += 12;
    }
  }

  paintFooter(pageNumber);

  const safeSlug = bandTitle
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '') || 'artist';
  const filename = `${safeSlug}-epk-nexus-core.pdf`;

  return { doc, filename };
}

export async function generateBandEpkPdf(input: EpkPdfInput): Promise<{ filename: string; pageCount: number }> {
  const { doc, filename } = await buildEpkDocument(input);
  doc.save(filename);
  return {
    filename,
    pageCount: doc.getNumberOfPages(),
  };
}
