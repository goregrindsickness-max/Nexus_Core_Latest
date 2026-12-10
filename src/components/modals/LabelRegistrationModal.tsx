import React, { useState } from 'react';
import { Globe, X, Shield, CheckCircle2, Disc, Upload } from 'lucide-react';
import { UserProfile } from '../../types';
import { registerOrUpdateLabelEntity, sanitizeSlug } from '../../services/labelService';
import { uploadBase64ToStorage } from '../../supabase';
import { compressImageAtModuleLevel } from '../auth/authConstants';

interface LabelRegistrationModalProps {
  isOpen: boolean;
  onClose: () => void;
  userProfile: UserProfile;
  onRegistered: (updatedProfile: UserProfile) => void;
  triggerNotification?: (msg: string) => void;
}

const CORE_LABEL_GENRES = [
  'DEATH METAL',
  'BLACK METAL',
  'THRASH METAL',
  'DOOM / SLUDGE',
  'GRINDCORE',
  'HARDCORE',
  'PUNK ROCK',
  'POST-PUNK / DARKWAVE',
  'INDUSTRIAL / NOISE',
  'STONER / PSYCH',
  'UNDERGROUND HIP-HOP',
  'EXPERIMENTAL',
];

export const LabelRegistrationModal: React.FC<LabelRegistrationModalProps> = ({
  isOpen,
  onClose,
  userProfile,
  onRegistered,
  triggerNotification,
}) => {
  const [companyName, setCompanyName] = useState(
    userProfile?.label_company_name && userProfile.label_company_name !== 'NEXUS LABEL HQ'
      ? userProfile.label_company_name
      : ''
  );
  const [urlSlug, setUrlSlug] = useState(userProfile?.label_url_slug || '');
  const [slugTouched, setSlugTouched] = useState(false);
  const [headquarters, setHeadquarters] = useState(
    userProfile?.label_headquarters ||
      [userProfile?.city, userProfile?.state_province].filter(Boolean).join(', ')
  );
  const [foundedYear, setFoundedYear] = useState(
    userProfile?.label_founded_year || String(new Date().getFullYear())
  );
  const [legalEntityType, setLegalEntityType] = useState(userProfile?.label_legal_entity_type || 'LLC');
  const [distroModel, setDistroModel] = useState(
    userProfile?.label_master_distro_model || 'IN_HOUSE_FULFILLMENT'
  );
  const [defaultSplit, setDefaultSplit] = useState<number>(userProfile?.label_default_contract_split ?? 50);
  const [selectedGenres, setSelectedGenres] = useState<string[]>(userProfile?.label_genres || []);
  const [avatarUrl, setAvatarUrl] = useState(userProfile?.label_avatar || '');
  const [isUploadingLogo, setIsUploadingLogo] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  if (!isOpen) return null;

  const handleNameChange = (val: string) => {
    setCompanyName(val);
    if (!slugTouched) {
      setUrlSlug(sanitizeSlug(val));
    }
    if (errorMsg) setErrorMsg('');
  };

  const handleLogoUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = async (ev) => {
      const dataUrl = ev.target?.result;
      if (typeof dataUrl !== 'string') return;
      setIsUploadingLogo(true);
      try {
        const compressed = await compressImageAtModuleLevel(dataUrl, 256, 256, 0.78);
        const uploadedUrl = await uploadBase64ToStorage(
          compressed,
          'community-bands',
          userProfile.id,
          'label-avatar'
        );
        setAvatarUrl(uploadedUrl || compressed);
      } catch {
        setAvatarUrl(dataUrl);
      } finally {
        setIsUploadingLogo(false);
      }
    };
    reader.readAsDataURL(file);
  };

  const toggleGenre = (genre: string) => {
    setSelectedGenres((prev) =>
      prev.includes(genre) ? prev.filter((g) => g !== genre) : [...prev, genre]
    );
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = companyName.trim();
    if (!trimmed) {
      setErrorMsg('Enter your Record Label or Imprint name to claim your workspace.');
      return;
    }

    setIsSubmitting(true);
    setErrorMsg('');
    try {
      const { updatedProfile, persistedToSupabase } = await registerOrUpdateLabelEntity(userProfile, {
        companyName: trimmed,
        urlSlug: urlSlug.trim() || sanitizeSlug(trimmed),
        headquarters: headquarters.trim(),
        foundedYear: foundedYear.trim(),
        legalEntityType,
        distroModel,
        defaultContractSplit: defaultSplit,
        genres: selectedGenres,
        avatarUrl,
      });

      triggerNotification?.(
        persistedToSupabase
          ? `💿 ${updatedProfile.label_company_name} registered & synced to Nexus Core.`
          : `💿 ${updatedProfile.label_company_name} registered locally.`
      );
      onRegistered(updatedProfile);
    } catch (err: any) {
      setErrorMsg(err?.message || 'Failed to register record label. Please try again.');
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[120] bg-black/95 backdrop-blur-md flex items-center justify-center p-4 overflow-y-auto">
      <div className="w-full max-w-xl bg-[#07080a] border border-[#f97316]/50 rounded-2xl shadow-[0_0_50px_rgba(249,115,22,0.18)] overflow-hidden my-auto">
        <div className="h-1 w-full bg-gradient-to-r from-[#f97316] via-amber-400 to-[#f97316]" />

        <div className="flex items-center justify-between px-5 py-4 border-b border-zinc-900 bg-black">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-lg bg-[#f97316]/15 border border-[#f97316]/40 flex items-center justify-center">
              <Disc className="w-4 h-4 text-[#f97316]" />
            </div>
            <div>
              <h2 className="text-xs sm:text-sm font-mono font-black uppercase tracking-widest text-white">
                Register Record Label / Imprint
              </h2>
              <p className="text-[9px] font-mono uppercase tracking-wider text-zinc-500">
                Create your label entity to unlock Roster, Catalog, Mailorder & Splits
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-zinc-400 hover:text-white hover:bg-zinc-900 transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-5 space-y-5 max-h-[80vh] overflow-y-auto">
          {errorMsg && (
            <div className="p-3 rounded-lg bg-rose-950/40 border border-rose-500/40 text-rose-300 text-[11px] font-mono">
              {errorMsg}
            </div>
          )}

          {/* Logo + Core Identity */}
          <div className="flex flex-col sm:flex-row items-center gap-4 bg-black border border-zinc-900 rounded-xl p-4">
            <label className="relative w-20 h-20 rounded-xl bg-zinc-950 border border-zinc-800 hover:border-[#f97316] flex items-center justify-center overflow-hidden cursor-pointer shrink-0 group transition-colors">
              {avatarUrl ? (
                <img src={avatarUrl} alt="Label logo" className="w-full h-full object-cover" referrerPolicy="no-referrer" />
              ) : (
                <Globe className="w-8 h-8 text-[#f97316]/80" />
              )}
              <input type="file" accept="image/*" className="sr-only" onChange={handleLogoUpload} />
              <div className="absolute inset-0 bg-black/60 opacity-0 group-hover:opacity-100 flex flex-col items-center justify-center transition-opacity">
                <Upload className="w-3.5 h-3.5 text-[#f97316]" />
                <span className="text-[7px] font-mono uppercase text-white mt-0.5">
                  {isUploadingLogo ? '...' : 'Logo'}
                </span>
              </div>
            </label>

            <div className="flex-1 w-full space-y-3">
              <div>
                <label className="text-[9px] font-mono font-bold uppercase tracking-widest text-[#f97316] block mb-1">
                  Record Label / Imprint Name *
                </label>
                <input
                  type="text"
                  required
                  value={companyName}
                  onChange={(e) => handleNameChange(e.target.value)}
                  placeholder="e.g. IRON VAULT RECORDS"
                  className="w-full bg-[#0c0e12] border border-zinc-800 focus:border-[#f97316] rounded-lg px-3 py-2 text-xs font-mono uppercase text-white focus:outline-none"
                />
              </div>

              <div>
                <label className="text-[9px] font-mono font-bold uppercase tracking-widest text-zinc-400 block mb-1">
                  Public Storefront & Profile Slug
                </label>
                <div className="flex items-center bg-[#0c0e12] border border-zinc-800 focus-within:border-[#f97316] rounded-lg overflow-hidden">
                  <span className="px-2.5 text-[10px] font-mono text-zinc-500 border-r border-zinc-800">
                    nexus-core.app/label/
                  </span>
                  <input
                    type="text"
                    value={urlSlug}
                    onChange={(e) => {
                      setSlugTouched(true);
                      setUrlSlug(sanitizeSlug(e.target.value));
                    }}
                    placeholder="iron-vault"
                    className="flex-1 bg-transparent px-2.5 py-2 text-xs font-mono text-[#00ffcc] focus:outline-none"
                  />
                </div>
              </div>
            </div>
          </div>

          {/* Location & Entity */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="text-[9px] font-mono font-bold uppercase tracking-widest text-zinc-400 block mb-1">
                Headquarters / City
              </label>
              <input
                type="text"
                value={headquarters}
                onChange={(e) => setHeadquarters(e.target.value)}
                placeholder="e.g. Chicago, IL"
                className="w-full bg-black border border-zinc-800 focus:border-[#f97316] rounded-lg px-3 py-2 text-xs font-mono text-white focus:outline-none"
              />
            </div>

            <div>
              <label className="text-[9px] font-mono font-bold uppercase tracking-widest text-zinc-400 block mb-1">
                Founded Year
              </label>
              <input
                type="text"
                value={foundedYear}
                onChange={(e) => setFoundedYear(e.target.value.replace(/[^0-9]/g, '').slice(0, 4))}
                placeholder="2024"
                className="w-full bg-black border border-zinc-800 focus:border-[#f97316] rounded-lg px-3 py-2 text-xs font-mono text-white focus:outline-none"
              />
            </div>

            <div>
              <label className="text-[9px] font-mono font-bold uppercase tracking-widest text-zinc-400 block mb-1">
                Legal Structure
              </label>
              <select
                value={legalEntityType}
                onChange={(e) => setLegalEntityType(e.target.value)}
                className="w-full bg-black border border-zinc-800 focus:border-[#f97316] rounded-lg px-3 py-2 text-xs font-mono text-white focus:outline-none"
              >
                <option value="SOLE_PROPRIETORSHIP">Sole Proprietorship / DIY</option>
                <option value="LLC">LLC</option>
                <option value="PARTNERSHIP">Partnership</option>
                <option value="S_CORP">S-Corp</option>
                <option value="C_CORP">C-Corp</option>
              </select>
            </div>

            <div>
              <label className="text-[9px] font-mono font-bold uppercase tracking-widest text-zinc-400 block mb-1">
                Fulfillment Model
              </label>
              <select
                value={distroModel}
                onChange={(e) => setDistroModel(e.target.value)}
                className="w-full bg-black border border-zinc-800 focus:border-[#f97316] rounded-lg px-3 py-2 text-xs font-mono text-white focus:outline-none"
              >
                <option value="IN_HOUSE_FULFILLMENT">In-House Mailorder</option>
                <option value="THIRD_PARTY_DISTRIBUTION">3rd-Party Distro</option>
                <option value="PRINT_ON_DEMAND_DROP_SHIP">Print-On-Demand / Drop-Ship</option>
              </select>
            </div>
          </div>

          {/* Default Split */}
          <div className="bg-black border border-zinc-900 rounded-xl p-3.5 space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-[9px] font-mono font-bold uppercase tracking-widest text-zinc-400">
                Default Contract Split
              </span>
              <span className="text-[10px] font-mono font-black text-white">
                LABEL <span className="text-[#f97316]">{defaultSplit}%</span> / ARTIST{' '}
                <span className="text-[#00ffcc]">{100 - defaultSplit}%</span>
              </span>
            </div>
            <input
              type="range"
              min={0}
              max={100}
              step={5}
              value={defaultSplit}
              onChange={(e) => setDefaultSplit(Number(e.target.value))}
              className="w-full accent-[#f97316] cursor-pointer"
            />
          </div>

          {/* Genres */}
          <div className="space-y-2">
            <label className="text-[9px] font-mono font-bold uppercase tracking-widest text-zinc-400 block">
              Primary Catalog Genres
            </label>
            <div className="flex flex-wrap gap-1.5">
              {CORE_LABEL_GENRES.map((genre) => {
                const active = selectedGenres.includes(genre);
                return (
                  <button
                    key={genre}
                    type="button"
                    onClick={() => toggleGenre(genre)}
                    className={`px-2.5 py-1 rounded text-[9px] font-mono uppercase tracking-wider border transition-all cursor-pointer ${
                      active
                        ? 'bg-[#f97316]/20 border-[#f97316] text-[#f97316] font-bold'
                        : 'bg-black border-zinc-800 text-zinc-400 hover:border-zinc-700 hover:text-zinc-200'
                    }`}
                  >
                    {genre}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Footer CTA */}
          <div className="flex items-center justify-between gap-3 pt-3 border-t border-zinc-900">
            <div className="flex items-center gap-1.5 text-[9px] font-mono text-zinc-500 uppercase">
              <Shield className="w-3.5 h-3.5 text-[#f97316]" />
              <span>Persists to Supabase</span>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={onClose}
                className="px-4 py-2 rounded-lg bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 text-zinc-400 hover:text-white text-[10px] font-mono font-bold uppercase cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={isSubmitting || !companyName.trim()}
                className="px-5 py-2 rounded-lg bg-[#f97316] hover:bg-amber-400 disabled:opacity-50 text-black text-[10px] font-mono font-black uppercase tracking-widest flex items-center gap-1.5 cursor-pointer transition-colors"
              >
                <CheckCircle2 className="w-3.5 h-3.5" />
                {isSubmitting ? 'Registering...' : 'Claim Label Workspace'}
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
};

export default LabelRegistrationModal;
