import React from 'react';
import { Globe, Disc, Banknote } from 'lucide-react';
import { COUNTRIES, normalizeCountryCode } from '../../../../constants/location';
import {
  SettingsShell,
  SharedMediaUploaderGrid,
  SharedPayoutsBillingPanel,
} from '../../../settings';
import {
  useSessionStore,
  isPlaceholderIdentityValue,
} from '../../../../store/useSessionStore';
import { useNotificationStore } from '../../../../store/useNotificationStore';

interface LabelSettingsDrawerProps {
  isOpen: boolean;
  onClose: () => void;
  userProfile?: any;
  setUserProfile?: (profile: any) => void;
  bandRosterInput: string;
  setBandRosterInput: (val: string) => void;
  subLabelsInput: string;
  setSubLabelsInput: (val: string) => void;
  expandedClusters: Record<string, boolean>;
  setExpandedClusters: React.Dispatch<React.SetStateAction<Record<string, boolean>>>;
  activeClearanceLevel: number;
  handleImageUpload: (e: React.ChangeEvent<HTMLInputElement>) => void;
  handleCoverImageUpload: (e: React.ChangeEvent<HTMLInputElement>) => void;
  setLabelOAuthProcessor:
    | React.Dispatch<React.SetStateAction<{ id: 'stripe' | 'paypal'; name: string } | null>>
    | ((proc: { id: 'stripe' | 'paypal'; name: string } | null) => void);
  setLabelOAuthStep: (step: number) => void;
  showLocalToast?: (msg: string) => void;
}

export const LabelSettingsDrawer: React.FC<LabelSettingsDrawerProps> = ({
  isOpen,
  onClose,
  userProfile: propUserProfile,
  setUserProfile: _propSetUserProfile,
  bandRosterInput,
  setBandRosterInput,
  subLabelsInput,
  setSubLabelsInput,
  expandedClusters,
  setExpandedClusters,
  activeClearanceLevel,
  handleImageUpload,
  handleCoverImageUpload,
  setLabelOAuthProcessor,
  setLabelOAuthStep,
  showLocalToast: _propShowLocalToast,
}) => {
  const storeUserProfile = useSessionStore((s) => s.userProfile);
  const userProfile = storeUserProfile || propUserProfile || {};

  if (!isOpen) return null;

  const patchLabelProfile = (patch: Record<string, any>) => {
    useSessionStore.getState().patchUserProfile((prev: any) => {
      const base = prev || userProfile || {};
      return {
        ...base,
        ...patch,
      };
    });
  };

  const notify = (msg: string, type: 'info' | 'error' = 'info') => {
    useNotificationStore.getState().showToast(msg, type);
  };

  // Anti-placeholder guard: never render generic seed placeholders like "My Record Label" as live input values
  const rawLabelName =
    userProfile.label_company_name ||
    userProfile.label_metadata?.label_company_name ||
    '';
  const displayLabelCompanyName = isPlaceholderIdentityValue(rawLabelName)
    ? ''
    : rawLabelName;

  return (
    <SettingsShell
      variant="drawer"
      workspace="label"
      title="Record Label Console: Registration & Merchant Settings"
      subtitle="Corporate identity, artist roster, logistics & payout channels"
      onClose={onClose}
      footerSlot={
        <div className="flex justify-end gap-3">
          <button
            type="button"
            onClick={onClose}
            className="px-5 py-2.5 bg-zinc-900 text-zinc-400 font-mono text-xs rounded-xl border border-white/[0.08] hover:bg-zinc-800 hover:text-white font-bold transition-all cursor-pointer"
          >
            DISCARD EDITS
          </button>
          <button
            type="button"
            onClick={onClose}
            className="px-6 py-2.5 bg-[#f97316] text-black font-black font-mono text-xs tracking-widest rounded-xl hover:bg-orange-400 transition-all shadow-md shadow-[#f97316]/15 cursor-pointer"
          >
            COMMIT STATE
          </button>
        </div>
      }
    >
      {/* SECTION A: MEDIA ASSETS */}
      <div className="bg-[#090a0f] p-4 rounded-2xl border border-white/[0.08]">
        <SharedMediaUploaderGrid
          workspace="label"
          sectionHeading="[ Section A: Corporate Media Assets / Picture Uploaders ]"
          avatarLabel="Corporate Emblem / Avatar Logo"
          avatarUrl={userProfile.label_avatar}
          avatarAlt="Label Logo"
          avatarButtonLabel="Upload Logo (PNG/JPG)"
          avatarInputId="label-avatar-uploader"
          avatarPlaceholder={<Globe className="w-10 h-10 text-zinc-600" />}
          onAvatarUpload={handleImageUpload}
          onAvatarRemove={() => patchLabelProfile({ label_avatar: '' })}
          bannerLabel="Cover Banner / Billboard Artwork"
          bannerUrl={userProfile.label_banner}
          bannerAlt="Label Banner"
          bannerButtonLabel="Upload Banner (Aspect 16:9)"
          bannerInputId="label-cover-uploader"
          bannerPlaceholder={
            <div className="flex flex-col items-center text-zinc-600 gap-1">
              <Disc
                className="w-8 h-8 opacity-40 animate-spin"
                style={{ animationDuration: '10s' }}
              />
              <span className="text-[8px] font-mono">[ NO BANNER LOADED ]</span>
            </div>
          }
          onBannerUpload={handleCoverImageUpload}
          onBannerRemove={() => patchLabelProfile({ label_banner: '' })}
        />
      </div>

      {/* SECTION B: IDENTITY & ROSTER CONFIG */}
      <div className="space-y-4 bg-[#090a0f] p-4 rounded-2xl border border-white/[0.08]">
        <h4 className="text-[10px] uppercase font-mono tracking-widest text-[#f97316] font-bold">
          [ Section B: Corporate Profile &amp; Artist Roster ]
        </h4>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div className="space-y-1 text-left">
            <label className="text-[9px] uppercase font-mono tracking-widest text-[#f97316] font-bold">
              Corporate Entity Name
            </label>
            <input
              type="text"
              className="w-full bg-[#0c0e12] border border-white/[0.08] text-zinc-200 px-3 py-2 rounded-lg focus:outline-none focus:border-[#f97316] font-mono text-xs uppercase"
              value={displayLabelCompanyName}
              onChange={(e) => {
                const nextName = e.target.value;
                patchLabelProfile({
                  label_company_name: nextName,
                  label_metadata: {
                    ...(userProfile.label_metadata || {}),
                    label_company_name: nextName,
                  },
                });
              }}
              placeholder="e.g. SLAM CORP RECORDS"
            />
          </div>

          <div className="space-y-1 text-left">
            <label className="text-[9px] uppercase font-mono tracking-widest text-[#f97316] font-bold">
              URL Namespace Slug
            </label>
            <input
              type="text"
              className="w-full bg-[#0c0e12] border border-white/[0.08] text-zinc-200 px-3 py-2 rounded-lg focus:outline-none focus:border-[#f97316] font-mono text-xs lowercase"
              value={userProfile.label_url_slug || ''}
              onChange={(e) =>
                patchLabelProfile({
                  label_url_slug: e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, ''),
                })
              }
              placeholder="e.g. slamcorp"
            />
          </div>

          <div className="space-y-1 text-left md:col-span-2">
            <label className="text-[9px] uppercase font-mono tracking-widest text-zinc-400">
              Primary Contact Route (Email)
            </label>
            <input
              type="email"
              className="w-full bg-[#0c0e12]/60 border border-zinc-900 text-zinc-500 px-3 py-2 rounded-lg font-mono text-xs"
              value={userProfile?.email || ''}
              disabled
            />
            <p className="text-[8px] font-mono text-zinc-500 mt-1">
              [!] Security credential locked dynamically.
            </p>
          </div>

          <div className="space-y-1 text-left">
            <label className="text-[9px] uppercase font-mono tracking-widest text-[#f97316] font-bold">
              Distribution HQ
            </label>
            <input
              type="text"
              className="w-full bg-[#0c0e12] border border-white/[0.08] text-zinc-200 px-3 py-2 rounded-lg focus:outline-none focus:border-[#f97316] font-mono text-xs"
              value={userProfile.label_headquarters || ''}
              onChange={(e) => patchLabelProfile({ label_headquarters: e.target.value })}
              placeholder="e.g. New York, NY"
            />
          </div>

          <div className="space-y-1 text-left">
            <label className="text-[9px] uppercase font-mono tracking-widest text-[#f97316] font-bold">
              Founded Year
            </label>
            <input
              type="text"
              className="w-full bg-[#0c0e12] border border-white/[0.08] text-zinc-200 px-3 py-2 rounded-lg focus:outline-none focus:border-[#f97316] font-mono text-xs"
              value={userProfile.label_founded_year || ''}
              onChange={(e) => patchLabelProfile({ label_founded_year: e.target.value })}
              placeholder="e.g. 2018"
            />
          </div>

          <div className="space-y-1 text-left">
            <label className="text-[9px] uppercase font-mono tracking-widest text-[#f97316] font-bold">
              Roster Count
            </label>
            <input
              type="text"
              className="w-full bg-[#0c0e12] border border-white/[0.08] text-zinc-200 px-3 py-2 rounded-lg focus:outline-none focus:border-[#f97316] font-mono text-xs"
              value={userProfile.label_roster_count || ''}
              onChange={(e) => patchLabelProfile({ label_roster_count: e.target.value })}
              placeholder="e.g. 14"
            />
          </div>

          <div className="space-y-1 text-left">
            <label className="text-[9px] uppercase font-mono tracking-widest text-[#f97316] font-bold">
              Security Pin
            </label>
            <input
              type="password"
              maxLength={4}
              className="w-full bg-[#0c0e12] border border-white/[0.08] text-zinc-200 px-3 py-2 rounded-lg focus:outline-none focus:border-[#f97316] font-mono text-xs tracking-widest"
              value={userProfile.label_security_pin || ''}
              onChange={(e) =>
                patchLabelProfile({ label_security_pin: e.target.value.replace(/\D/g, '') })
              }
              placeholder="****"
            />
          </div>

          <div className="space-y-1 text-left md:col-span-2">
            <label className="text-[9px] uppercase font-mono tracking-widest text-[#f97316] font-bold">
              Default Band Roster (Comma-Separated)
            </label>
            <input
              type="text"
              className="w-full bg-[#0c0e12] border border-white/[0.08] text-zinc-200 px-3 py-2 rounded-lg focus:outline-none focus:border-[#f97316] font-mono text-xs"
              value={bandRosterInput}
              onChange={(e) => {
                const val = e.target.value;
                setBandRosterInput(val);
                patchLabelProfile({
                  label_band_roster: val
                    .split(',')
                    .map((x) => x.trim())
                    .filter(Boolean),
                });
              }}
              placeholder="e.g. TOMB MOLD, SANGUISUGABOGG, GOREGRIND SICKNESS"
            />
            <p className="text-[8.5px] text-zinc-500 font-mono">
              Input active roster keys separated by commas for internal mapping.
            </p>
          </div>

          <div className="space-y-1 text-left md:col-span-2">
            <label className="text-[9px] uppercase font-mono tracking-widest text-[#f97316] font-bold">
              Associated Imprints &amp; Sub-Labels
            </label>
            <input
              type="text"
              className="w-full bg-[#0c0e12] border border-white/[0.08] text-zinc-200 px-3 py-2 rounded-lg focus:outline-none focus:border-[#f97316] font-mono text-xs"
              value={subLabelsInput}
              onChange={(e) => {
                const val = e.target.value;
                setSubLabelsInput(val);
                patchLabelProfile({
                  label_sub_labels: val
                    .split(',')
                    .map((x) => x.trim())
                    .filter(Boolean),
                });
              }}
              placeholder="e.g. Gore Grind Imprints, Special Series"
            />
          </div>
        </div>
      </div>

      {/* SECTION C: LOGISTICS & OPERATIONS */}
      <div className="space-y-4 bg-[#090a0f] p-4 rounded-2xl border border-white/[0.08]">
        <h4 className="text-[10px] uppercase font-mono tracking-widest text-[#f97316] font-bold">
          [ Section C: Merchant Logistics &amp; Legal Registry ]
        </h4>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div className="space-y-1 text-left">
            <label className="text-[9px] uppercase font-mono tracking-widest text-zinc-400">
              Legal Entity Classification
            </label>
            <select
              value={userProfile.label_legal_entity_type || 'LLC'}
              onChange={(e) => patchLabelProfile({ label_legal_entity_type: e.target.value })}
              className="w-full bg-[#0c0e12] border border-white/[0.08] text-zinc-200 px-3 py-2 rounded-lg focus:outline-none focus:border-[#f97316] font-mono text-xs"
            >
              {[
                'SOLE_PROPRIETORSHIP',
                'LLC',
                'C_CORP',
                'S_CORP',
                'LTD',
                'GMBH',
                'BV',
                'SAS_SARL',
                'PTY_LTD',
                'KK',
                'PARTNERSHIP',
                'NON_PROFIT',
                'OTHER',
              ].map((t, tIdx) => (
                <option key={`${t}-${tIdx}`} value={t} className="bg-black text-xs">
                  {t.replace(/_/g, ' ')}
                </option>
              ))}
            </select>
          </div>

          <div className="space-y-1 text-left">
            <label className="text-[9px] uppercase font-mono tracking-widest text-[#f97316] font-bold">
              Tax ID / VAT / EIN
            </label>
            <input
              type="text"
              className="w-full bg-[#0c0e12] border border-white/[0.08] text-zinc-200 px-3 py-2 rounded-lg focus:outline-none focus:border-[#f97316] font-mono text-xs"
              value={userProfile.label_tax_registration_number || ''}
              onChange={(e) =>
                patchLabelProfile({ label_tax_registration_number: e.target.value })
              }
              placeholder="e.g. VAT / GST / EIN / Business Tax ID"
            />
          </div>

          <div className="space-y-1 text-left md:col-span-2">
            <label className="text-[9px] uppercase font-mono tracking-widest text-zinc-400">
              Global Distro / Fulfillment Model
            </label>
            <select
              value={userProfile.label_master_distro_model || 'IN_HOUSE_FULFILLMENT'}
              onChange={(e) => patchLabelProfile({ label_master_distro_model: e.target.value })}
              className="w-full bg-[#0c0e12] border border-white/[0.08] text-zinc-200 px-3 py-2 rounded-lg focus:outline-none focus:border-[#f97316] font-mono text-xs select-none"
            >
              {[
                'IN_HOUSE_FULFILLMENT',
                'THIRD_PARTY_DISTRIBUTION',
                'PRINT_ON_DEMAND_DROP_SHIP',
              ].map((t, tIdx) => (
                <option key={`${t}-${tIdx}`} value={t} className="bg-black text-xs">
                  {t.replace(/_/g, ' ')}
                </option>
              ))}
            </select>
          </div>

          <div className="space-y-1 text-left">
            <label className="text-[9px] uppercase font-mono tracking-widest text-zinc-400">
              Shipping Origin Postal / ZIP Code
            </label>
            <input
              type="text"
              className="w-full bg-[#0c0e12] border border-white/[0.08] text-zinc-200 px-3 py-2 rounded-lg focus:outline-none focus:border-[#f97316] font-mono text-xs"
              value={userProfile.label_shipping_postal_code || ''}
              onChange={(e) => patchLabelProfile({ label_shipping_postal_code: e.target.value })}
              placeholder="e.g. SW1A 1AA, 10115, or 78701"
            />
          </div>

          <div className="space-y-1 text-left">
            <label className="text-[9px] uppercase font-mono tracking-widest text-zinc-400">
              Fulfillment Shipping Country / Region
            </label>
            <select
              value={
                userProfile.label_shipping_country === 'GLOBAL' ||
                userProfile.label_shipping_country === 'EU'
                  ? userProfile.label_shipping_country
                  : normalizeCountryCode(userProfile.label_shipping_country || 'US', 'US')
              }
              onChange={(e) => patchLabelProfile({ label_shipping_country: e.target.value })}
              className="w-full bg-[#0c0e12] border border-white/[0.08] text-zinc-200 px-3 py-2 rounded-lg focus:outline-none focus:border-[#f97316] font-mono text-xs"
            >
              <option value="GLOBAL" className="bg-black">
                Global / Worldwide
              </option>
              <option value="EU" className="bg-black">
                European Union (EU)
              </option>
              {COUNTRIES.map((c) => (
                <option key={c.code} value={c.code} className="bg-black">
                  {c.name} ({c.code})
                </option>
              ))}
            </select>
          </div>
        </div>
      </div>

      {/* SECTION D: ACQUISITIONS & CONTRACTS */}
      <div className="space-y-4 bg-[#090a0f] p-4 rounded-2xl border border-white/[0.08]">
        <h4 className="text-[10px] uppercase font-mono tracking-widest text-[#f97316] font-bold">
          [ Section D: Acquisition Splitting Ledger ]
        </h4>

        <div className="space-y-3">
          <div className="flex justify-between items-center bg-[#07090d] p-3 border border-zinc-900 rounded-lg">
            <label className="text-[9.5px] uppercase font-mono tracking-widest text-[#f97316] font-bold">
              Default Contract Split Percentage
            </label>
            <div className="text-xs font-mono font-black text-zinc-200 bg-zinc-900 px-2.5 py-1 rounded border border-zinc-800">
              LABEL:{' '}
              <span className="text-[#f97316]">
                {userProfile.label_default_contract_split ?? 50}%
              </span>{' '}
              / ARTIST:{' '}
              <span className="text-[#00ffcc]">
                {100 - (userProfile.label_default_contract_split ?? 50)}%
              </span>
            </div>
          </div>

          <input
            type="range"
            min="0"
            max="100"
            step="5"
            className="w-full accent-[#f97316] cursor-pointer h-2 bg-zinc-900 rounded-lg appearance-none"
            value={userProfile.label_default_contract_split ?? 50}
            onChange={(e) =>
              patchLabelProfile({ label_default_contract_split: Number(e.target.value) })
            }
          />
          <p className="text-[8.5px] text-zinc-500 font-mono uppercase">
            [ DRAG TO EDIT DEFAULT SPLIT. ALL DIRECT STOREFRONT TRANSACTIONS AUTOMATICALLY ROUTED
            BASED ON THESE VALUES. ]
          </p>

          <div className="space-y-1 text-left mt-3 pt-2">
            <label className="text-[9px] uppercase font-mono tracking-widest text-zinc-400">
              Digital Accreditation Scheme
            </label>
            <select
              value={
                userProfile.label_digital_accreditation_scheme ||
                'LABEL_PROVIDES_INDEPENDENT_CODES'
              }
              onChange={(e) =>
                patchLabelProfile({ label_digital_accreditation_scheme: e.target.value })
              }
              className="w-full bg-[#0c0e12] border border-white/[0.08] text-zinc-200 px-3 py-2 rounded-lg focus:outline-none focus:border-[#f97316] font-mono text-xs select-none"
            >
              {['LABEL_PROVIDES_INDEPENDENT_CODES', 'PLATFORM_GENERATES_AUTOMATICALLY'].map(
                (t, tIdx) => (
                  <option key={`${t}-${tIdx}`} value={t} className="bg-black text-xs">
                    {t.replace(/_/g, ' ')}
                  </option>
                )
              )}
            </select>
          </div>
        </div>
      </div>

      {/* SECTION E: TAXONOMY */}
      <div className="space-y-4 bg-[#090a0f] p-4 rounded-2xl border border-white/[0.08]">
        <h4 className="text-[10px] uppercase font-mono tracking-widest text-[#f97316] font-bold">
          [ Section E: Label&apos;s Genre Preferences ]
        </h4>

        <div className="space-y-4">
          {[
            {
              name: 'CLUSTER 01: EXTREME METAL',
              genres: [
                'DEATH METAL',
                'SLAMMING BDM',
                'BRUTAL DEATH METAL',
                'BRUTAL DEATHCORE',
                'TECHNICAL BDM',
                "DEATH N' ROLL",
                'TECH DEATH',
                'BLASTING BDM',
                'GRINDCORE',
                'DEATHGRIND',
                'GOREGRIND/PORNOGRIND',
                'THRASH METAL',
                'DEATH THRASH',
                'MELODIC DEATH',
                'OSDM',
                'DOOM',
                'BLACK METAL',
                'BLACKENED DEATH',
                'SYMPHONIC BLACK',
                'DEATHCORE',
                'PROGRESSIVE DEATH',
              ],
            },
            {
              name: 'CLUSTER 02: ROCK/HEAVY METAL',
              genres: [
                'TRADITIONAL HEAVY METAL',
                'DOOM METAL',
                'STONER METAL',
                'SLUDGE METAL',
                'STONER ROCK',
                'PROG METAL',
                'POWER METAL',
                'ALTERNATIVE ROCK',
                'GOTHIC ROCK',
                'HARD ROCK',
                'NEW WAVE',
                'FOLK METAL',
                'AVANT-GARDE',
                'DJENT',
                'MATHCORE',
                'MATH ROCK',
                'SHOE GAZE',
                'NOISE ROCK',
                'INDIE ROCK',
                'NU METAL',
              ],
            },
            {
              name: 'CLUSTER 03: HARDCORE',
              genres: [
                'TRADITIONAL HARDCORE',
                'METALCORE',
                'BEATDOWN',
                'YOUTH CREW',
                'FASTCORE',
                'POST HARDCORE',
                'MELODIC HARDCORE',
                'SKRAMZ/SCREAMO',
                'POWER VIOLENCE',
                'MINCECORE',
              ],
            },
            {
              name: 'CLUSTER 04: PUNK/ALTERNATIVE',
              genres: [
                'PUNK ROCK',
                'POP PUNK',
                'MATH ROCK',
                'MIDWEST EMO',
                'SKATE PUNK',
                'MELODIC PUNK',
                'INDIE PUNK',
                'POST PUNK',
                'GRUNGE',
              ],
            },
            {
              name: 'CLUSTER 05: INDUSTRIAL/EDM',
              genres: [
                'EBM',
                'SYNTHWAVE',
                'DARKWAVE/COLD WAVE',
                'AGGROTECH/TERROR EBM',
                'TECHNO',
                'INDUSTRIAL METAL',
                'DUBSTEP',
                'DRUM & BASS',
                'GABBER/HARDSTYLE',
                'BREAKCORE',
                'HARSH NOISE WALL',
                'WITCH HOUSE',
              ],
            },
            {
              name: 'CLUSTER 06: HIP HOP/RAP',
              genres: [
                'UNDERGROUND RAP',
                'TRAP',
                'BOOM BAP',
                'PHONK',
                'DRILL',
                'CLOUD RAP',
                'EXPERIMENTAL',
                'GRIME',
              ],
            },
          ].map((cluster, idx) => {
            const currentGenres: string[] = userProfile.label_genres || [];
            const activeInCluster = cluster.genres.filter((genre) =>
              currentGenres.includes(genre)
            );
            const isExpanded = !!expandedClusters[cluster.name];

            return (
              <div
                key={`${cluster.name}-${idx}`}
                className="p-3 bg-black border border-zinc-900 rounded-xl space-y-3"
              >
                <button
                  type="button"
                  onClick={() =>
                    setExpandedClusters((prev) => {
                      const wasExpanded = !!prev[cluster.name];
                      return { [cluster.name]: !wasExpanded };
                    })
                  }
                  className="w-full flex items-center justify-between text-left select-none group cursor-pointer"
                >
                  <div className="flex items-center gap-2">
                    <span className="text-[8.5px] font-mono text-zinc-400 font-bold uppercase tracking-wider group-hover:text-[#f97316] transition-colors">
                      {cluster.name}
                    </span>
                    {activeInCluster.length > 0 && (
                      <span className="text-[8px] font-mono bg-[#f97316]/10 border border-[#f97316]/20 text-[#f97316] px-1.5 py-0.5 rounded-full leading-none">
                        {activeInCluster.length} ACTIVE
                      </span>
                    )}
                  </div>
                  <span className="text-[10px] font-mono text-zinc-500 group-hover:text-zinc-400 transition-colors">
                    {isExpanded ? '[ COLLAPSE ]' : '[ EXPAND ]'}
                  </span>
                </button>

                {isExpanded && (
                  <div className="flex flex-wrap gap-1.5 pt-1 animate-fade-in">
                    {cluster.genres.map((genre, gIdx) => {
                      const isActive = currentGenres.includes(genre);
                      return (
                        <button
                          key={`${genre}-${gIdx}`}
                          type="button"
                          onClick={() => {
                            const updated = isActive
                              ? currentGenres.filter((x) => x !== genre)
                              : [...currentGenres, genre];
                            patchLabelProfile({ label_genres: updated });
                          }}
                          className={`px-2 py-0.5 text-[8px] font-mono uppercase tracking-wider rounded border transition-all cursor-pointer ${
                            isActive
                              ? 'bg-[#f97316]/15 border-[#f97316] text-[#f97316] shadow-sm shadow-[#f97316]/10'
                              : 'bg-[#0a0c10] border-zinc-900 text-zinc-500 hover:border-zinc-800 hover:text-zinc-400'
                          }`}
                        >
                          {genre}
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>

      {/* SECTION F: MERCHANT KEYS */}
      <div className="space-y-4 bg-[#090a0f] p-4 rounded-2xl border border-white/[0.08]">
        <h4 className="text-[10px] uppercase font-mono tracking-widest text-[#f97316] font-bold">
          [ Section F: Merchant Payout Accounts &amp; OAuth Connections ]
        </h4>

        <SharedPayoutsBillingPanel
          workspace="label"
          role="label"
          userProfile={userProfile}
          clearanceLevel={activeClearanceLevel}
          showClearanceLockoutBanner
        >
          {/* PayPal Area */}
          <div className="p-4 bg-black border border-zinc-900 rounded-xl space-y-3">
            <div className="flex items-center justify-between border-b border-zinc-900 pb-2">
              <div className="flex items-center gap-1.5">
                <Banknote className="w-4 h-4 text-sky-400" />
                <span className="text-[10px] font-mono text-white font-bold uppercase">
                  PayPal Business Wallet
                </span>
              </div>
              <span
                className={`px-2 py-0.5 rounded font-mono text-[8.5px] font-bold ${
                  userProfile.label_paypal_connected && userProfile.paypal_email
                    ? 'bg-emerald-500/10 text-emerald-400 border border-emerald-500/30'
                    : 'bg-zinc-900 text-zinc-500 border border-zinc-800'
                }`}
              >
                {userProfile.label_paypal_connected && userProfile.paypal_email
                  ? '● LIVE SYNCED'
                  : '○ DISCONNECTED'}
              </span>
            </div>

            {userProfile.paypal_email ? (
              <div className="space-y-2.5 pt-1">
                <div className="flex items-center justify-between bg-[#0c0e12] border border-zinc-900 p-3 rounded-lg text-left">
                  <div className="min-w-0">
                    <span className="text-[8.5px] font-mono text-zinc-500 uppercase tracking-wider block">
                      Connected PayPal Account
                    </span>
                    <span className="text-xs font-mono text-sky-400 font-bold truncate block">
                      {userProfile.paypal_email}
                    </span>
                  </div>
                  <button
                    type="button"
                    disabled={activeClearanceLevel < 5}
                    onClick={() => {
                      patchLabelProfile({
                        paypal_email: '',
                        label_paypal_connected: false,
                      });
                      notify('PayPal Account disconnected.');
                    }}
                    className="text-[9.5px] font-mono text-red-400 hover:text-red-300 font-bold px-2.5 py-1.5 bg-red-950/20 border border-red-950/40 rounded transition cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
                  >
                    Disconnect
                  </button>
                </div>
              </div>
            ) : (
              <div className="pt-2">
                <button
                  type="button"
                  disabled={activeClearanceLevel < 5}
                  onClick={() => {
                    setLabelOAuthProcessor({ id: 'paypal', name: 'PayPal' });
                    setLabelOAuthStep(0);
                  }}
                  className="w-full py-2.5 bg-sky-500 hover:bg-sky-400 text-white font-mono font-bold uppercase text-[9.5px] tracking-widest rounded-lg flex items-center justify-center gap-1.5 transition duration-150 cursor-pointer shadow-md shadow-sky-500/10 disabled:bg-zinc-800 disabled:text-zinc-500 disabled:cursor-not-allowed disabled:shadow-none"
                >
                  <Banknote className="w-3.5 h-3.5" />
                  Connect PayPal via OAuth
                </button>
              </div>
            )}
          </div>

          {/* Deferred Checkbox */}
          <div className="flex items-center gap-2.5 p-1 text-left">
            <input
              id="payment-deferred-switch"
              type="checkbox"
              checked={!!userProfile.label_setup_payment_later}
              onChange={(e) =>
                patchLabelProfile({ label_setup_payment_later: e.target.checked })
              }
              className="w-4 h-4 rounded accent-[#f97316] bg-[#0c0e12] border-zinc-900 cursor-pointer"
            />
            <label
              htmlFor="payment-deferred-switch"
              className="text-[10px] font-mono text-zinc-400 uppercase tracking-wider cursor-pointer"
            >
              Deferred: setup direct checking gateways at payout phase
            </label>
          </div>
        </SharedPayoutsBillingPanel>
      </div>
    </SettingsShell>
  );
};
