import { getSupabase } from '../../../supabase';
import React, { useState } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import {
  Activity,
  Plus,
  X,
  TrendingUp,
  PlayCircle,
  PlaySquare,
  Trash2,
  Heart,
} from 'lucide-react';
import { UploadClipModal } from './UploadClipModal';
import {
  calculateClipsDashboardStats,
  isClipOwnedByActiveIdentity,
} from '../utils/clipsPersistenceService';
import { PHOTO_PIT_FALLBACK_SVG } from '../../../utils/imageFallbacks';
import { resolveObsidianWorkspaceTheme } from '../../../utils/obsidianWorkspaceTheme';

export interface ClipsOverlaysModalProps {
  showClipsAnalyticsModal: boolean;
  setShowClipsAnalyticsModal: (val: boolean) => void;
  showMyClipsModal: boolean;
  setShowMyClipsModal: (val: boolean) => void;
  showUploadClipModal: boolean;
  setShowUploadClipModal: (val: boolean) => void;
  activeClipComments: any;
  setActiveClipComments: (val: any) => void;
  activeClipShare: any;
  setActiveClipShare: (val: any) => void;
  activeClipMetrics: any;
  setActiveClipMetrics: (val: any) => void;
  clips: any[];
  setClips?: React.Dispatch<React.SetStateAction<any[]>>;
  deleteClip?: (id: string) => void;
  newClipTitle: string;
  setNewClipTitle: (val: string) => void;
  newClipCaption: string;
  setNewClipCaption: (val: string) => void;
  newClipVideoUrl: string;
  setNewClipVideoUrl: (val: string) => void;
  newClipSongTitle: string;
  setNewClipSongTitle: (val: string) => void;
  newClipBandName: string;
  setNewClipBandName: (val: string) => void;
  newClipTags: string;
  setNewClipTags: (val: string) => void;
  selectedClipFile: File | null;
  setSelectedClipFile: (val: File | null) => void;
  userProfile: any;
  activeBand?: any;
  portalRole?: string;
  triggerNotification?: (msg: string) => void;
}

export const ClipsOverlaysModal: React.FC<ClipsOverlaysModalProps> = ({
  showClipsAnalyticsModal,
  setShowClipsAnalyticsModal,
  showMyClipsModal,
  setShowMyClipsModal,
  showUploadClipModal,
  setShowUploadClipModal,
  clips,
  setClips,
  deleteClip,
  newClipTitle,
  setNewClipTitle,
  newClipCaption,
  setNewClipCaption,
  newClipVideoUrl,
  setNewClipVideoUrl,
  newClipSongTitle,
  setNewClipSongTitle,
  newClipBandName,
  setNewClipBandName,
  newClipTags,
  setNewClipTags,
  selectedClipFile,
  setSelectedClipFile,
  userProfile,
  activeBand,
  portalRole,
  triggerNotification,
}) => {
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const obsidianTheme = resolveObsidianWorkspaceTheme(portalRole, userProfile?.active_workspace);
  const dashboardStats = calculateClipsDashboardStats(
    clips,
    userProfile?.id,
    userProfile,
    activeBand,
    portalRole
  );
  const myClipsList = dashboardStats.activeClips;

  const myRealClips = clips.filter((c) =>
    isClipOwnedByActiveIdentity(c, userProfile, activeBand, portalRole)
  );

  return (
    <>
      {/* Clips Analytics Modal */}
      <AnimatePresence>
        {showClipsAnalyticsModal && (
          <motion.div
            key="clips-analytics-modal-backdrop"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 bg-black/85 backdrop-blur-md z-[10010] flex items-center justify-center p-4"
            onClick={() => setShowClipsAnalyticsModal(false)}
          >
            <motion.div
              initial={{ scale: 0.95, opacity: 0, y: 10 }}
              animate={{ scale: 1, opacity: 1, y: 0 }}
              exit={{ scale: 0.95, opacity: 0, y: 10 }}
              onClick={(e) => e.stopPropagation()}
              className="bg-[#090a0f] border border-white/10 rounded-2xl w-full max-w-2xl overflow-hidden shadow-2xl flex flex-col max-h-[85vh]"
            >
              <div className="flex items-center justify-between px-4 py-3 border-b border-white/10 bg-[#0d0f17] sticky top-0 z-10">
                <span className={`text-xs font-black uppercase tracking-wider flex items-center gap-1.5 font-display ${obsidianTheme.text}`}>
                  <Activity className="w-4 h-4 shrink-0" /> Clips Analytics
                </span>
                <button
                  type="button"
                  onClick={() => setShowClipsAnalyticsModal(false)}
                  aria-label="Close clips analytics"
                  className="text-zinc-400 hover:text-white p-1.5 rounded-full bg-white/[0.04] hover:bg-white/[0.1] border border-white/10 cursor-pointer transition-colors"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="overflow-y-auto no-scrollbar p-4 space-y-4 bg-[#090a0f]">
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                  {[
                    { label: 'Total Views', val: dashboardStats.totalViews.toLocaleString(), color: 'text-white' },
                    { label: 'Avg Engagement', val: dashboardStats.avgEngagementRate, color: obsidianTheme.text },
                    { label: 'Total Likes', val: dashboardStats.totalLikes.toLocaleString(), color: 'text-purple-400' },
                    { label: 'Total Shares', val: dashboardStats.totalShares.toLocaleString(), color: 'text-cyan-400', icon: TrendingUp },
                  ].map((stat, i) => (
                    <div
                      key={`stat-box-${stat.label}-${i}`}
                      className="bg-[#0d0f17] border border-white/10 p-3 rounded-xl flex flex-col items-center justify-center text-center"
                    >
                      <span className="text-[10px] uppercase font-bold text-zinc-500 font-mono tracking-wider">
                        {stat.label}
                      </span>
                      <div className={`text-xl font-black font-mono tabular-nums mt-1 ${stat.color} flex items-center gap-1`}>
                        {stat.icon && <stat.icon className="w-4 h-4" />}
                        {stat.val}
                      </div>
                    </div>
                  ))}
                </div>

                <div className="flex items-center justify-between pt-2 border-t border-white/10 mt-2">
                  <h3 className="text-xs font-black uppercase text-zinc-400 tracking-wider tabular-nums">
                    Published Clips ({myClipsList.length})
                  </h3>
                  <button
                    type="button"
                    onClick={() => {
                      setShowClipsAnalyticsModal(false);
                      setShowUploadClipModal(true);
                    }}
                    className={`flex items-center gap-1.5 text-[10px] uppercase font-bold ${obsidianTheme.text} hover:text-white cursor-pointer transition-colors`}
                  >
                    <Plus className="w-3.5 h-3.5" /> Upload New
                  </button>
                </div>

                <div className="space-y-3">
                  {myClipsList.length === 0 ? (
                    <div className="py-12 flex flex-col items-center justify-center text-center gap-3">
                      <PlaySquare className="w-8 h-8 text-zinc-600" />
                      <p className="text-xs text-zinc-400">No clips published yet for this workspace</p>
                    </div>
                  ) : (
                    myClipsList.map((clip, idx) => {
                      const clipKey = String(clip.id);
                      const isConfirming = confirmDeleteId === clipKey;
                      return (
                        <div
                          key={clip.id ? `dash-clip-${clip.id}-${idx}` : `dash-clip-${idx}`}
                          className="bg-[#0d0f17] border border-zinc-800/80 rounded-xl p-3 flex flex-col sm:flex-row gap-4 items-center"
                        >
                          <div className="w-full sm:w-20 h-32 sm:h-20 bg-zinc-900 rounded-lg shrink-0 relative overflow-hidden flex items-center justify-center">
                            {clip.thumbnailUrl ? (
                              <img src={clip.thumbnailUrl} loading="lazy" decoding="async" className="w-full h-full object-cover opacity-80" alt="" />
                            ) : clip.videoUrl ? (
                              <video src={clip.videoUrl} preload="none" className="w-full h-full object-cover opacity-80" muted playsInline />
                            ) : (
                              <PlayCircle className="w-6 h-6 text-zinc-500" />
                            )}
                            <div className="absolute inset-0 flex items-center justify-center pointer-events-none">
                              <PlayCircle className="w-6 h-6 text-white/50" />
                            </div>
                          </div>
                          <div className="flex-1 min-w-0 w-full space-y-2">
                            <p className="text-xs text-white font-medium truncate">
                              {clip.caption || clip.title || 'Untitled Clip'}
                            </p>
                            <div className="grid grid-cols-4 gap-2 border-t border-white/10 pt-2 tabular-nums">
                              <div className="flex flex-col">
                                <span className="text-[9px] uppercase font-bold text-zinc-500 font-mono">Views</span>
                                <span className="text-xs font-bold font-mono text-white">{Number(clip.views || 0).toLocaleString()}</span>
                              </div>
                              <div className="flex flex-col">
                                <span className="text-[9px] uppercase font-bold text-zinc-500 font-mono">Likes</span>
                                <span className="text-xs font-bold font-mono text-purple-400">{Number(clip.likes || 0).toLocaleString()}</span>
                              </div>
                              <div className="flex flex-col">
                                <span className="text-[9px] uppercase font-bold text-zinc-500 font-mono">Comments</span>
                                <span className={`text-xs font-bold font-mono ${obsidianTheme.text}`}>{Number(clip.comments || 0).toLocaleString()}</span>
                              </div>
                              <div className="flex flex-col">
                                <span className="text-[9px] uppercase font-bold text-zinc-500 font-mono">Shares</span>
                                <span className="text-xs font-bold font-mono text-cyan-400">{Number(clip.shares || 0).toLocaleString()}</span>
                              </div>
                            </div>
                          </div>
                          {deleteClip && (
                            <div className="w-full sm:w-auto mt-2 sm:mt-0 flex sm:flex-col gap-2 shrink-0">
                              <button
                                type="button"
                                onClick={() => {
                                  if (!isConfirming) {
                                    setConfirmDeleteId(clipKey);
                                    setTimeout(() => {
                                      setConfirmDeleteId((prev) => (prev === clipKey ? null : prev));
                                    }, 4000);
                                    return;
                                  }
                                  setConfirmDeleteId(null);
                                  deleteClip(clip.id);
                                }}
                                className={`flex-1 text-[10px] uppercase font-bold border px-3 py-2 rounded-lg transition-colors text-center cursor-pointer ${
                                  isConfirming
                                    ? 'bg-rose-600 border-rose-400 text-white'
                                    : 'bg-rose-950/30 hover:bg-rose-900/40 text-rose-400 border-rose-900/50'
                                }`}
                              >
                                {isConfirming ? 'Confirm?' : 'Delete'}
                              </button>
                            </div>
                          )}
                        </div>
                      );
                    })
                  )}
                </div>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* My Clips Grid Modal */}
      <AnimatePresence>
        {showMyClipsModal && (
          <motion.div
            key="my-clips-modal-backdrop"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 bg-black/85 backdrop-blur-md z-[10010] flex items-center justify-center p-4"
            onClick={() => setShowMyClipsModal(false)}
          >
            <motion.div
              initial={{ scale: 0.95, opacity: 0, y: 10 }}
              animate={{ scale: 1, opacity: 1, y: 0 }}
              exit={{ scale: 0.95, opacity: 0, y: 10 }}
              onClick={(e) => e.stopPropagation()}
              className="bg-[#090a0f] border border-white/10 rounded-2xl w-full max-w-3xl overflow-hidden shadow-2xl flex flex-col max-h-[85vh]"
            >
              <div className="flex items-center justify-between px-4 py-3 border-b border-white/10 bg-[#0d0f17] sticky top-0 z-10">
                <span className={`text-xs font-black uppercase tracking-wider flex items-center gap-1.5 font-display ${obsidianTheme.text}`}>
                  <PlaySquare className="w-4 h-4 shrink-0" /> My Clips
                </span>
                <button
                  type="button"
                  onClick={() => setShowMyClipsModal(false)}
                  aria-label="Close my clips"
                  className="text-zinc-400 hover:text-white p-1.5 rounded-full bg-white/[0.04] hover:bg-white/[0.1] border border-white/10 cursor-pointer transition-colors"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="overflow-y-auto no-scrollbar p-4 bg-[#090a0f] flex-1">
                <div className="grid grid-cols-2 md:grid-cols-3 gap-3">
                  {myRealClips.length === 0 ? (
                    <div className="col-span-full py-16 flex flex-col items-center justify-center text-center gap-4">
                      <div className="w-16 h-16 rounded-full bg-[#0d0f17] border border-white/10 flex items-center justify-center text-zinc-500">
                        <PlaySquare className="w-8 h-8" />
                      </div>
                      <div>
                        <h4 className="text-sm font-bold text-zinc-200">No clips uploaded yet</h4>
                        <p className="text-xs text-zinc-500 mt-1 max-w-xs">
                          Share live performance cuts, breakdowns, or tour promos with the network.
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          setShowMyClipsModal(false);
                          setShowUploadClipModal(true);
                        }}
                        className={`px-4 py-2 ${obsidianTheme.ctaSolid} rounded-xl text-xs font-black uppercase tracking-wider transition-colors cursor-pointer`}
                      >
                        Upload Your First Clip
                      </button>
                    </div>
                  ) : (
                    myRealClips.map((clip, clipIdx) => {
                      const clipKey = String(clip.id);
                      const isConfirming = confirmDeleteId === clipKey;
                      return (
                        <div
                          key={clip.id ? `my-clip-${clip.id}-${clipIdx}` : `my-clip-${clipIdx}`}
                          className={`relative aspect-[9/16] bg-[#0d0f17] rounded-xl overflow-hidden group border border-white/10 ${obsidianTheme.hoverBorder} transition-all`}
                        >
                          {clip.videoUrl ? (
                            <video
                              src={clip.videoUrl}
                              className="w-full h-full object-cover opacity-80 group-hover:opacity-100 transition-opacity"
                              playsInline
                              muted
                              preload="none"
                            />
                          ) : (
                            <img
                              src={clip.thumbnailUrl || PHOTO_PIT_FALLBACK_SVG}
                              loading="lazy"
                              decoding="async"
                              className="w-full h-full object-cover opacity-80 group-hover:opacity-100 transition-opacity"
                              alt={clip.title || 'Clip thumbnail'}
                            />
                          )}
                          <div className="absolute inset-0 bg-gradient-to-t from-black/85 via-black/20 to-transparent" />

                          <div className="absolute bottom-3 left-3 right-3 flex items-end justify-between z-10">
                            <div className="flex flex-col gap-0.5 tabular-nums">
                              <span className="flex items-center gap-1 text-[10px] font-bold font-mono text-white">
                                <PlayCircle className={`w-3 h-3 ${obsidianTheme.text}`} />{' '}
                                {(clip.views || 0).toLocaleString()}
                              </span>
                              <span className="flex items-center gap-1 text-[10px] font-bold font-mono text-white">
                                <Heart className="w-3 h-3 text-purple-400" />{' '}
                                {(clip.likes || 0).toLocaleString()}
                              </span>
                            </div>
                            {clip.audio && (
                              <span className="bg-black/65 px-1.5 py-0.5 rounded text-[8px] font-mono font-bold text-zinc-300 truncate max-w-[80px]">
                                {clip.audio.replace('Original Audio - ', '')}
                              </span>
                            )}
                          </div>

                          {deleteClip && (
                            <div className="absolute top-2 right-2 flex gap-1 z-20">
                              <button
                                type="button"
                                onClick={async (e) => {
                                  e.stopPropagation();
                                  if (!isConfirming) {
                                    setConfirmDeleteId(clipKey);
                                    setTimeout(() => {
                                      setConfirmDeleteId((prev) => (prev === clipKey ? null : prev));
                                    }, 4000);
                                    return;
                                  }
                                  setConfirmDeleteId(null);
                                  await deleteClip(clip.id);
                                }}
                                className={`px-2.5 py-1.5 rounded-full border transition-all shadow-md cursor-pointer flex items-center gap-1 ${
                                  isConfirming
                                    ? 'bg-rose-600 border-rose-400 text-white'
                                    : 'bg-black/80 hover:bg-rose-600 border-zinc-700 text-zinc-300 hover:text-white'
                                }`}
                                title={isConfirming ? 'Click again to confirm deletion' : 'Delete Clip'}
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                                {isConfirming && <span className="text-[10px] font-bold">Confirm?</span>}
                              </button>
                            </div>
                          )}

                          {clip.title && (
                            <div className="absolute top-2 left-2 max-w-[70%] bg-black/70 px-2 py-1 rounded text-[9px] font-bold text-white truncate font-mono z-10">
                              {clip.title}
                            </div>
                          )}
                        </div>
                      );
                    })
                  )}
                </div>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Upload Clip Overlay Modal */}
      {setClips && (
        <UploadClipModal
          showUploadClipModal={showUploadClipModal}
          setShowUploadClipModal={setShowUploadClipModal}
          newClipVideoUrl={newClipVideoUrl}
          setNewClipVideoUrl={setNewClipVideoUrl}
          selectedClipFile={selectedClipFile}
          setSelectedClipFile={setSelectedClipFile}
          newClipCaption={newClipCaption}
          setNewClipCaption={setNewClipCaption}
          newClipTitle={newClipTitle}
          setNewClipTitle={setNewClipTitle}
          newClipSongTitle={newClipSongTitle}
          setNewClipSongTitle={setNewClipSongTitle}
          newClipBandName={newClipBandName}
          setNewClipBandName={setNewClipBandName}
          newClipTags={newClipTags}
          setNewClipTags={setNewClipTags}
          setClips={setClips}
          userProfile={userProfile}
          activeBand={activeBand}
          portalRole={portalRole}
          triggerNotification={triggerNotification}
          getSupabase={getSupabase}
        />
      )}
    </>
  );
};
