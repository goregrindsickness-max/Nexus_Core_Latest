import React, { useState, useRef, useEffect } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { useNotificationStore } from '../../../store/useNotificationStore';
import {
  X,
  Search,
  Disc,
  Download,
  CheckSquare,
  Square,
  AlertCircle,
  RefreshCw,
  Clipboard,
  Sparkles,
  Music2,
  ExternalLink,
  ChevronDown,
  ChevronUp,
  Clock,
  Tag,
  Building,
  ListMusic,
  Camera,
  Image as ImageIcon,
  Upload,
  Trash2,
} from 'lucide-react';
import {
  scrapeMetalArchivesBand,
  MetalArchivesScrapeResult,
  parseDiscographyFromImageOrText,
} from '../../../services/metalArchivesScraper';
import { upsertReleasesBatchToDatabase, CatalogRelease } from '../../../services/releasesService';
import {
  communityBandManager,
  DiscographyRelease,
  resolveAuthenticReleaseYear,
  findMasterReleaseCover,
  deduplicateDiscography,
} from '../../../lib/communityBands';
import { ensureUUID } from '../../../services/schemaResilienceService';
import { useSessionStore } from '../../../store/useSessionStore';
import { resolveObsidianWorkspaceTheme } from '../../../utils/obsidianWorkspaceTheme';

interface MetalArchivesImportModalProps {
  isOpen: boolean;
  onClose: () => void;
  bandId: string;
  bandName?: string;
  deferDatabaseSync?: boolean;
  portalRole?: string;
  onImportSuccess?: (
    count: number,
    importedReleases?: DiscographyRelease[],
    resolvedBandName?: string
  ) => void;
}

export const MetalArchivesImportModal: React.FC<MetalArchivesImportModalProps> = ({
  isOpen,
  onClose,
  bandId,
  bandName = '',
  deferDatabaseSync = false,
  portalRole,
  onImportSuccess,
}) => {
  const sessionProfile = useSessionStore((s) => s.userProfile);
  const workspaceTheme = resolveObsidianWorkspaceTheme(
    portalRole || sessionProfile?.active_workspace || sessionProfile?.role || sessionProfile?.account_type,
    sessionProfile?.active_workspace
  );
  const [activeTab, setActiveTab] = useState<'search' | 'paste'>('search');
  const [selectedSource, setSelectedSource] = useState<'all' | 'google' | 'itunes' | 'metal-archives'>('all');
  const [queryUrl, setQueryUrl] = useState(
    bandName && !['nexus artist', 'artist'].includes(bandName.toLowerCase().trim()) ? bandName : ''
  );

  useEffect(() => {
    if (bandName && !['nexus artist', 'artist'].includes(bandName.toLowerCase().trim())) {
      setQueryUrl(bandName);
    }
  }, [bandName]);

  const [pastedText, setPastedText] = useState('');
  const [pastedImages, setPastedImages] = useState<string[]>([]);
  const [pasteAlbumTitle, setPasteAlbumTitle] = useState('');
  const [pasteAlbumYear, setPasteAlbumYear] = useState('');
  const [pasteAlbumType, setPasteAlbumType] = useState('Full-length');
  const [pasteAlbumLabel, setPasteAlbumLabel] = useState('');
  const [isDraggingImage, setIsDraggingImage] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [isLoading, setIsLoading] = useState(false);
  const [scrapeResult, setScrapeResult] = useState<MetalArchivesScrapeResult | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [selectedReleaseIds, setSelectedReleaseIds] = useState<Set<string>>(new Set());
  const [expandedReleaseIds, setExpandedReleaseIds] = useState<Set<string>>(new Set());

  const [filters, setFilters] = useState<Record<string, boolean>>({
    'Full-length': true,
    EP: true,
    Split: true,
    Single: true,
    Demo: true,
    Live: true,
  });

  const [isImporting, setIsImporting] = useState(false);

  const readFileAsDataUrl = (file: File): Promise<string> =>
    new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result || ''));
      reader.onerror = reject;
      reader.readAsDataURL(file);
    });

  const handleImageFilesAdded = async (files: FileList | File[]) => {
    const fileArr = Array.from(files).filter((f) => f.type.startsWith('image/'));
    if (fileArr.length === 0) return;

    setErrorMsg(null);
    const loadedUrls: string[] = [];
    for (const f of fileArr.slice(0, 5)) {
      try {
        const dataUrl = await readFileAsDataUrl(f);
        if (dataUrl) loadedUrls.push(dataUrl);
      } catch (_) {}
    }
    if (loadedUrls.length > 0) {
      setPastedImages((prev) => [...prev, ...loadedUrls].slice(0, 5));
      if (activeTab !== 'paste') setActiveTab('paste');
    }
  };

  // Global & modal-level clipboard paste handler for screenshots
  const handleClipboardPasteEvent = async (e: React.ClipboardEvent) => {
    const items = e.clipboardData?.items;
    if (!items) return;

    const imageFiles: File[] = [];
    for (let i = 0; i < items.length; i++) {
      const item = items[i];
      if (item.type.startsWith('image/')) {
        const file = item.getAsFile();
        if (file) imageFiles.push(file);
      }
    }

    if (imageFiles.length > 0) {
      e.preventDefault();
      await handleImageFilesAdded(imageFiles);
    }
  };

  const handleReadClipboardButton = async () => {
    setErrorMsg(null);
    try {
      if (navigator.clipboard && typeof navigator.clipboard.read === 'function') {
        const clipboardItems = await navigator.clipboard.read();
        const files: File[] = [];
        for (const item of clipboardItems) {
          const imgType = item.types.find((t) => t.startsWith('image/'));
          if (imgType) {
            const blob = await item.getType(imgType);
            files.push(new File([blob], `clipboard-${Date.now()}.png`, { type: imgType }));
          }
        }
        if (files.length > 0) {
          await handleImageFilesAdded(files);
          return;
        }
      }
      if (navigator.clipboard && typeof navigator.clipboard.readText === 'function') {
        const txt = await navigator.clipboard.readText();
        if (txt && txt.trim()) {
          setPastedText((prev) => (prev ? `${prev}\n${txt}` : txt));
          return;
        }
      }
      setErrorMsg('No screenshot found on clipboard. Press Ctrl+V / Cmd+V or tap "Upload Screenshot" to select an image.');
    } catch {
      setErrorMsg('Clipboard permission blocked by browser. Press Ctrl+V / Cmd+V directly or tap "Upload Screenshot" to choose your screenshot.');
    }
  };

  if (!isOpen) return null;

  const handleFetchScrape = async (
    e?: React.FormEvent,
    overrideSource?: 'all' | 'google' | 'itunes' | 'metal-archives'
  ) => {
    if (e) e.preventDefault();
    if (!queryUrl.trim()) {
      setErrorMsg('Please enter a band name or search query.');
      return;
    }

    const src = overrideSource || selectedSource;
    setIsLoading(true);
    setErrorMsg(null);
    try {
      const result = await scrapeMetalArchivesBand(queryUrl.trim(), undefined, src);

      if (!result.releases || result.releases.length === 0) {
        setErrorMsg(
          `No releases found for "${queryUrl.trim()}" on ${
            src === 'google'
              ? 'Google & Web'
              : src === 'itunes'
              ? 'Apple Music'
              : src === 'metal-archives'
              ? 'Metal-Archives / MusicBrainz'
              : 'all sources'
          }. Try switching to the "Screenshot / Image Paste" tab to scan a screenshot!`
        );
      } else {
        setScrapeResult(result);
        const initialSelected = new Set<string>();
        result.releases.forEach((rel) => {
          const type = rel.type || 'Full-length';
          if (filters[type] !== false) {
            initialSelected.add(rel.id);
          }
        });
        setSelectedReleaseIds(initialSelected);
      }
    } catch (err: any) {
      setErrorMsg(
        err?.message ||
          'Failed to fetch authentic discography. Please check band name or use Screenshot / Image Paste.'
      );
    } finally {
      setIsLoading(false);
    }
  };

  const handleParseScreenshotOrText = async () => {
    if (pastedImages.length === 0 && !pastedText.trim()) {
      setErrorMsg('Please paste or upload at least one screenshot image (or paste tracklist text).');
      return;
    }

    setIsLoading(true);
    setErrorMsg(null);
    try {
      const resolvedBand =
        queryUrl.trim() || (bandName && bandName !== 'Nexus Artist' ? bandName : 'Band');
      const parsed = await parseDiscographyFromImageOrText({
        images: pastedImages,
        rawText: pastedText,
        bandName: resolvedBand,
        defaultAlbumTitle: pasteAlbumTitle.trim() || undefined,
        defaultYear: pasteAlbumYear.trim() || undefined,
        defaultType: pasteAlbumType,
        defaultLabel: pasteAlbumLabel.trim() || undefined,
      });

      if (!parsed.releases || parsed.releases.length === 0) {
        setErrorMsg(
          'Could not detect tracks or album info. Make sure the screenshot clearly shows the tracklist or album details.'
        );
        return;
      }

      setScrapeResult(parsed);
      const allIds = new Set<string>(parsed.releases.map((r) => r.id));
      setSelectedReleaseIds(allIds);
      setExpandedReleaseIds(allIds);
    } catch (err: any) {
      setErrorMsg(err?.message || 'Failed to parse screenshot. Please try another crop or add an Album Title hint.');
    } finally {
      setIsLoading(false);
    }
  };

  const toggleFilter = (type: string) => {
    const nextFilters = { ...filters, [type]: !filters[type] };
    setFilters(nextFilters);

    if (scrapeResult) {
      const nextSelected = new Set<string>(selectedReleaseIds);
      scrapeResult.releases.forEach((rel) => {
        const rType = rel.type || 'Full-length';
        if (rType === type) {
          if (nextFilters[type]) {
            nextSelected.add(rel.id);
          } else {
            nextSelected.delete(rel.id);
          }
        }
      });
      setSelectedReleaseIds(nextSelected);
    }
  };

  const toggleSelectAll = () => {
    if (!scrapeResult) return;
    if (selectedReleaseIds.size === scrapeResult.releases.length) {
      setSelectedReleaseIds(new Set());
    } else {
      const allIds = new Set(scrapeResult.releases.map((r) => r.id));
      setSelectedReleaseIds(allIds);
    }
  };

  const toggleSelectRelease = (id: string, e?: React.MouseEvent) => {
    if (e) e.stopPropagation();
    const next = new Set(selectedReleaseIds);
    if (next.has(id)) {
      next.delete(id);
    } else {
      next.add(id);
    }
    setSelectedReleaseIds(next);
  };

  const toggleExpandRelease = (id: string, e?: React.MouseEvent) => {
    if (e) e.stopPropagation();
    const next = new Set(expandedReleaseIds);
    if (next.has(id)) {
      next.delete(id);
    } else {
      next.add(id);
    }
    setExpandedReleaseIds(next);
  };

  const toggleExpandAllTracks = () => {
    if (!scrapeResult) return;
    if (expandedReleaseIds.size === scrapeResult.releases.length) {
      setExpandedReleaseIds(new Set());
    } else {
      const allIds = new Set(scrapeResult.releases.map((r) => r.id));
      setExpandedReleaseIds(allIds);
    }
  };

  const calculateTotalDuration = (tracks?: any[]) => {
    if (!tracks || tracks.length === 0) return '0:00';
    let totalSec = 0;
    for (const t of tracks) {
      if (t.duration && t.duration.includes(':')) {
        const parts = t.duration.split(':').map((p: string) => parseInt(p) || 0);
        if (parts.length === 2) {
          totalSec += parts[0] * 60 + parts[1];
        } else if (parts.length === 3) {
          totalSec += parts[0] * 3600 + parts[1] * 60 + parts[2];
        }
      }
    }
    const mins = Math.floor(totalSec / 60);
    const secs = totalSec % 60;
    return `${mins}:${secs.toString().padStart(2, '0')}`;
  };

  const handleImportSelected = async () => {
    if (!scrapeResult || selectedReleaseIds.size === 0) return;

    setIsImporting(true);
    try {
      const effectiveBandName = (
        (bandName && !['nexus artist', 'artist'].includes(bandName.toLowerCase().trim())
          ? bandName
          : '') ||
        (scrapeResult.bandName &&
        !['nexus artist', 'artist'].includes(scrapeResult.bandName.toLowerCase().trim())
          ? scrapeResult.bandName
          : '') ||
        queryUrl.trim()
      ).trim();

      const releasesToImport = scrapeResult.releases
        .filter((r) => selectedReleaseIds.has(r.id))
        .map((r) => ({
          ...r,
          artist: effectiveBandName || (r as any).artist || '',
          band_name: effectiveBandName || (r as any).band_name || '',
          band: effectiveBandName || (r as any).band || '',
        }));

      const isPlaceholderBandId =
        !bandId ||
        bandId === 'band-1' ||
        bandId === 'b1' ||
        bandId === '9a9ffdd0-ac8c-4003-8735-7b7d5c354dda';

      const res =
        deferDatabaseSync || isPlaceholderBandId
          ? { success: true, error: undefined }
          : await upsertReleasesBatchToDatabase(releasesToImport, bandId);

      if (res.success) {
        const newReleases: DiscographyRelease[] = releasesToImport.map((r: any, idx: number) => {
          const cUrl =
            r.coverUrl ||
            r.coverImage ||
            r.cover_url ||
            r.cover_image ||
            r.image_url ||
            r.imageUrl ||
            r.artwork ||
            r.image ||
            findMasterReleaseCover(r.title, effectiveBandName || bandId) ||
            '';
          return {
            id: r.id || ensureUUID(`rel-${bandId || effectiveBandName}-${idx}-${Date.now()}`),
            title: r.title || 'Untitled Release',
            year: resolveAuthenticReleaseYear(r) || String(new Date().getFullYear()),
            type: (r.type?.toLowerCase() || 'album') as any,
            cover_url: cUrl,
            cover_image: cUrl,
            coverUrl: cUrl,
            coverImage: cUrl,
            image_url: cUrl,
            image: cUrl,
            artwork: cUrl,
            release_info: r.label || '',
            catalog_id: r.catalogId || '',
            label: r.label || '',
            tracks: (r.tracks || []).map((t: any, tIdx: number) => ({
              number: typeof t.number === 'number' ? t.number : parseInt(t.num) || tIdx + 1,
              title: t.title || `Track ${tIdx + 1}`,
              duration: t.duration || '3:30',
              lyrics: t.lyrics || undefined,
              previewUrl: t.previewUrl || t.preview_url || undefined,
            })),
          };
        });

        if (!deferDatabaseSync && !isPlaceholderBandId) {
          try {
            const matchedBand =
              communityBandManager.getById(bandId) ||
              (effectiveBandName ? communityBandManager.findByName(effectiveBandName) : null);
            if (matchedBand) {
              const existingDiscography = matchedBand.discography || [];
              const mergedDiscography = [...existingDiscography];

              for (const nr of newReleases) {
                const normTitle = nr.title.toLowerCase().trim();
                const existingIdx = mergedDiscography.findIndex(
                  (d) => d.title.toLowerCase().trim() === normTitle || (d.id && d.id === nr.id)
                );
                if (existingIdx >= 0) {
                  mergedDiscography[existingIdx] = {
                    ...mergedDiscography[existingIdx],
                    ...nr,
                    tracks:
                      nr.tracks &&
                      nr.tracks.length > 0 &&
                      nr.tracks.length >= (mergedDiscography[existingIdx].tracks?.length || 0)
                        ? nr.tracks
                        : mergedDiscography[existingIdx].tracks,
                  };
                } else {
                  mergedDiscography.push(nr);
                }
              }

              const deduplicatedFinal = deduplicateDiscography(
                mergedDiscography,
                effectiveBandName || bandId
              );

              communityBandManager.upsertCommunityBand({
                ...matchedBand,
                discography: deduplicatedFinal,
              });
            }
          } catch (commErr) {
            console.warn('[MetalArchivesImportModal] communityBandManager update notice:', commErr);
          }
        }

        if (typeof window !== 'undefined') {
          window.dispatchEvent(
            new CustomEvent('nexus_discography_imported', {
              detail: {
                bandId,
                bandName: effectiveBandName,
                releases: releasesToImport,
                discographyReleases: newReleases,
              },
            })
          );
        }
        useNotificationStore
          .getState()
          .showToast(`Successfully imported ${releasesToImport.length} real releases into your catalog!`, 'info');
        if (onImportSuccess) {
          onImportSuccess(releasesToImport.length, newReleases, effectiveBandName);
        }
        onClose();
      } else {
        setErrorMsg(res.error || 'Failed to upsert releases to database.');
      }
    } catch (err: any) {
      setErrorMsg(err?.message || 'Critical error during batch import.');
    } finally {
      setIsImporting(false);
    }
  };

  return (
    <div
      id="metal_archives_modal_backdrop"
      onPaste={handleClipboardPasteEvent}
      className="fixed inset-0 z-[2000050] flex items-center justify-center p-0 sm:p-4 bg-black/85 backdrop-blur-md"
    >
      <motion.div
        id="metal_archives_modal_dialog"
        initial={{ opacity: 0, scale: 0.97, y: 8 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        exit={{ opacity: 0, scale: 0.97, y: 8 }}
        transition={{ duration: 0.16 }}
        className="relative w-full max-w-4xl max-h-[100dvh] sm:max-h-[92vh] flex flex-col bg-[#070709] border border-zinc-800/90 rounded-none sm:rounded-2xl shadow-2xl overflow-hidden text-zinc-100"
      >
        {/* Header — Obsidian 2.0 */}
        <div
          id="metal_archives_modal_header"
          className="flex items-center justify-between px-4 sm:px-6 py-3.5 sm:py-4 border-b border-zinc-800/80 bg-[#0a0a0d] gap-3 shrink-0"
        >
          <div className="flex items-center gap-3 min-w-0">
            <div
              className={`w-9 h-9 rounded-xl border flex items-center justify-center shrink-0 ${workspaceTheme.bgSoft} ${workspaceTheme.border} ${workspaceTheme.text}`}
            >
              <Disc className="w-4 h-4 sm:w-5 sm:h-5" />
            </div>
            <div className="min-w-0">
              <h2 className="text-sm sm:text-base font-semibold tracking-tight text-zinc-100 truncate">
                Discography &amp; Metadata Importer
              </h2>
              <p className="text-xs text-zinc-400 truncate mt-0.5 hidden sm:block">
                Search music catalogs or paste a Metal-Archives tracklist screenshot to import releases
              </p>
            </div>
          </div>
          <button
            id="close_metal_archives_modal_btn"
            type="button"
            onClick={onClose}
            className="p-2 text-zinc-400 hover:text-zinc-100 bg-[#111116] hover:bg-zinc-900 border border-zinc-800/90 rounded-lg transition-colors cursor-pointer shrink-0"
            title="Close"
            aria-label="Close importer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Tab Controls */}
        <div
          id="metal_archives_tabs"
          role="tablist"
          aria-label="Discography import mode"
          className="flex items-center gap-1 border-b border-zinc-800/80 bg-[#0a0a0d] px-4 sm:px-6 shrink-0"
        >
          <button
            id="tab_search_url_btn"
            type="button"
            role="tab"
            aria-selected={activeTab === 'search'}
            onClick={() => setActiveTab('search')}
            className={`py-3 px-3.5 text-xs font-medium inline-flex items-center gap-2 border-b-2 transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
              activeTab === 'search'
                ? `${workspaceTheme.borderStrong} text-zinc-100`
                : 'border-transparent text-zinc-400 hover:text-zinc-200'
            }`}
          >
            <Search className="w-3.5 h-3.5" />
            <span>Search Live Metadata</span>
          </button>
          <button
            id="tab_direct_paste_btn"
            type="button"
            role="tab"
            aria-selected={activeTab === 'paste'}
            onClick={() => setActiveTab('paste')}
            className={`py-3 px-3.5 text-xs font-medium inline-flex items-center gap-2 border-b-2 transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
              activeTab === 'paste'
                ? `${workspaceTheme.borderStrong} text-zinc-100`
                : 'border-transparent text-zinc-400 hover:text-zinc-200'
            }`}
          >
            <Camera className="w-3.5 h-3.5" />
            <span>Screenshot / Image Paste</span>
            {pastedImages.length > 0 && (
              <span className={`font-mono tabular-nums text-[11px] ${workspaceTheme.text}`}>
                ({pastedImages.length})
              </span>
            )}
          </button>
        </div>

        {/* Content Body */}
        <div id="metal_archives_modal_body" className="flex-1 overflow-y-auto p-4 sm:p-6 space-y-5 bg-[#070709]">
          {activeTab === 'search' ? (
            <form
              id="metal_archives_search_form"
              onSubmit={(e) => handleFetchScrape(e)}
              className="space-y-4 p-4 rounded-xl bg-[#0d0d11] border border-zinc-800/80"
            >
              <div className="space-y-2">
                <label className="block text-xs font-medium text-zinc-300">
                  Metadata Source
                </label>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                  {(
                    [
                      { id: 'all' as const, label: 'All Sources' },
                      { id: 'google' as const, label: 'Google & Web' },
                      { id: 'itunes' as const, label: 'Apple Music' },
                      { id: 'metal-archives' as const, label: 'Metal Archives' },
                    ]
                  ).map((src) => {
                    const active = selectedSource === src.id;
                    return (
                      <button
                        key={src.id}
                        type="button"
                        onClick={() => {
                          setSelectedSource(src.id);
                          if (scrapeResult && queryUrl) handleFetchScrape(undefined, src.id);
                        }}
                        className={`px-3 py-2 rounded-lg text-xs font-medium border transition-colors cursor-pointer whitespace-nowrap ${
                          active
                            ? workspaceTheme.badge
                            : 'bg-[#111116] border-zinc-800/90 text-zinc-400 hover:text-zinc-200 hover:border-zinc-700'
                        }`}
                      >
                        {src.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="space-y-2">
                <label htmlFor="search_query_url_input" className="block text-xs font-medium text-zinc-300">
                  Band Name, Artist, or Catalog Link
                </label>
                <div className="flex flex-col sm:flex-row gap-2.5">
                  <div className="relative flex-1">
                    <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-zinc-500" />
                    <input
                      id="search_query_url_input"
                      type="text"
                      value={queryUrl}
                      onChange={(e) => setQueryUrl(e.target.value)}
                      placeholder="e.g., Aeon, Sanguisugabogg, Dying Fetus, PeelingFlesh..."
                      className={`w-full bg-[#111116] border border-zinc-800/90 rounded-lg pl-9 pr-3.5 py-2.5 text-sm text-zinc-100 placeholder-zinc-500 outline-none transition-colors ${workspaceTheme.focusBorder}`}
                    />
                  </div>
                  <button
                    id="fetch_scrape_submit_btn"
                    type="submit"
                    disabled={isLoading}
                    className={`px-4 py-2.5 disabled:opacity-45 font-semibold text-xs rounded-lg inline-flex items-center justify-center gap-2 transition-colors cursor-pointer shrink-0 whitespace-nowrap ${workspaceTheme.ctaSolid}`}
                  >
                    {isLoading ? (
                      <>
                        <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                        <span>Searching...</span>
                      </>
                    ) : (
                      <>
                        <Search className="w-3.5 h-3.5" />
                        <span>Search Discography</span>
                      </>
                    )}
                  </button>
                </div>
              </div>
            </form>
          ) : (
            /* Content-Aware Screenshot / Image & Smart Paste Section */
            <div id="metal_archives_paste_section" className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <label className="text-xs font-semibold text-zinc-200 flex items-center gap-1.5">
                    <Camera className={`w-3.5 h-3.5 ${workspaceTheme.text}`} />
                    <span>Screenshot &amp; Tracklist Scanner</span>
                  </label>
                  <p className="text-xs text-zinc-400 mt-0.5">
                    Paste (Ctrl+V) or upload a Metal-Archives album page, tracklist table, or back cover to extract tracks and durations.
                  </p>
                </div>
                <a
                  href="https://www.metal-archives.com"
                  target="_blank"
                  rel="noreferrer"
                  className={`text-xs hover:underline inline-flex items-center gap-1 shrink-0 ${workspaceTheme.text}`}
                >
                  <span>Open metal-archives.com</span>
                  <ExternalLink className="w-3 h-3" />
                </a>
              </div>

              {/* Screenshot Drop / Paste Zone */}
              <div
                onDragOver={(e) => {
                  e.preventDefault();
                  setIsDraggingImage(true);
                }}
                onDragLeave={() => setIsDraggingImage(false)}
                onDrop={async (e) => {
                  e.preventDefault();
                  setIsDraggingImage(false);
                  if (e.dataTransfer?.files?.length) {
                    await handleImageFilesAdded(e.dataTransfer.files);
                  }
                }}
                className={`relative rounded-xl border border-dashed p-4 sm:p-5 transition-colors ${
                  isDraggingImage
                    ? `${workspaceTheme.borderStrong} ${workspaceTheme.bgSoft}`
                    : pastedImages.length > 0
                    ? 'border-zinc-700 bg-[#0d0d11]'
                    : 'border-zinc-800 bg-[#0d0d11] hover:border-zinc-700'
                }`}
              >
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/*"
                  multiple
                  className="sr-only"
                  onChange={(e) => {
                    if (e.target.files?.length) {
                      handleImageFilesAdded(e.target.files);
                      e.target.value = '';
                    }
                  }}
                />

                {pastedImages.length === 0 ? (
                  <div className="flex flex-col items-center justify-center text-center py-3 space-y-3">
                    <div className="w-11 h-11 rounded-xl bg-[#111116] border border-zinc-800 flex items-center justify-center text-zinc-400">
                      <ImageIcon className="w-5 h-5" />
                    </div>
                    <div className="space-y-1">
                      <p className="text-xs sm:text-sm font-medium text-zinc-200">
                        Paste Screenshot (<kbd className="px-1.5 py-0.5 text-[11px] bg-[#111116] rounded border border-zinc-800 font-mono">Ctrl+V</kbd>) or Select Image
                      </p>
                      <p className="text-xs text-zinc-500 max-w-md">
                        Supports full album screenshots, cropped tracklist tables, or multi-album lists (up to 5 images).
                      </p>
                    </div>
                    <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
                      <button
                        type="button"
                        onClick={() => fileInputRef.current?.click()}
                        className={`px-3.5 py-2 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer transition-colors ${workspaceTheme.ctaSolid}`}
                      >
                        <Upload className="w-3.5 h-3.5" />
                        <span>Upload Screenshot(s)</span>
                      </button>
                      <button
                        type="button"
                        onClick={handleReadClipboardButton}
                        className="px-3.5 py-2 rounded-lg bg-[#111116] hover:bg-zinc-900 border border-zinc-800 text-zinc-200 text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer transition-colors"
                      >
                        <Clipboard className="w-3.5 h-3.5 text-zinc-400" />
                        <span>Paste from Clipboard</span>
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="space-y-3">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-medium text-zinc-200 inline-flex items-center gap-1.5 tabular-nums">
                        <Camera className={`w-3.5 h-3.5 ${workspaceTheme.text}`} />
                        <span>
                          {pastedImages.length} {pastedImages.length === 1 ? 'screenshot' : 'screenshots'} ready
                        </span>
                      </span>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => fileInputRef.current?.click()}
                          className="px-2.5 py-1 rounded-lg bg-[#111116] hover:bg-zinc-900 border border-zinc-800 text-zinc-200 text-xs font-medium inline-flex items-center gap-1 cursor-pointer transition-colors"
                        >
                          <Upload className="w-3 h-3" />
                          <span>Add More</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => setPastedImages([])}
                          className="px-2.5 py-1 rounded-lg bg-[#111116] hover:bg-rose-950/40 text-zinc-400 hover:text-rose-300 border border-zinc-800 text-xs font-medium inline-flex items-center gap-1 cursor-pointer transition-colors"
                        >
                          <Trash2 className="w-3 h-3" />
                          <span>Clear</span>
                        </button>
                      </div>
                    </div>

                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                      {pastedImages.map((imgUrl, idx) => (
                        <div
                          key={`pasted-shot-${idx}`}
                          className="relative group rounded-lg overflow-hidden border border-zinc-800 bg-black aspect-video flex items-center justify-center"
                        >
                          <img
                            src={imgUrl}
                            alt={`Screenshot ${idx + 1}`}
                            className="w-full h-full object-contain"
                          />
                          <button
                            type="button"
                            onClick={() =>
                              setPastedImages((prev) => prev.filter((_, i) => i !== idx))
                            }
                            className="absolute top-1.5 right-1.5 p-1 rounded-md bg-black/80 text-zinc-300 hover:text-rose-400 border border-zinc-700 cursor-pointer"
                            title="Remove screenshot"
                            aria-label={`Remove screenshot ${idx + 1}`}
                          >
                            <X className="w-3.5 h-3.5" />
                          </button>
                          <span className="absolute bottom-1.5 left-1.5 px-1.5 py-0.5 rounded bg-black/80 text-[11px] font-mono tabular-nums text-zinc-300">
                            #{idx + 1}
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>

              {/* Optional Context Hints */}
              <div className="grid grid-cols-1 sm:grid-cols-4 gap-3 p-4 rounded-xl bg-[#0d0d11] border border-zinc-800/80">
                <div className="sm:col-span-2 space-y-1">
                  <label className="block text-xs font-medium text-zinc-300">
                    Album Title Hint <span className="text-zinc-500 font-normal">(Optional)</span>
                  </label>
                  <input
                    type="text"
                    value={pasteAlbumTitle}
                    onChange={(e) => setPasteAlbumTitle(e.target.value)}
                    placeholder="e.g., Aeons Black (if cropped out)"
                    className={`w-full bg-[#111116] border border-zinc-800/90 rounded-lg px-3 py-2 text-xs text-zinc-100 placeholder-zinc-500 outline-none transition-colors ${workspaceTheme.focusBorder}`}
                  />
                </div>
                <div className="space-y-1">
                  <label className="block text-xs font-medium text-zinc-300">
                    Release Year
                  </label>
                  <input
                    type="text"
                    value={pasteAlbumYear}
                    onChange={(e) => setPasteAlbumYear(e.target.value)}
                    placeholder="e.g., 2012"
                    className={`w-full bg-[#111116] border border-zinc-800/90 rounded-lg px-3 py-2 text-xs font-mono tabular-nums text-zinc-100 placeholder-zinc-500 outline-none transition-colors ${workspaceTheme.focusBorder}`}
                  />
                </div>
                <div className="space-y-1">
                  <label className="block text-xs font-medium text-zinc-300">
                    Release Type
                  </label>
                  <select
                    value={pasteAlbumType}
                    onChange={(e) => setPasteAlbumType(e.target.value)}
                    className={`w-full bg-[#111116] border border-zinc-800/90 rounded-lg px-3 py-2 text-xs text-zinc-100 outline-none transition-colors ${workspaceTheme.focusBorder}`}
                  >
                    <option value="Full-length">Full-length Album</option>
                    <option value="EP">EP</option>
                    <option value="Demo">Demo</option>
                    <option value="Split">Split</option>
                    <option value="Single">Single</option>
                    <option value="Live">Live Album</option>
                  </select>
                </div>
              </div>

              {/* Optional Text Fallback Box */}
              <details className="group rounded-xl border border-zinc-800/80 bg-[#0d0d11] px-4 py-3">
                <summary className="text-xs font-medium text-zinc-300 hover:text-zinc-100 cursor-pointer flex items-center justify-between list-none">
                  <span>Or paste raw copied tracklist text (optional)</span>
                  <ChevronDown className="w-3.5 h-3.5 text-zinc-500 transition-transform group-open:rotate-180" />
                </summary>
                <div className="pt-3">
                  <textarea
                    id="metal_archives_raw_textarea"
                    rows={4}
                    value={pastedText}
                    onChange={(e) => setPastedText(e.target.value)}
                    placeholder={`Paste Metal-Archives tracklist text here (including multi-line rows)...`}
                    className={`w-full bg-[#111116] border border-zinc-800/90 rounded-lg p-3 text-xs font-mono text-zinc-100 placeholder-zinc-500 outline-none transition-colors ${workspaceTheme.focusBorder}`}
                  />
                </div>
              </details>

              <button
                id="parse_pasted_text_btn"
                type="button"
                disabled={isLoading || (pastedImages.length === 0 && !pastedText.trim())}
                onClick={handleParseScreenshotOrText}
                className={`w-full py-2.5 disabled:opacity-45 font-semibold text-xs sm:text-sm rounded-lg inline-flex items-center justify-center gap-2 transition-colors cursor-pointer ${workspaceTheme.ctaSolid}`}
              >
                {isLoading ? (
                  <>
                    <RefreshCw className="w-4 h-4 animate-spin" />
                    <span>Scanning &amp; Extracting Tracklist...</span>
                  </>
                ) : (
                  <>
                    <Sparkles className="w-4 h-4" />
                    <span>
                      {pastedImages.length > 0
                        ? `Extract Album Info from ${pastedImages.length} ${pastedImages.length === 1 ? 'Screenshot' : 'Screenshots'}`
                        : 'Parse Tracklist & Album Info'}
                    </span>
                  </>
                )}
              </button>
            </div>
          )}

          {/* Error Notice */}
          {errorMsg && (
            <div
              id="metal_archives_error_banner"
              className="p-3.5 bg-rose-950/30 border border-rose-500/40 rounded-xl flex items-start gap-2.5 text-rose-200 text-xs"
            >
              <AlertCircle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
              <div className="flex-1 leading-relaxed">{errorMsg}</div>
            </div>
          )}

          {/* Staged Preview Section */}
          {scrapeResult && scrapeResult.releases.length > 0 && (
            <div id="staged_preview_container" className="space-y-4 pt-1">
              <div className="flex flex-wrap items-center justify-between gap-4 p-4 bg-[#0d0d11] border border-zinc-800/80 rounded-xl">
                <div className="min-w-0">
                  <h3 className="text-base font-semibold text-zinc-100 truncate">
                    {scrapeResult.bandName}
                  </h3>
                  <p className="text-xs text-zinc-400 mt-0.5">
                    {[scrapeResult.genre, scrapeResult.country].filter(Boolean).join(' · ') || 'Catalog preview'}
                  </p>
                </div>
                <div className="flex items-center gap-4 shrink-0">
                  <div className="text-right">
                    <p className="text-[11px] text-zinc-500">Extracted</p>
                    <p className="text-sm font-semibold font-mono tabular-nums text-zinc-200">
                      {scrapeResult.releases.length}{' '}
                      {scrapeResult.releases.length === 1 ? 'release' : 'releases'}
                    </p>
                  </div>
                  <div className="h-7 w-px bg-zinc-800" />
                  <div className="text-right">
                    <p className="text-[11px] text-zinc-500">Selected</p>
                    <p className={`text-sm font-semibold font-mono tabular-nums ${workspaceTheme.text}`}>
                      {selectedReleaseIds.size} ready
                    </p>
                  </div>
                </div>
              </div>

              {/* Filter Controls */}
              <div className="space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-medium text-zinc-400">
                    Filter by release type
                  </span>
                  <button
                    id="toggle_all_tracks_preview_btn"
                    type="button"
                    onClick={toggleExpandAllTracks}
                    className="text-xs text-zinc-400 hover:text-zinc-100 inline-flex items-center gap-1.5 cursor-pointer transition-colors"
                  >
                    <ListMusic className="w-3.5 h-3.5 text-zinc-500" />
                    <span>
                      {expandedReleaseIds.size === scrapeResult.releases.length
                        ? 'Collapse Tracklists'
                        : 'Expand All Tracklists'}
                    </span>
                  </button>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {Object.keys(filters).map((type, typeIdx) => (
                    <button
                      key={`filter-type-${type}-${typeIdx}`}
                      type="button"
                      onClick={() => toggleFilter(type)}
                      className={`px-2.5 py-1 rounded-lg text-xs font-medium border transition-colors cursor-pointer whitespace-nowrap ${
                        filters[type]
                          ? workspaceTheme.badge
                          : 'bg-[#0d0d11] border-zinc-800/90 text-zinc-400 hover:text-zinc-200 hover:border-zinc-700'
                      }`}
                    >
                      {type}s
                    </button>
                  ))}
                </div>
              </div>

              {/* Release List / Table */}
              <div className="border border-zinc-800/80 rounded-xl overflow-hidden bg-[#0d0d11]">
                <div className="flex items-center justify-between px-4 py-2.5 bg-[#0a0a0d] border-b border-zinc-800/80 text-xs font-medium text-zinc-400">
                  <button
                    id="toggle_select_all_btn"
                    type="button"
                    onClick={toggleSelectAll}
                    className="inline-flex items-center gap-2 text-zinc-300 hover:text-zinc-100 transition-colors cursor-pointer"
                  >
                    {selectedReleaseIds.size === scrapeResult.releases.length ? (
                      <CheckSquare className={`w-4 h-4 ${workspaceTheme.text}`} />
                    ) : (
                      <Square className="w-4 h-4 text-zinc-500" />
                    )}
                    <span className="tabular-nums">Toggle All ({scrapeResult.releases.length})</span>
                  </button>
                  <span>Tracks &amp; Details</span>
                </div>

                <div className="divide-y divide-zinc-800/70 max-h-96 overflow-y-auto">
                  {scrapeResult.releases.map((rel: any, relIdx: number) => {
                    const isSelected = selectedReleaseIds.has(rel.id);
                    const isExpanded = expandedReleaseIds.has(rel.id);
                    const trackCount = rel.tracks?.length || 0;
                    const totalRuntime = calculateTotalDuration(rel.tracks);
                    const coverSrc =
                      rel.cover_url ||
                      rel.cover_image ||
                      rel.coverUrl ||
                      rel.coverImage ||
                      rel.image_url;

                    const releaseMeta = [
                      rel.type || 'Full-length',
                      rel.release_date || rel.releaseDate || null,
                      `${trackCount} ${trackCount === 1 ? 'track' : 'tracks'} (${totalRuntime})`,
                    ]
                      .filter(Boolean)
                      .join(' · ');

                    const labelMeta = [
                      rel.label || 'Underground Label',
                      rel.catalogId && rel.catalogId !== 'N/A' ? rel.catalogId : null,
                    ]
                      .filter(Boolean)
                      .join(' · ');

                    return (
                      <div
                        key={rel.id ? `rel-${rel.id}-${relIdx}` : `rel-${relIdx}`}
                        className={`transition-colors ${isSelected ? 'bg-[#111116]' : ''}`}
                      >
                        <div
                          onClick={() => toggleSelectRelease(rel.id)}
                          className="flex items-start gap-3 px-3.5 sm:px-4 py-3 hover:bg-[#111116] transition-colors cursor-pointer"
                        >
                          <button
                            type="button"
                            onClick={(e) => toggleSelectRelease(rel.id, e)}
                            className="text-zinc-400 shrink-0 cursor-pointer p-0.5 mt-3.5"
                            aria-label={`Select ${rel.title}`}
                          >
                            {isSelected ? (
                              <CheckSquare className={`w-4 h-4 ${workspaceTheme.text}`} />
                            ) : (
                              <Square className="w-4 h-4 text-zinc-600" />
                            )}
                          </button>

                          <div className="relative w-12 h-12 sm:w-14 sm:h-14 rounded-lg bg-[#0a0a0d] border border-zinc-800 flex items-center justify-center shrink-0 overflow-hidden">
                            {coverSrc ? (
                              <img
                                src={coverSrc}
                                alt={rel.title}
                                className="w-full h-full object-cover"
                                referrerPolicy="no-referrer"
                                onError={(e) => {
                                  (e.target as HTMLElement).style.display = 'none';
                                }}
                              />
                            ) : (
                              <Music2 className="w-5 h-5 text-zinc-600" />
                            )}
                          </div>

                          <div className="min-w-0 flex-1 space-y-1">
                            <div className="flex items-start justify-between gap-2">
                              <p className="text-sm font-semibold text-zinc-100 leading-snug break-words line-clamp-2">
                                {rel.title}
                              </p>
                              <button
                                type="button"
                                onClick={(e) => toggleExpandRelease(rel.id, e)}
                                className="p-1 text-zinc-400 hover:text-zinc-100 hover:bg-zinc-800/80 rounded-md transition-colors cursor-pointer shrink-0 -mt-0.5"
                                title={isExpanded ? 'Hide Tracklist' : 'View Tracklist'}
                                aria-label={isExpanded ? 'Hide tracklist' : 'View tracklist'}
                              >
                                {isExpanded ? (
                                  <ChevronUp className="w-4 h-4" />
                                ) : (
                                  <ChevronDown className="w-4 h-4" />
                                )}
                              </button>
                            </div>

                            <p className="text-xs font-mono tabular-nums text-zinc-300 truncate">
                              {releaseMeta}
                            </p>

                            <p className="text-xs text-zinc-500 truncate">
                              {labelMeta}
                            </p>
                          </div>
                        </div>

                        <AnimatePresence>
                          {isExpanded && rel.tracks && rel.tracks.length > 0 && (
                            <motion.div
                              initial={{ opacity: 0, height: 0 }}
                              animate={{ opacity: 1, height: 'auto' }}
                              exit={{ opacity: 0, height: 0 }}
                              className="px-5 sm:px-14 py-3 bg-[#0a0a0d] border-t border-zinc-800/70"
                            >
                              <div className="flex items-center justify-between mb-2 text-[11px] font-medium text-zinc-500 tabular-nums">
                                <span>Tracklist ({trackCount} songs)</span>
                                <span>Duration ({totalRuntime})</span>
                              </div>
                              <div className="space-y-1">
                                {rel.tracks.map((t: any, tIdx: number) => (
                                  <div
                                    key={t.id ? `ma-trk-${t.id}-${tIdx}` : `ma-trk-${tIdx}`}
                                    className="flex items-center justify-between text-xs py-1 px-2.5 rounded-md bg-[#111116] text-zinc-300"
                                  >
                                    <div className="flex items-center gap-2.5 truncate">
                                      <span className="w-5 font-mono tabular-nums text-zinc-500 text-[11px] text-right shrink-0">
                                        {t.num || tIdx + 1}.
                                      </span>
                                      <span className="truncate font-medium text-zinc-200">
                                        {t.title}
                                      </span>
                                    </div>
                                    <span className="text-zinc-400 font-mono tabular-nums text-[11px] shrink-0 ml-3">
                                      {t.duration || '3:30'}
                                    </span>
                                  </div>
                                ))}
                              </div>
                            </motion.div>
                          )}
                        </AnimatePresence>
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Footer Actions */}
        <div
          id="metal_archives_modal_footer"
          className="flex items-center justify-between px-4 sm:px-6 py-3.5 border-t border-zinc-800/80 bg-[#0a0a0d] shrink-0 gap-3"
        >
          <button
            id="metal_archives_cancel_btn"
            type="button"
            onClick={onClose}
            className="px-3.5 py-2 rounded-lg bg-[#0d0d11] hover:bg-zinc-900 border border-zinc-800/90 text-xs font-medium text-zinc-300 hover:text-zinc-100 transition-colors cursor-pointer"
          >
            Cancel
          </button>
          <button
            id="metal_archives_import_confirm_btn"
            type="button"
            disabled={!scrapeResult || selectedReleaseIds.size === 0 || isImporting}
            onClick={handleImportSelected}
            className={`px-4 py-2 disabled:opacity-45 font-semibold text-xs rounded-lg inline-flex items-center justify-center gap-2 transition-colors cursor-pointer ${workspaceTheme.ctaSolid}`}
          >
            {isImporting ? (
              <>
                <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                <span>Importing to Catalog...</span>
              </>
            ) : (
              <>
                <Download className="w-3.5 h-3.5" />
                <span className="tabular-nums">
                  Import {selectedReleaseIds.size}{' '}
                  {selectedReleaseIds.size === 1 ? 'Release' : 'Releases'}
                </span>
              </>
            )}
          </button>
        </div>
      </motion.div>
    </div>
  );
};
