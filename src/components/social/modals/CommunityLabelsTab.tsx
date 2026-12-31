import React, { useState, useMemo, useRef } from 'react';
import {
  Search,
  Plus,
  Eye,
  Trash2,
  RefreshCw,
  ArrowLeft,
  Save,
  Loader2,
  Check,
  X,
  Disc3,
  Globe,
  Mail,
  Upload,
  Wand2,
  Link2,
  Users,
  ShieldCheck,
  MapPin,
} from 'lucide-react';
import {
  CommunityLabelRecord,
  LabelSeedSuggestion,
  LabelVerificationStatus,
  computeLabelSeedSuggestions,
  deleteLabelFromDatabase,
  isLabelVerified,
  linkBandsToLabel,
  openLabelPublicProfile,
  seedLabelFromRecordLabel,
  slugifyLabelName,
  suggestUnlinkedBandsForLabel,
  upsertLabelToDatabase,
} from '../../../services/labelService';
import { CommunityBandRecord } from '../../../lib/communityBands';
import { uploadBase64ToStorage, generateUUID } from '../../../supabase';

interface CommunityLabelsTabProps {
  labelsList: CommunityLabelRecord[];
  setLabelsList: React.Dispatch<React.SetStateAction<CommunityLabelRecord[]>>;
  bandsList: CommunityBandRecord[];
  onBandsLinkedChange: (labelId: string, linkedBandIds: string[], unlinkedBandIds: string[], labelName?: string) => void;
  onRefreshLabels: () => Promise<void>;
  isRefreshing: boolean;
  workspaceTheme: any;
  onCloseModal: () => void;
  triggerNotification?: (msg: string) => void;
  onEditorModeChange?: (isEditing: boolean) => void;
}

const VERIFICATION_OPTIONS: { value: LabelVerificationStatus; label: string }[] = [
  { value: 'community_archive', label: 'Unclaimed Archive' },
  { value: 'unclaimed', label: 'Unclaimed' },
  { value: 'pending_verification', label: 'Pending Verification' },
  { value: 'verified_official', label: 'Verified Official' },
];

export const CommunityLabelsTab: React.FC<CommunityLabelsTabProps> = ({
  labelsList,
  setLabelsList,
  bandsList,
  onBandsLinkedChange,
  onRefreshLabels,
  isRefreshing,
  workspaceTheme,
  onCloseModal,
  triggerNotification,
  onEditorModeChange,
}) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [filterMode, setFilterMode] = useState<'all' | 'verified' | 'unclaimed'>('all');
  const [showSeedScanner, setShowSeedScanner] = useState(false);
  const [seedingKey, setSeedingKey] = useState<string | null>(null);
  const [isSeedingAll, setIsSeedingAll] = useState(false);
  const [failedLogos, setFailedLogos] = useState<Record<string, boolean>>({});

  // Editor state
  const [editingLabel, setEditingLabel] = useState<CommunityLabelRecord | null>(null);
  const [isCreatingNew, setIsCreatingNew] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [savedFeedback, setSavedFeedback] = useState(false);

  const [labelName, setLabelName] = useState('');
  const [customSlug, setCustomSlug] = useState('');
  const [slugTouched, setSlugTouched] = useState(false);
  const [logoUrl, setLogoUrl] = useState('');
  const [coverUrl, setCoverUrl] = useState('');
  const [bio, setBio] = useState('');
  const [foundedYear, setFoundedYear] = useState('');
  const [location, setLocation] = useState('');
  const [contactEmail, setContactEmail] = useState('');
  const [website, setWebsite] = useState('');
  const [bandcamp, setBandcamp] = useState('');
  const [instagram, setInstagram] = useState('');
  const [spotify, setSpotify] = useState('');
  const [verificationStatus, setVerificationStatus] =
    useState<LabelVerificationStatus>('community_archive');
  const [selectedBandIds, setSelectedBandIds] = useState<string[]>([]);
  const [initialLinkedBandIds, setInitialLinkedBandIds] = useState<string[]>([]);
  const [rosterSearch, setRosterSearch] = useState('');
  const [uploadingField, setUploadingField] = useState<'logo' | 'cover' | null>(null);

  const logoInputRef = useRef<HTMLInputElement | null>(null);
  const coverInputRef = useRef<HTMLInputElement | null>(null);

  const isEditing = Boolean(editingLabel) || isCreatingNew;

  const rosterCountByLabelId = useMemo(() => {
    const counts = new Map<string, number>();
    for (const band of bandsList) {
      const lid = String((band as any)?.label_id || '').trim().toLowerCase();
      if (!lid) continue;
      counts.set(lid, (counts.get(lid) || 0) + 1);
    }
    return counts;
  }, [bandsList]);

  const seedSuggestions = useMemo(
    () => computeLabelSeedSuggestions(bandsList, labelsList),
    [bandsList, labelsList]
  );

  const actionableSeedCount = useMemo(
    () =>
      seedSuggestions.filter(
        (s) => !s.existingLabel || s.unlinkedBands.length > 0
      ).length,
    [seedSuggestions]
  );

  const filteredLabels = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return labelsList
      .filter((lbl) => {
        if (filterMode === 'verified' && !isLabelVerified(lbl)) return false;
        if (filterMode === 'unclaimed' && isLabelVerified(lbl)) return false;
        if (!q) return true;
        return (
          lbl.label_name.toLowerCase().includes(q) ||
          (lbl.custom_slug || '').toLowerCase().includes(q) ||
          (lbl.location || '').toLowerCase().includes(q) ||
          (lbl.city || '').toLowerCase().includes(q) ||
          (lbl.country || '').toLowerCase().includes(q)
        );
      })
      .sort((a, b) =>
        a.label_name.localeCompare(b.label_name, undefined, { sensitivity: 'base' })
      );
  }, [labelsList, searchQuery, filterMode]);

  const openEditorForLabel = (label: CommunityLabelRecord) => {
    setEditingLabel(label);
    setIsCreatingNew(false);
    setLabelName(label.label_name || '');
    setCustomSlug(label.custom_slug || slugifyLabelName(label.label_name || ''));
    setSlugTouched(true);
    setLogoUrl(label.logo_url || '');
    setCoverUrl(label.cover_url || '');
    setBio(label.bio || '');
    setFoundedYear(label.founded_year ? String(label.founded_year) : '');
    setLocation(label.location || label.headquarters || '');
    setContactEmail(label.contact_email || '');
    setWebsite(label.website || '');
    setBandcamp(label.bandcamp || '');
    setInstagram(label.instagram || '');
    setSpotify(label.spotify || '');
    setVerificationStatus(label.verification_status || 'community_archive');
    setRosterSearch('');

    const linked = bandsList
      .filter((b) => String((b as any)?.label_id || '').trim().toLowerCase() === label.id.toLowerCase())
      .map((b) => String(b.id));
    setSelectedBandIds(linked);
    setInitialLinkedBandIds(linked);
    onEditorModeChange?.(true);
  };

  const openNewLabelEditor = () => {
    setEditingLabel(null);
    setIsCreatingNew(true);
    setLabelName('');
    setCustomSlug('');
    setSlugTouched(false);
    setLogoUrl('');
    setCoverUrl('');
    setBio('');
    setFoundedYear('');
    setLocation('');
    setContactEmail('');
    setWebsite('');
    setBandcamp('');
    setInstagram('');
    setSpotify('');
    setVerificationStatus('community_archive');
    setSelectedBandIds([]);
    setInitialLinkedBandIds([]);
    setRosterSearch('');
    onEditorModeChange?.(true);
  };

  const closeEditor = () => {
    setEditingLabel(null);
    setIsCreatingNew(false);
    setSavedFeedback(false);
    onEditorModeChange?.(false);
  };

  const handleImageUpload = async (field: 'logo' | 'cover', file: File | null) => {
    if (!file) return;
    setUploadingField(field);
    try {
      const reader = new FileReader();
      const dataUrl: string = await new Promise((resolve, reject) => {
        reader.onload = () => resolve(String(reader.result || ''));
        reader.onerror = () => reject(new Error('Failed to read image file'));
        reader.readAsDataURL(file);
      });
      const slug = slugifyLabelName(customSlug || labelName || 'label');
      const path = `labels/${slug}-${field}-${Date.now()}`;
      const uploaded = await uploadBase64ToStorage(dataUrl, 'images', path);
      const finalUrl = typeof uploaded === 'string' && uploaded ? uploaded : dataUrl;
      if (field === 'logo') setLogoUrl(finalUrl);
      else setCoverUrl(finalUrl);
      triggerNotification?.(`${field === 'logo' ? 'Logo' : 'Banner'} ready — save label to persist.`);
    } catch (err: any) {
      triggerNotification?.(`Image upload failed: ${err?.message || String(err)}`);
    } finally {
      setUploadingField(null);
    }
  };

  const handleSaveLabel = async () => {
    const cleanName = labelName.trim();
    if (!cleanName) {
      triggerNotification?.('Label name is required.');
      return;
    }

    setIsSaving(true);
    try {
      const targetId = editingLabel?.id || generateUUID();
      const finalSlug = slugifyLabelName(customSlug || cleanName);
      const isVerified = verificationStatus === 'verified_official';

      const payload: Partial<CommunityLabelRecord> = {
        id: targetId,
        label_name: cleanName,
        custom_slug: finalSlug,
        logo_url: logoUrl.trim() || null,
        cover_url: coverUrl.trim() || null,
        bio: bio.trim() || null,
        founded_year: foundedYear.trim() ? parseInt(foundedYear.trim(), 10) || null : null,
        location: location.trim() || null,
        contact_email: contactEmail.trim() || null,
        website: website.trim() || null,
        bandcamp: bandcamp.trim() || null,
        instagram: instagram.trim() || null,
        spotify: spotify.trim() || null,
        verification_status: verificationStatus,
        is_verified: isVerified,
      };

      const saveRes = await upsertLabelToDatabase(payload, {
        isNew: isCreatingNew,
        triggerNotification,
      });

      const savedLabel = saveRes.data;
      if (savedLabel) {
        setLabelsList((prev) => {
          const idx = prev.findIndex((l) => l.id === savedLabel.id);
          if (idx >= 0) {
            const next = [...prev];
            next[idx] = savedLabel;
            return next;
          }
          return [savedLabel, ...prev];
        });
        setEditingLabel(savedLabel);
        setIsCreatingNew(false);

        const prevSorted = [...initialLinkedBandIds].sort().join(',');
        const nextSorted = [...selectedBandIds].sort().join(',');
        if (prevSorted !== nextSorted) {
          const linkRes = await linkBandsToLabel(savedLabel.id, selectedBandIds, {
            previousBandIds: initialLinkedBandIds,
            labelName: savedLabel.label_name,
            triggerNotification,
          });
          onBandsLinkedChange(
            savedLabel.id,
            selectedBandIds,
            linkRes.unlinkedIds.length > 0
              ? linkRes.unlinkedIds
              : initialLinkedBandIds.filter((id) => !selectedBandIds.includes(id)),
            savedLabel.label_name
          );
          setInitialLinkedBandIds(selectedBandIds);
        }
      }

      if (saveRes.success) {
        setSavedFeedback(true);
        triggerNotification?.(`Saved label "${cleanName}".`);
        setTimeout(() => setSavedFeedback(false), 1800);
      }
    } finally {
      setIsSaving(false);
    }
  };

  const handleDeleteLabel = async (label: CommunityLabelRecord) => {
    const res = await deleteLabelFromDatabase(label.id);
    setLabelsList((prev) => prev.filter((l) => l.id !== label.id));
    if (editingLabel?.id === label.id) closeEditor();
    if (res.success) {
      triggerNotification?.(`Removed label "${label.label_name}".`);
    } else {
      triggerNotification?.(`Deleted locally; remote delete notice: ${res.error}`);
    }
  };

  const handleSeedOne = async (suggestion: LabelSeedSuggestion) => {
    setSeedingKey(suggestion.normalizedKey);
    try {
      const res = await seedLabelFromRecordLabel(suggestion, { triggerNotification });
      if (res.label) {
        const created = res.label;
        setLabelsList((prev) => {
          const idx = prev.findIndex((l) => l.id === created.id);
          if (idx >= 0) {
            const next = [...prev];
            next[idx] = created;
            return next;
          }
          return [created, ...prev];
        });
        const linkedIds = suggestion.matchingBands.map((b) => String(b.id));
        onBandsLinkedChange(created.id, linkedIds, [], created.label_name);
      }
      if (res.success) {
        triggerNotification?.(
          `Seeded "${suggestion.recordLabel}" & linked ${res.linkedCount} ${res.linkedCount === 1 ? 'band' : 'bands'}.`
        );
      } else if (res.error) {
        triggerNotification?.(`Seed notice for "${suggestion.recordLabel}": ${res.error}`);
      }
    } finally {
      setSeedingKey(null);
    }
  };

  const handleSeedAll = async () => {
    const targets = seedSuggestions.filter(
      (s) => !s.existingLabel || s.unlinkedBands.length > 0
    );
    if (targets.length === 0) return;
    setIsSeedingAll(true);
    let createdCount = 0;
    try {
      for (const s of targets) {
        const res = await seedLabelFromRecordLabel(s, { triggerNotification });
        if (res.label) {
          const created = res.label;
          setLabelsList((prev) => {
            const idx = prev.findIndex((l) => l.id === created.id);
            if (idx >= 0) {
              const next = [...prev];
              next[idx] = created;
              return next;
            }
            return [created, ...prev];
          });
          onBandsLinkedChange(
            created.id,
            s.matchingBands.map((b) => String(b.id)),
            [],
            created.label_name
          );
        }
        if (res.success) createdCount += 1;
      }
      triggerNotification?.(`Seeded & linked ${createdCount} label${createdCount === 1 ? '' : 's'}.`);
    } finally {
      setIsSeedingAll(false);
    }
  };

  const handleViewLabelProfile = (label: CommunityLabelRecord) => {
    onCloseModal();
    openLabelPublicProfile(label, { triggerNotification });
  };

  // Suggested unlinked bands matching the current editor label_name (case-insensitive)
  const matchingSuggestionsForEditor = useMemo(() => {
    if (!labelName.trim()) return [];
    return suggestUnlinkedBandsForLabel(
      labelName,
      bandsList,
      editingLabel?.id || null
    ).filter((b) => !selectedBandIds.includes(String(b.id)));
  }, [labelName, bandsList, editingLabel?.id, selectedBandIds]);

  const filteredRosterBands = useMemo(() => {
    const q = rosterSearch.trim().toLowerCase();
    return bandsList
      .filter((b) => {
        if (!q) return true;
        return (
          String(b.name || (b as any).band_name || '').toLowerCase().includes(q) ||
          String(b.record_label || '').toLowerCase().includes(q) ||
          String(b.country || b.city || '').toLowerCase().includes(q)
        );
      })
      .sort((a, b) => {
        const aSelected = selectedBandIds.includes(String(a.id)) ? 0 : 1;
        const bSelected = selectedBandIds.includes(String(b.id)) ? 0 : 1;
        if (aSelected !== bSelected) return aSelected - bSelected;
        return String(a.name || '').localeCompare(String(b.name || ''), undefined, {
          sensitivity: 'base',
        });
      });
  }, [bandsList, rosterSearch, selectedBandIds]);

  if (isEditing) {
    const isVerified = verificationStatus === 'verified_official';
    return (
      <div className="flex-1 overflow-y-auto p-4 sm:p-6 space-y-5 bg-[#070709]">
        {/* Editor Sub-Header */}
        <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-zinc-800/80">
          <div className="flex items-center gap-2 min-w-0">
            <button
              type="button"
              onClick={closeEditor}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-[#0d0d11] hover:bg-zinc-900 border border-zinc-800/80 text-xs font-medium text-zinc-300 cursor-pointer"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span>Labels</span>
            </button>
            <h4 className="text-sm sm:text-base font-semibold text-zinc-100 truncate">
              {labelName.trim() || (isCreatingNew ? 'New Label' : 'Edit Label')}
            </h4>
          </div>

          <div className="flex items-center gap-2">
            {editingLabel && !isCreatingNew && (
              <>
                <button
                  type="button"
                  onClick={() => handleViewLabelProfile(editingLabel)}
                  data-curator-view-label-profile="editor"
                  className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-[#0d0d11] hover:bg-zinc-900 border border-zinc-800/80 text-xs font-medium text-zinc-200 cursor-pointer"
                >
                  <Eye className={`w-3.5 h-3.5 ${workspaceTheme.text}`} />
                  <span className="hidden sm:inline">View Profile</span>
                </button>
                <button
                  type="button"
                  onClick={() => handleDeleteLabel(editingLabel)}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-[#0d0d11] hover:bg-rose-950/40 border border-zinc-800/80 hover:border-rose-800/50 text-xs font-medium text-zinc-400 hover:text-rose-300 cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </>
            )}

            <button
              type="button"
              onClick={handleSaveLabel}
              disabled={isSaving}
              className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-xs font-semibold cursor-pointer disabled:opacity-50 ${workspaceTheme.ctaSolid}`}
            >
              {isSaving ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : savedFeedback ? (
                <Check className="w-3.5 h-3.5" />
              ) : (
                <Save className="w-3.5 h-3.5" />
              )}
              <span>{savedFeedback ? 'Saved' : isSaving ? 'Saving...' : 'Save Label'}</span>
            </button>
          </div>
        </div>

        {/* Media Previews */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <div className="p-3.5 rounded-xl bg-[#0d0d11] border border-zinc-800/80 space-y-2.5">
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium text-zinc-300">Label Logo</span>
              <button
                type="button"
                onClick={() => logoInputRef.current?.click()}
                disabled={uploadingField === 'logo'}
                className="inline-flex items-center gap-1 px-2 py-1 rounded-md bg-[#111116] hover:bg-zinc-900 border border-zinc-800 text-[11px] text-zinc-300 cursor-pointer"
              >
                {uploadingField === 'logo' ? (
                  <Loader2 className="w-3 h-3 animate-spin" />
                ) : (
                  <Upload className="w-3 h-3" />
                )}
                <span>Upload</span>
              </button>
              <input
                ref={logoInputRef}
                type="file"
                accept="image/*"
                className="hidden"
                onChange={(e) => handleImageUpload('logo', e.target.files?.[0] || null)}
              />
            </div>
            <div className="flex items-center gap-3">
              <div className="w-14 h-14 rounded-lg bg-[#111116] border border-zinc-800 overflow-hidden shrink-0 flex items-center justify-center">
                {logoUrl ? (
                  <img src={logoUrl} alt="Label logo preview" className="w-full h-full object-cover" />
                ) : (
                  <Disc3 className="w-5 h-5 text-zinc-600" />
                )}
              </div>
              <input
                type="text"
                value={logoUrl}
                onChange={(e) => setLogoUrl(e.target.value)}
                placeholder="https://... logo URL"
                className={`w-full bg-[#111116] border border-zinc-800/90 rounded-lg px-2.5 py-1.5 text-xs text-zinc-100 placeholder-zinc-500 outline-none ${workspaceTheme.focusBorder}`}
              />
            </div>
          </div>

          <div className="md:col-span-2 p-3.5 rounded-xl bg-[#0d0d11] border border-zinc-800/80 space-y-2.5">
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium text-zinc-300">Cover Banner</span>
              <button
                type="button"
                onClick={() => coverInputRef.current?.click()}
                disabled={uploadingField === 'cover'}
                className="inline-flex items-center gap-1 px-2 py-1 rounded-md bg-[#111116] hover:bg-zinc-900 border border-zinc-800 text-[11px] text-zinc-300 cursor-pointer"
              >
                {uploadingField === 'cover' ? (
                  <Loader2 className="w-3 h-3 animate-spin" />
                ) : (
                  <Upload className="w-3 h-3" />
                )}
                <span>Upload</span>
              </button>
              <input
                ref={coverInputRef}
                type="file"
                accept="image/*"
                className="hidden"
                onChange={(e) => handleImageUpload('cover', e.target.files?.[0] || null)}
              />
            </div>
            <div className="flex items-center gap-3">
              <div className="w-28 h-14 rounded-lg bg-[#111116] border border-zinc-800 overflow-hidden shrink-0 flex items-center justify-center">
                {coverUrl ? (
                  <img src={coverUrl} alt="Label banner preview" className="w-full h-full object-cover" />
                ) : (
                  <span className="text-[10px] font-mono text-zinc-600">NO BANNER</span>
                )}
              </div>
              <input
                type="text"
                value={coverUrl}
                onChange={(e) => setCoverUrl(e.target.value)}
                placeholder="https://... banner / cover URL"
                className={`w-full bg-[#111116] border border-zinc-800/90 rounded-lg px-2.5 py-1.5 text-xs text-zinc-100 placeholder-zinc-500 outline-none ${workspaceTheme.focusBorder}`}
              />
            </div>
          </div>
        </div>

        {/* Core Details */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5 p-4 rounded-xl bg-[#0d0d11] border border-zinc-800/80">
          <div>
            <label className="block text-[11px] font-medium text-zinc-400 mb-1">
              Label Name *
            </label>
            <input
              type="text"
              value={labelName}
              onChange={(e) => {
                const next = e.target.value;
                setLabelName(next);
                if (!slugTouched) setCustomSlug(slugifyLabelName(next));
              }}
              placeholder="e.g. Comatose Music"
              className={`w-full bg-[#111116] border border-zinc-800/90 rounded-lg px-3 py-2 text-sm text-zinc-100 placeholder-zinc-500 outline-none ${workspaceTheme.focusBorder}`}
            />
          </div>

          <div>
            <label className="block text-[11px] font-medium text-zinc-400 mb-1">
              Custom Slug
            </label>
            <input
              type="text"
              value={customSlug}
              onChange={(e) => {
                setSlugTouched(true);
                setCustomSlug(slugifyLabelName(e.target.value));
              }}
              placeholder="comatose-music"
              className={`w-full bg-[#111116] border border-zinc-800/90 rounded-lg px-3 py-2 text-sm font-mono text-zinc-200 placeholder-zinc-500 outline-none ${workspaceTheme.focusBorder}`}
            />
          </div>

          <div>
            <label className="block text-[11px] font-medium text-zinc-400 mb-1">
              Location (City, Country)
            </label>
            <input
              type="text"
              value={location}
              onChange={(e) => setLocation(e.target.value)}
              placeholder="e.g. Syracuse, NY, USA"
              className={`w-full bg-[#111116] border border-zinc-800/90 rounded-lg px-3 py-2 text-sm text-zinc-100 placeholder-zinc-500 outline-none ${workspaceTheme.focusBorder}`}
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-[11px] font-medium text-zinc-400 mb-1">
                Founded Year
              </label>
              <input
                type="number"
                value={foundedYear}
                onChange={(e) => setFoundedYear(e.target.value)}
                placeholder="1999"
                className={`w-full bg-[#111116] border border-zinc-800/90 rounded-lg px-3 py-2 text-sm text-zinc-100 placeholder-zinc-500 outline-none ${workspaceTheme.focusBorder}`}
              />
            </div>

            <div>
              <label className="block text-[11px] font-medium text-zinc-400 mb-1">
                Verification Status
              </label>
              <select
                value={verificationStatus}
                onChange={(e) => setVerificationStatus(e.target.value as LabelVerificationStatus)}
                className={`w-full bg-[#111116] border border-zinc-800/90 rounded-lg px-2.5 py-2 text-xs text-zinc-100 outline-none ${workspaceTheme.focusBorder}`}
              >
                {VERIFICATION_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="sm:col-span-2">
            <div className="flex items-center justify-between mb-1">
              <label className="text-[11px] font-medium text-zinc-400">Bio</label>
              <span
                className={`text-[10px] font-mono ${isVerified ? 'text-emerald-400' : 'text-amber-300'}`}
              >
                {isVerified ? 'Official Verified' : 'Unclaimed Label'}
              </span>
            </div>
            <textarea
              rows={3}
              value={bio}
              onChange={(e) => setBio(e.target.value)}
              placeholder="Label history, genres, distro focus, and notable releases..."
              className={`w-full bg-[#111116] border border-zinc-800/90 rounded-lg px-3 py-2 text-sm text-zinc-100 placeholder-zinc-500 outline-none resize-y ${workspaceTheme.focusBorder}`}
            />
          </div>
        </div>

        {/* Contact & Social Links */}
        <div className="p-4 rounded-xl bg-[#0d0d11] border border-zinc-800/80 space-y-3">
          <div className="flex items-center gap-2 text-xs font-semibold text-zinc-200">
            <Link2 className="w-3.5 h-3.5 text-zinc-400" />
            <span>Contact & Social Links</span>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
            <input
              type="email"
              value={contactEmail}
              onChange={(e) => setContactEmail(e.target.value)}
              placeholder="Email (label@domain.com)"
              className={`bg-[#111116] border border-zinc-800/90 rounded-lg px-3 py-2 text-xs text-zinc-100 placeholder-zinc-500 outline-none ${workspaceTheme.focusBorder}`}
            />
            <input
              type="url"
              value={website}
              onChange={(e) => setWebsite(e.target.value)}
              placeholder="Website URL"
              className={`bg-[#111116] border border-zinc-800/90 rounded-lg px-3 py-2 text-xs text-zinc-100 placeholder-zinc-500 outline-none ${workspaceTheme.focusBorder}`}
            />
            <input
              type="url"
              value={bandcamp}
              onChange={(e) => setBandcamp(e.target.value)}
              placeholder="Bandcamp URL"
              className={`bg-[#111116] border border-zinc-800/90 rounded-lg px-3 py-2 text-xs text-zinc-100 placeholder-zinc-500 outline-none ${workspaceTheme.focusBorder}`}
            />
            <input
              type="text"
              value={instagram}
              onChange={(e) => setInstagram(e.target.value)}
              placeholder="Instagram URL or @handle"
              className={`bg-[#111116] border border-zinc-800/90 rounded-lg px-3 py-2 text-xs text-zinc-100 placeholder-zinc-500 outline-none ${workspaceTheme.focusBorder}`}
            />
            <input
              type="url"
              value={spotify}
              onChange={(e) => setSpotify(e.target.value)}
              placeholder="Spotify URL"
              className={`bg-[#111116] border border-zinc-800/90 rounded-lg px-3 py-2 text-xs text-zinc-100 placeholder-zinc-500 outline-none ${workspaceTheme.focusBorder}`}
            />
          </div>
        </div>

        {/* Linked Roster Manager */}
        <div className="p-4 rounded-xl bg-[#0d0d11] border border-zinc-800/80 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-xs font-semibold text-zinc-200">
              <Users className="w-3.5 h-3.5 text-zinc-400" />
              <span>
                Roster{' '}
                <span className="font-mono tabular-nums text-zinc-500">
                  ({selectedBandIds.length} linked)
                </span>
              </span>
            </div>

            {matchingSuggestionsForEditor.length > 0 && (
              <button
                type="button"
                onClick={() => {
                  const addIds = matchingSuggestionsForEditor.map((b) => String(b.id));
                  setSelectedBandIds((prev) => Array.from(new Set([...prev, ...addIds])));
                  triggerNotification?.(
                    `Added ${addIds.length} matching band${addIds.length === 1 ? '' : 's'} — save label to link.`
                  );
                }}
                className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-purple-950/60 hover:bg-purple-900/60 border border-purple-500/40 text-[11px] font-medium text-purple-200 cursor-pointer"
              >
                <Wand2 className="w-3 h-3" />
                <span>Link {matchingSuggestionsForEditor.length} Matching</span>
              </button>
            )}
          </div>

          <div className="relative">
            <Search className="w-3.5 h-3.5 text-zinc-500 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={rosterSearch}
              onChange={(e) => setRosterSearch(e.target.value)}
              placeholder="Search bands to link or unlink..."
              className={`w-full bg-[#111116] border border-zinc-800/90 rounded-lg pl-8 pr-3 py-1.5 text-xs text-zinc-100 placeholder-zinc-500 outline-none ${workspaceTheme.focusBorder}`}
            />
          </div>

          <div className="max-h-60 overflow-y-auto grid grid-cols-1 sm:grid-cols-2 gap-1.5 pr-1">
            {filteredRosterBands.map((band) => {
              const bid = String(band.id);
              const isLinked = selectedBandIds.includes(bid);
              const matchesLabelText =
                labelName.trim() &&
                String(band.record_label || '').trim().toLowerCase() ===
                  labelName.trim().toLowerCase();

              return (
                <button
                  key={bid}
                  type="button"
                  onClick={() =>
                    setSelectedBandIds((prev) =>
                      prev.includes(bid) ? prev.filter((id) => id !== bid) : [...prev, bid]
                    )
                  }
                  className={`flex items-center gap-2.5 p-2 rounded-lg border text-left transition-colors cursor-pointer ${
                    isLinked
                      ? 'bg-purple-950/35 border-purple-500/50 text-zinc-100'
                      : 'bg-[#111116] border-zinc-800/80 hover:border-zinc-700 text-zinc-300'
                  }`}
                >
                  <div
                    className={`w-4 h-4 rounded flex items-center justify-center border shrink-0 ${
                      isLinked
                        ? 'bg-purple-600 border-purple-400 text-white'
                        : 'border-zinc-700 bg-[#0a0a0d]'
                    }`}
                  >
                    {isLinked && <Check className="w-3 h-3" />}
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="text-xs font-medium truncate">
                      {band.name || (band as any).band_name}
                    </div>
                    <div className="text-[10px] text-zinc-500 truncate">
                      {band.record_label || band.country || 'Unassigned'}
                      {matchesLabelText && !isLinked ? ' · match' : ''}
                    </div>
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="flex-1 overflow-y-auto p-4 sm:p-6 pb-8 sm:pb-6 space-y-4 bg-[#070709]">
      {/* Labels Directory Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="min-w-0">
          <h4 className="text-sm sm:text-base font-semibold text-zinc-100 tracking-tight">
            Label Archives{' '}
            <span className="font-mono tabular-nums text-zinc-500">({labelsList.length})</span>
          </h4>
          <p className="text-xs text-zinc-400 mt-0.5">
            Seed unclaimed record label pages, manage links, and connect band rosters.
          </p>
        </div>

        <div className="flex items-center flex-wrap gap-2">
          <button
            type="button"
            onClick={() => setShowSeedScanner((v) => !v)}
            className="px-3 py-2 rounded-lg bg-[#0d0d11] hover:bg-zinc-900 text-zinc-200 border border-zinc-800/90 text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer transition-colors"
          >
            <Wand2 className="w-3.5 h-3.5 text-purple-400" />
            <span>
              Seed from Bands
              {actionableSeedCount > 0 ? ` (${actionableSeedCount})` : ''}
            </span>
          </button>

          <button
            type="button"
            onClick={onRefreshLabels}
            disabled={isRefreshing}
            className="px-3 py-2 rounded-lg bg-[#0d0d11] hover:bg-zinc-900 text-zinc-300 hover:text-zinc-100 border border-zinc-800/90 text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer transition-colors disabled:opacity-50"
          >
            <RefreshCw className={`w-3.5 h-3.5 text-zinc-400 ${isRefreshing ? 'animate-spin' : ''}`} />
            <span>{isRefreshing ? 'Syncing...' : 'Refresh'}</span>
          </button>

          <button
            type="button"
            onClick={openNewLabelEditor}
            className={`px-3.5 py-2 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer transition-colors ${workspaceTheme.ctaSolid}`}
          >
            <Plus className="w-3.5 h-3.5" />
            <span>New Label</span>
          </button>
        </div>
      </div>

      {/* One-Click Seed Scanner Panel */}
      {showSeedScanner && (
        <div className="p-4 rounded-xl bg-[#0d0d11] border border-purple-500/30 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h5 className="text-xs font-semibold text-zinc-100">
                Detected Record Labels from Band Archives ({seedSuggestions.length})
              </h5>
              <p className="text-[11px] text-zinc-400 mt-0.5">
                Creates a <code className="font-mono text-purple-300">public.labels</code> row and auto-links matching bands in one click.
              </p>
            </div>
            <div className="flex items-center gap-2">
              {actionableSeedCount > 0 && (
                <button
                  type="button"
                  onClick={handleSeedAll}
                  disabled={isSeedingAll}
                  className="px-3 py-1.5 rounded-lg bg-purple-600 hover:bg-purple-500 text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                >
                  {isSeedingAll ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Wand2 className="w-3.5 h-3.5" />
                  )}
                  <span>Seed All ({actionableSeedCount})</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => setShowSeedScanner(false)}
                className="p-1.5 rounded-lg text-zinc-500 hover:text-zinc-200 cursor-pointer"
                aria-label="Close seed scanner"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>

          {seedSuggestions.length === 0 ? (
            <div className="text-xs text-zinc-500 py-4 text-center">
              No distinct <code className="font-mono">record_label</code> values found on current bands.
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 max-h-64 overflow-y-auto pr-1">
              {seedSuggestions.map((s) => {
                const isFullySynced = Boolean(s.existingLabel) && s.unlinkedBands.length === 0;
                const isBusy = seedingKey === s.normalizedKey || isSeedingAll;
                return (
                  <div
                    key={s.normalizedKey}
                    className="flex items-center justify-between gap-2 p-2.5 rounded-lg bg-[#111116] border border-zinc-800/80"
                  >
                    <div className="min-w-0">
                      <div className="text-xs font-semibold text-zinc-100 truncate">
                        {s.recordLabel}
                      </div>
                      <div className="text-[11px] text-zinc-500 font-mono tabular-nums">
                        {s.matchingBands.length} {s.matchingBands.length === 1 ? 'band' : 'bands'}
                        {s.existingLabel
                          ? s.unlinkedBands.length > 0
                            ? ` · ${s.unlinkedBands.length} unlinked`
                            : ' · linked'
                          : ' · new'}
                      </div>
                    </div>
                    <button
                      type="button"
                      disabled={isFullySynced || isBusy}
                      onClick={() => handleSeedOne(s)}
                      className={`px-2.5 py-1 rounded-md text-[11px] font-medium shrink-0 cursor-pointer disabled:opacity-50 ${
                        isFullySynced
                          ? 'bg-emerald-950/50 border border-emerald-700/40 text-emerald-300'
                          : 'bg-purple-950/60 hover:bg-purple-900/60 border border-purple-500/40 text-purple-200'
                      }`}
                    >
                      {isBusy && seedingKey === s.normalizedKey
                        ? 'Seeding...'
                        : isFullySynced
                        ? 'Linked'
                        : s.existingLabel
                        ? 'Link Bands'
                        : 'Create & Link'}
                    </button>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* Search & Filter Row */}
      <div className="flex flex-col sm:flex-row gap-2">
        <div className="relative flex-1">
          <Search className="w-4 h-4 text-zinc-500 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search label name, slug, city, country..."
            className={`w-full bg-[#111116] border border-zinc-800/90 rounded-lg pl-9 pr-8 py-2 text-sm text-zinc-100 placeholder-zinc-500 outline-none ${workspaceTheme.focusBorder}`}
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => setSearchQuery('')}
              aria-label="Clear label search"
              className="absolute right-2.5 top-1/2 -translate-y-1/2 text-zinc-500 hover:text-zinc-200 cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>

        <div className="flex items-center gap-1 bg-[#0d0d11] border border-zinc-800/90 rounded-lg p-1 shrink-0">
          {(
            [
              { id: 'all', label: 'All' },
              { id: 'verified', label: 'Verified' },
              { id: 'unclaimed', label: 'Unclaimed' },
            ] as const
          ).map((f) => (
            <button
              key={f.id}
              type="button"
              onClick={() => setFilterMode(f.id)}
              className={`px-2.5 py-1 rounded-md text-xs font-medium cursor-pointer transition-colors ${
                filterMode === f.id ? workspaceTheme.ctaSolid : 'text-zinc-400 hover:text-zinc-200'
              }`}
            >
              {f.label}
            </button>
          ))}
        </div>
      </div>

      {/* Label Cards Grid */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pb-6">
        {filteredLabels.map((label) => {
          const verified = isLabelVerified(label);
          const rosterCount = rosterCountByLabelId.get(label.id.toLowerCase()) || 0;
          const locText =
            label.location ||
            [label.city, label.country].filter(Boolean).join(', ') ||
            'Global';
          const showMonogram = !label.logo_url || Boolean(failedLogos[label.id]);
          const initials = label.label_name
            .split(/\s+/)
            .slice(0, 2)
            .map((w) => w[0] || '')
            .join('')
            .toUpperCase() || 'LB';

          return (
            <div
              key={label.id}
              onClick={() => openEditorForLabel(label)}
              className="rounded-xl border border-zinc-800/80 bg-[#0d0d11] hover:border-zinc-700 transition-colors cursor-pointer overflow-hidden group flex flex-col justify-between p-4 gap-3"
            >
              <div className="flex items-start gap-3">
                {showMonogram ? (
                  <div className="w-12 h-12 rounded-lg bg-[#111116] border border-zinc-800 shrink-0 flex items-center justify-center">
                    <span className="font-mono font-semibold text-xs text-zinc-400">
                      {initials}
                    </span>
                  </div>
                ) : (
                  <img
                    src={label.logo_url!}
                    alt={label.label_name}
                    onError={() =>
                      setFailedLogos((prev) => ({ ...prev, [label.id]: true }))
                    }
                    className="w-12 h-12 rounded-lg object-cover border border-zinc-800 shrink-0 bg-black"
                  />
                )}

                <div className="min-w-0 flex-1">
                  <div className="flex items-baseline justify-between gap-2">
                    <h5 className="text-sm font-semibold text-zinc-100 truncate group-hover:text-white">
                      {label.label_name}
                    </h5>
                    <span
                      className={`inline-flex items-center gap-1 text-[11px] font-medium shrink-0 ${
                        verified ? 'text-emerald-400' : 'text-amber-300'
                      }`}
                    >
                      {verified && <ShieldCheck className="w-3 h-3" />}
                      {verified ? 'Verified' : 'Unclaimed'}
                    </span>
                  </div>

                  <p className="text-xs text-zinc-400 truncate mt-0.5 flex items-center gap-1">
                    <MapPin className="w-3 h-3 text-zinc-500 shrink-0" />
                    <span className="truncate">{locText}</span>
                    {label.founded_year ? ` · Est. ${label.founded_year}` : ''}
                  </p>

                  <p className="text-[11px] text-zinc-500 font-mono tabular-nums mt-1.5 truncate">
                    {rosterCount} {rosterCount === 1 ? 'band' : 'bands'}
                    {label.website ? ' · Web' : ''}
                    {label.bandcamp ? ' · BC' : ''}
                    {label.contact_email ? ' · Email' : ''}
                  </p>
                </div>
              </div>

              <div className="pt-2.5 border-t border-zinc-800/70 flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-zinc-500 text-[11px] min-w-0 truncate">
                  {label.contact_email && <Mail className="w-3 h-3 shrink-0" />}
                  {label.website && <Globe className="w-3 h-3 shrink-0" />}
                  <span className="truncate font-mono">@{label.custom_slug}</span>
                </div>

                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      handleViewLabelProfile(label);
                    }}
                    data-curator-view-label-profile="card"
                    className="inline-flex items-center gap-1 px-2 py-1 rounded-md bg-[#111116] hover:bg-zinc-900 border border-zinc-800/90 hover:border-zinc-700 text-[11px] font-medium text-zinc-300 hover:text-white transition-colors cursor-pointer"
                    title={`View ${label.label_name} public profile`}
                    aria-label={`View ${label.label_name} public profile`}
                  >
                    <Eye className={`w-3 h-3 ${workspaceTheme.text}`} />
                    <span>View</span>
                  </button>
                  <span className={`text-xs font-medium group-hover:underline ${workspaceTheme.text}`}>
                    Edit
                  </span>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      handleDeleteLabel(label);
                    }}
                    className="p-1 rounded-md text-zinc-500 hover:text-rose-400 hover:bg-rose-950/30 transition-colors cursor-pointer"
                    aria-label={`Delete ${label.label_name}`}
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            </div>
          );
        })}

        {filteredLabels.length === 0 && (
          <div className="col-span-full py-12 text-center text-zinc-400 text-xs border border-dashed border-zinc-800 rounded-xl bg-[#0d0d11] space-y-2">
            <div>No label archives match this filter.</div>
            <div className="flex items-center justify-center gap-2 pt-1">
              <button
                type="button"
                onClick={() => setShowSeedScanner(true)}
                className="px-3 py-1.5 rounded-lg bg-purple-950/60 border border-purple-500/40 text-purple-200 text-xs font-medium cursor-pointer"
              >
                Seed from Bands
              </button>
              <button
                type="button"
                onClick={openNewLabelEditor}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer ${workspaceTheme.ctaSolid}`}
              >
                New Label
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};

export default CommunityLabelsTab;
