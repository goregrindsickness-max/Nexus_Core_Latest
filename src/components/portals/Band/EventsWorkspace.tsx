import React, { useState, useEffect } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { Plus, Minus, Coffee, Square, User, RefreshCw, Edit2, Trash2, MapPin, Clock, Calendar, ChevronDown, ChevronUp, Check, X, FileText, Plane, CheckSquare, Settings, Flame, Compass, Truck, Table, ChevronRight, ChevronLeft, Map, ExternalLink, Shield, AlertTriangle, Play, CloudSun, Cloud, CloudSnow, CloudRain, CloudLightning, Wind, Sun, AlertCircle, Info, Navigation, Fuel, Gauge, DollarSign, Wifi, WifiOff, ShoppingCart, Tag, CheckCircle2, Circle, ArrowRight, Disc, Upload, ArrowRightLeft, Package } from 'lucide-react';
import { AnimatedText, AnimatedCount } from '../../AnimatedElements';
import { V2ExpandableCard } from '../../V2ExpandableCard';
import DrivingDirectionsPanel from './DrivingDirectionsPanel';
import TourWeatherPanel from './TourWeatherPanel';
import ShowsView from './ShowsView';
import CoOpRouteStagingView from './CoOpRouteStagingView';
import TourNotesView from './TourNotesView';
import TourNotesCard from './TourNotesCard';
import BlackBookView from './BlackBookView';
import GuestlistsView from './GuestlistsView';
import SetlistsView from './SetlistsView';
import FlightTrackerModal from './FlightTrackerModal';
import TourChecklistView from './TourChecklistView';
import OnRouteEssentialsView from './OnRouteEssentialsView';
import TourManagerPackageModule from './TourManagerPackageModule';
import CreativesHubView from './CreativesHubView';
import ShowFormModal from './ShowFormModal';
import MasterAudioUploaderModal from './MasterAudioUploaderModal';
import { fetchReleasesFromDatabase } from '../../../services/releasesService';
import { useModalStore } from '../../../store/useModalStore';
import { filterOffersForBand } from '../../../utils/routingOffersHelpers';
import { batchImportShowsFromStops, saveShowFromForm } from '../../../services/showFormPersistence';
import {
  useLocalePreferences,
  formatCurrency,
  formatTimezoneShort,
} from '../../../utils/localePreferences';
import BorderCrossingDrawer, { BorderCrossingAlertPill } from './BorderCrossingDrawer';
import { BorderCrossingLeg, detectBorderCrossings } from '../../../utils/borderCrossingHelpers';

export default function EventsWorkspace(props: any) {
  const {
    activeBand,
    activeDriver,
    activeEventsSection,
    activeShowDisplay,
    addLog,
    busCallTime,
    calculateHaversineDistance,
    checkedPreDriveItems,
    checklistBank,
    checklistItems,
    commitFlightMutation,
    concertBg,
    countdownString,
    currentCoords,
    currentOrNextShow,
    customMpg,
    customNavDestination,
    dashboardV2ActiveNav,
    driveHoursElapsed,
    encodeURIComponent,
    fetchLocalWeather,
    filteredNotes,
    filteredSales,
    filteredShows,
    flights,
    fuelPrice,
    getShowCoordinates,
    getShowWeatherAndWarnings,
    handleDeleteNote,
    handleUpdateNote,
    handleUpdateOffer,
    isCritical,
    isDriverRotationExpanded,
    isEditingBusCall,
    isFuelCalculatorExpanded,
    isInteractiveMapExpanded,
    isOfflineSimActive,
    isOnline,
    isPreDriveChecklistExpanded,
    isTime24Hour,
    isWaypointsExpanded,
    localWeather,
    lockupTime,
    newWaypointName,
    newWaypointType,
    offers,
    onRouteVenueAddress,
    renderTime,
    selectedGuestlistShowId,
    setActiveDriver,
    setActiveEventsSection,
    setActiveTab,
    setAutoExpandShowId,
    setBusCallTime,
    setCheckedPreDriveItems,
    setChecklistBank,
    setChecklistItems,
    setCustomMpg,
    setCustomNavDestination,
    setDashboardV2ActiveNav,
    setDriveHoursElapsed,
    setFlights,
    setFuelPrice,
    setIsDriverRotationExpanded,
    setIsEditingBusCall,
    setIsFuelCalculatorExpanded,
    setIsInteractiveMapExpanded,
    setIsModalOpen,
    setIsOfflineSimActive,
    setIsPreDriveChecklistExpanded,
    setIsTime24Hour,
    setIsWaypointsExpanded,
    setLockupTime,
    setModalType,
    setNewWaypointName,
    setNewWaypointType,
    setSelectedGuestlistShowId,
    setShows,
    setTempBusCallTime,
    setTempLockupTime,
    setUserProfile,
    setVehicleType,
    setVenues,
    setWaypoints,
    showSpecificNotes,
    shows,
    sortedShows,
    tempBusCallTime,
    tempLockupTime,
    totalTableStock,
    totalVanStock,
    triggerNotification,
    undefined,
    userProfile,
    userReviews,
    vehicleType,
    venues,
    waypoints,
    weatherError,
    weatherLoading,
    bandViewMode = 'simple',
    onSwitchToFullCommand,
    setEditingItem,
    filteredInventory,
    setSettingsExpandedSection,
    hasSettleReminder,
    firstShowToSettle,
    setAutoOpenSettlementShowId,
    onOpenTransferModal,
    musicTrackCount,
    hasReleasesWithoutAudio: hasReleasesWithoutAudioProp,
  } = props;

  const { preferences: localePrefs, updatePreferences } = useLocalePreferences();
  const defaultCurrency = activeBand?.currency || localePrefs.currency || 'USD';
  const nextShowTz = formatTimezoneShort(currentOrNextShow?.timezone);

  const isTourManager = props.userProfile?.band_role_mode === 'tour_manager' || props.userProfile?.role?.toLowerCase() === 'tour manager';
  const [showSingleBandCountdownInTM, setShowSingleBandCountdownInTM] = useState(false);
  const [masterPlanningMode, setMasterPlanningMode] = useState<'band' | 'tour_manager'>(() =>
    isTourManager ? 'tour_manager' : 'band'
  );
  useEffect(() => {
    setMasterPlanningMode(isTourManager ? 'tour_manager' : 'band');
  }, [isTourManager]);

  const handleToggleMasterPlanningMode = (next: 'band' | 'tour_manager') => {
    setMasterPlanningMode(next);
    if (props.setUserProfile && props.userProfile) {
      props.setUserProfile((prev: any) =>
        prev ? { ...prev, band_role_mode: next === 'tour_manager' ? 'tour_manager' : 'musician' } : prev
      );
    }
  };
  const [isLaunchChecklistExpanded, setIsLaunchChecklistExpanded] = useState(true);
  const checklistDismissKey = `nexus_band_checklist_dismissed_${activeBand?.id || props.activeBandId || 'default'}`;
  const [isLaunchChecklistDismissed, setIsLaunchChecklistDismissed] = useState<boolean>(() => {
    try {
      return localStorage.getItem(checklistDismissKey) === 'true';
    } catch {
      return false;
    }
  });
  const [isSimpleGuestlistOpen, setIsSimpleGuestlistOpen] = useState(false);
  const [isShowFormModalOpen, setIsShowFormModalOpen] = useState(false);
  const [isMasterAudioUploaderOpen, setIsMasterAudioUploaderOpen] = useState(false);
  const [bandReleasesNeedingAudio, setBandReleasesNeedingAudio] = useState<{ id: string; title: string }[]>([]);
  const [focusedVenueRequest, setFocusedVenueRequest] = useState<{
    venueName: string;
    venueId?: string;
    city?: string;
    nonce: number;
  } | null>(null);

  const resolvedActiveBandId = activeBand?.id || props.activeBandId || '';

  useEffect(() => {
    if (typeof window === 'undefined' || !resolvedActiveBandId) {
      setBandReleasesNeedingAudio([]);
      return;
    }
    let cancelled = false;
    const normBandId = String(resolvedActiveBandId).toLowerCase().trim();
    fetchReleasesFromDatabase('band')
      .then((list) => {
        if (cancelled) return;
        const matched = (Array.isArray(list) ? list : []).filter(
          (rel: any) => String(rel?.band_id || '').toLowerCase().trim() === normBandId
        );
        const needingAudio = matched
          .filter((rel: any) => {
            const hasVaultPath = Boolean(String(rel?.audio_vault_path || '').trim());
            const tracks = Array.isArray(rel?.tracks) ? rel.tracks : [];
            const hasTrackAudio = tracks.some((t: any) =>
              Boolean(String(t?.audioUrl || t?.previewUrl || t?.url || '').trim())
            );
            return !hasVaultPath && !hasTrackAudio;
          })
          .map((rel: any) => ({
            id: String(rel.id),
            title: String(rel.title || 'Untitled Release'),
          }));
        setBandReleasesNeedingAudio(needingAudio);
      })
      .catch(() => {
        if (!cancelled) setBandReleasesNeedingAudio([]);
      });
    return () => {
      cancelled = true;
    };
  }, [resolvedActiveBandId, musicTrackCount]);

  const preseededReleases = Array.isArray(activeBand?.releases)
    ? activeBand.releases
    : Array.isArray(activeBand?.discography)
      ? activeBand.discography
      : [];
  const hasPreseededReleasesWithoutAudio =
    preseededReleases.length > 0 &&
    (Number(musicTrackCount || 0) === 0 ||
      preseededReleases.some((rel: any) => {
        const hasVault = Boolean(String(rel?.audio_vault_path || rel?.audio_url || '').trim());
        const tracks = Array.isArray(rel?.tracks) ? rel.tracks : [];
        const hasTrackUrl = tracks.some((t: any) =>
          Boolean(String(t?.audioUrl || t?.previewUrl || t?.url || '').trim())
        );
        return !hasVault && !hasTrackUrl;
      }));

  const hasReleasesWithoutAudio =
    typeof hasReleasesWithoutAudioProp === 'boolean'
      ? hasReleasesWithoutAudioProp
      : bandReleasesNeedingAudio.length > 0 || hasPreseededReleasesWithoutAudio;
  const firstReleaseNeedingAudioId = bandReleasesNeedingAudio[0]?.id || null;

  const safeTableStock = Math.max(0, Number(totalTableStock) || 0);
  const safeVanStock = Math.max(0, Number(totalVanStock) || 0);
  const totalInventory = safeTableStock + safeVanStock;
  const skuCount = Array.isArray(filteredInventory) ? filteredInventory.length : 0;
  const hasActiveShow = Boolean(currentOrNextShow);
  const tableStockPercent = totalInventory > 0 ? Math.round((safeTableStock / totalInventory) * 100) : 0;
  const showCriticalTableWarning = hasActiveShow && Boolean(isCritical);

  const handleOpenAddMerch = () => {
    setDashboardV2ActiveNav?.('MERCH');
    setEditingItem?.(null);
    setActiveTab?.('add-item');
  };

  const handleOpenTransferToTable = () => {
    if (typeof onOpenTransferModal === 'function') {
      onOpenTransferModal();
    } else {
      useModalStore.getState().openTransferModal();
    }
  };

  const handleOpenMusicAction = () => {
    if (hasReleasesWithoutAudio) {
      setIsMasterAudioUploaderOpen(true);
      return;
    }
    setIsMasterAudioUploaderOpen(true);
  };

  const handleOpenCountOut = () => {
    if (!firstShowToSettle?.id) return;
    setAutoOpenSettlementShowId?.(firstShowToSettle.id);
    setActiveTab?.('shows');
  };

  useEffect(() => {
    if (props.pendingOpenShowsForm) {
      setIsShowFormModalOpen(true);
      props.setPendingOpenShowsForm?.(false);
    }
  }, [props.pendingOpenShowsForm]);

  const openUnifiedShowModal = () => {
    setIsShowFormModalOpen(true);
  };
  const bandScopedOffers = React.useMemo(
    () => filterOffersForBand(offers, resolvedActiveBandId, props.blockedPromoters || []),
    [offers, resolvedActiveBandId, props.blockedPromoters]
  );

  const checklistSteps = [
    {
      id: 'profile',
      title: '1. Complete Band Profile & Links',
      subtitle: 'Add bio, homebase, logo, or streaming links',
      completed: Boolean(
        (activeBand?.bio || '').trim() ||
        (activeBand?.homebase || activeBand?.city || '').trim() ||
        (activeBand?.streaming_url || activeBand?.spotify || activeBand?.spotify_url || activeBand?.bandcamp || activeBand?.bandcamp_url || '').trim()
      ),
      onClick: () => {
        setDashboardV2ActiveNav?.('SETTINGS');
        triggerNotification?.('Opening Band Profile & Links...');
      },
    },
    {
      id: 'show',
      title: '2. Add First Show / Flyer',
      subtitle: 'Schedule a show or scan a flyer to populate dates',
      completed: (filteredShows || shows || []).length > 0,
      onClick: () => {
        openUnifiedShowModal();
      },
    },
    {
      id: 'merch',
      title: '3. Stock Merch Table',
      subtitle: 'Add shirts, vinyl, or stickers for POS & storefront',
      completed: (filteredInventory || []).length > 0,
      onClick: () => {
        setDashboardV2ActiveNav?.('MERCH');
        setEditingItem?.(null);
        setActiveTab?.('add-item');
      },
    },
    {
      id: 'stripe',
      title: '4. Connect Stripe Payouts',
      subtitle: 'Enable direct card & storefront payouts',
      completed: Boolean(activeBand?.stripe_account_id || userProfile?.stripe_account_id),
      onClick: () => {
        setSettingsExpandedSection?.('processors');
        setActiveTab?.('settings');
      },
    },
  ];
  const completedStepsCount = checklistSteps.filter((s) => s.completed).length;
  const allChecklistStepsComplete = completedStepsCount === checklistSteps.length;
  const totalShows = (filteredShows || shows || []).length;

  React.useEffect(() => {
    if (allChecklistStepsComplete) {
      setIsLaunchChecklistExpanded(false);
    }
  }, [allChecklistStepsComplete]);

  React.useEffect(() => {
    try {
      setIsLaunchChecklistDismissed(localStorage.getItem(checklistDismissKey) === 'true');
    } catch {
      setIsLaunchChecklistDismissed(false);
    }
  }, [checklistDismissKey]);

  const [activeBorderLeg, setActiveBorderLeg] = useState<BorderCrossingLeg | null>(null);
  const borderCrossingSummary = React.useMemo(
    () => detectBorderCrossings(sortedShows || filteredShows || []),
    [sortedShows, filteredShows]
  );

  const renderUpcomingCalendarBody = () => (
    <div className="bg-[#0e1014] border-t border-zinc-900 p-4 space-y-3">
      <div className="flex justify-between items-center pb-2 border-b border-zinc-900 relative z-10">
        <div className="flex items-center gap-2">
          <span className="w-2 h-2 rounded-full bg-[#00ffcc] animate-pulse shadow-[0_0_8px_#00ffcc]" />
          <span className="text-[10px] font-mono uppercase text-[#00ffcc] font-black tracking-widest flex items-center gap-1">
            ACTIVE CALENDAR STOPS
          </span>
        </div>
        <div className="flex items-center gap-2.5">
          <button
            type="button"
            onClick={() => {
              openUnifiedShowModal();
            }}
            className="p-1 hover:bg-[#00ffcc]/10 text-[#00ffcc] rounded-md transition-colors cursor-pointer"
            title="Add Show Leg"
          >
            <Plus className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={() => setDashboardV2ActiveNav('EVENTS')}
            className="text-[10.5px] font-mono text-zinc-500 hover:text-white transition-colors cursor-pointer"
          >
            Total Shows: {filteredShows.length}
          </button>
        </div>
      </div>

      <div className="space-y-3 text-left relative z-10">
        {(() => {
          const todayStr = new Date().toISOString().split('T')[0];
          const upcomingStops = (sortedShows || []).filter((s: any) => {
            if (!s) return false;
            const sDate = s.date || s.show_date;
            if (sDate && String(sDate).split('T')[0] < todayStr) return false;
            if (s.additional_notes && String(s.additional_notes).includes('"archived":true')) return false;
            return true;
          });
          if (totalShows === 0 || upcomingStops.length === 0) {
            return (
              <button
                type="button"
                onClick={() => {
                  openUnifiedShowModal();
                }}
                className="w-full p-4 bg-black/80 hover:bg-[#10b981]/10 border border-dashed border-[#10b981]/40 hover:border-[#10b981] rounded-xl flex items-center justify-between gap-3 transition-all cursor-pointer group"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <div className="w-11 h-11 rounded-lg border border-dashed border-[#10b981]/45 group-hover:border-[#10b981] flex items-center justify-center shrink-0 text-[#10b981] bg-[#10b981]/10">
                    <Plus className="w-5 h-5" />
                  </div>
                  <div className="text-left min-w-0">
                    <h4 className="text-xs font-mono font-black uppercase tracking-wider text-[#10b981] group-hover:text-emerald-300">
                      + REGISTER FIRST SHOW
                    </h4>
                    <span className="text-[10px] font-mono text-zinc-400 block mt-0.5">
                      Add a date, venue, or flyer to unlock countdowns &amp; door guestlists
                    </span>
                  </div>
                </div>
                <ArrowRight className="w-4 h-4 text-[#10b981] shrink-0 group-hover:translate-x-0.5 transition-transform" />
              </button>
            );
          }

          const displayedUpcoming = upcomingStops.slice(0, 3);
          return displayedUpcoming.map((show: any, index: number) => {
            if (show) {
              const borderLeg = borderCrossingSummary.byNextShowId[show.id];
              const prevDisplayed = index > 0 ? displayedUpcoming[index - 1] : null;
              const shouldShowBorderPill =
                Boolean(borderLeg) &&
                ((prevDisplayed && prevDisplayed.id === borderLeg.fromShow.id) ||
                  (index === 0 &&
                    borderLeg.daysUntilCrossing >= 0 &&
                    borderLeg.daysUntilCrossing <= 21));
              const { month, day, weekday } = (() => {
                try {
                  const d = new Date(show.date + 'T00:00:00');
                  if (isNaN(d.getTime())) {
                    return { month: 'TBD', day: '??', weekday: '' };
                  }
                  return {
                    month: d.toLocaleDateString(undefined, { month: 'short' }).toUpperCase(),
                    day: d.toLocaleDateString(undefined, { day: 'numeric' }),
                    weekday: d.toLocaleDateString(undefined, { weekday: 'short' })
                  };
                } catch (e) {
                  return { month: 'TBD', day: '??', weekday: '' };
                }
              })();
              const isActive = currentOrNextShow?.id === show.id;
              const stId = (show.show_type || '').toLowerCase();
              const isFestival = !!show.festival_name || stId.includes('festival') || stId.includes('fest');
              const isSupport = stId.includes('support');
              const colorTheme = (() => {
                if (isFestival) {
                  return {
                    borderClass: isActive ? 'border-emerald-500/40' : 'border-emerald-500/20 hover:border-emerald-500/40',
                    badgeClass: 'bg-emerald-500/10 text-emerald-400 border border-emerald-500/20',
                    dateBadgeClass: isActive ? 'bg-emerald-500/15 border-emerald-500/30 text-emerald-300' : 'bg-emerald-950/40 border-emerald-900/60 text-emerald-400',
                    label: 'Festival Set',
                  };
                } else if (isSupport) {
                  return {
                    borderClass: isActive ? 'border-amber-500/40' : 'border-amber-500/20 hover:border-amber-500/40',
                    badgeClass: 'bg-amber-500/10 text-amber-400 border border-amber-500/20',
                    dateBadgeClass: isActive ? 'bg-amber-500/15 border-amber-500/30 text-amber-300' : 'bg-amber-950/40 border-emerald-900/60 text-amber-400',
                    label: 'Support Set',
                  };
                } else {
                  return {
                    borderClass: isActive ? 'border-purple-500/40' : 'border-purple-500/20 hover:border-purple-500/40',
                    badgeClass: 'bg-purple-500/10 text-purple-400 border border-purple-500/20',
                    dateBadgeClass: isActive ? 'bg-purple-500/15 border-purple-500/30 text-purple-300' : 'bg-purple-950/40 border-purple-900/60 text-purple-400',
                    label: 'Headline Set',
                  };
                }
              })();
              return (
                <React.Fragment key={show.id ? `cal-show-${show.id}-${index}` : `cal-show-${index}`}>
                {shouldShowBorderPill && borderLeg && (
                  <BorderCrossingAlertPill
                    leg={borderLeg}
                    activeBandId={resolvedActiveBandId}
                    onClick={(leg) => setActiveBorderLeg(leg)}
                    compact
                  />
                )}
                <div
                  onClick={() => {
                    setSelectedGuestlistShowId(show.id);
                    setAutoExpandShowId(show.id);
                    setActiveTab('shows');
                    triggerNotification(`Focus stop: ${show.festival_name || show.name}`);
                  }}
                  className={`p-3 rounded-xl flex items-center justify-between transition-all duration-200 cursor-pointer select-none border group hover:translate-x-0.5 hover:shadow-md ${isActive ? 'border-[#00ffd0]/40 shadow-sm shadow-[#00ffd0]/5 ring-1 ring-[#00ffd0]/20' : `${colorTheme.borderClass}`}`}
                  style={{ backgroundColor: '#111111' }}
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <div className={`w-11 h-12 rounded-lg flex flex-col items-center justify-center shrink-0 leading-none transition-all border font-mono ${colorTheme.dateBadgeClass}`}>
                      <span className="text-[7.5px] font-black tracking-widest uppercase">{month}</span>
                      <span className="text-sm font-display font-black mt-1 leading-none">{day}</span>
                    </div>

                    <div className="min-w-0 space-y-0.5">
                      <h4 className="text-[11.5px] font-bold text-white tracking-wide truncate group-hover:text-[#00ffcc] transition-colors">
                        {show.festival_name || show.name}
                      </h4>
                      <div className="flex items-center gap-1.5 text-[8.5px] font-mono text-zinc-400 leading-none">
                        <span className="text-[#00ffd0] font-semibold">{weekday}</span>
                        <span className="text-zinc-600">•</span>
                        {show.city ? (
                          <span className="truncate max-w-[125px] flex items-center gap-0.5 hover:text-zinc-300 transition-colors">
                            <MapPin className="w-2.5 h-2.5 shrink-0 text-zinc-500" /> {show.city}{show.state_province ? `, ${show.state_province}` : ''}{show.country ? ` (${show.country})` : ''}
                          </span>
                        ) : (
                          <span className="truncate max-w-[125px]">{show.festival_name ? show.name : 'Headline Set'}</span>
                        )}
                      </div>
                    </div>
                  </div>

                  <div className="flex flex-col items-end gap-1 shrink-0 ml-2">
                    {isActive ? (
                      <span className="text-[7px] font-mono font-black tracking-widest bg-emerald-500/15 text-[#00ffd0] border border-emerald-500/35 px-1.5 py-0.5 rounded uppercase leading-none animate-pulse">
                        ACTIVE
                      </span>
                    ) : (
                      <span className={`text-[7px] font-mono font-bold tracking-wider px-1.5 py-0.5 rounded border ${colorTheme.badgeClass}`}>
                        {colorTheme.label}
                      </span>
                    )}

                    {show.revenue ? (
                      <span className="text-[10px] text-[#00ffcc] font-mono font-bold mt-0.5">
                        {formatCurrency(show.revenue, show.settlement_currency || show.currency || defaultCurrency, { maximumFractionDigits: 0 })}
                      </span>
                    ) : (
                      <span className="text-[8.5px] font-mono text-zinc-500 tracking-wider">PLANNING</span>
                    )}
                  </div>
                </div>
                </React.Fragment>
              );
            }
            return null;
          });
        })()}
      </div>
    </div>
  );

  return (
    <div className="flex flex-col gap-0">
                    {/* TOUR MANAGER MODE MODULE OR SINGLE BAND COUNTDOWN */}
                    {isTourManager && !showSingleBandCountdownInTM && bandViewMode === 'simple' ? (
                      <div className="p-4" id="tm-tour-package-planning-module">
                        <TourManagerPackageModule
                          userProfile={props.userProfile}
                          activeBand={activeBand}
                          triggerNotification={triggerNotification}
                          addLog={addLog}
                          onSwitchToSingleBandView={() => setShowSingleBandCountdownInTM(true)}
                        />
                      </div>
                    ) : (
                    <div className="p-4">
                      {isTourManager && (
                        <div className="mb-2 flex items-center justify-between p-2 rounded-xl bg-amber-500/10 border border-amber-500/30">
                          <span className="text-[10px] font-mono text-amber-300 font-bold uppercase flex items-center gap-1.5">
                            <Compass className="w-3.5 h-3.5 text-amber-400" />
                            Viewing Single Band Countdown View
                          </span>
                          <button
                            type="button"
                            onClick={() => setShowSingleBandCountdownInTM(false)}
                            className="px-2.5 py-1 rounded bg-amber-500 hover:bg-amber-400 text-black font-mono font-bold text-[9.5px] uppercase tracking-wider transition-colors cursor-pointer"
                          >
                            ← Return to Tour Package Planner
                          </button>
                        </div>
                      )}
                      <div className="relative overflow-hidden rounded-2xl border border-zinc-800 bg-[#13161d] p-5 shadow-lg group">
                        {/* Background Image */}
                        <div className="absolute inset-0 bg-cover bg-center bg-no-repeat opacity-30 mix-blend-luminosity pointer-events-none" style={{
        backgroundImage: `url(${concertBg})`
      }} />
                        <div className="absolute inset-0 bg-gradient-to-t from-[#13161d]/95 via-[#13161d]/85 to-[#13161d]/30 pointer-events-none" />

                        <div className="relative z-10 space-y-4">
                          <div className="flex justify-between items-start text-left">
                            <div>
                              <span className="text-[8px] font-mono text-zinc-500 uppercase tracking-wider block">NEXT STOP VENUE</span>
                              <h3 className="text-lg font-display font-black text-white drop-shadow-md tracking-tight uppercase leading-snug">
                                {activeShowDisplay}
                              </h3>
                              {currentOrNextShow && <span className="text-[10px] text-[#00ffcc] font-mono font-bold tracking-wider block mt-0.5">
                                  {new Date(currentOrNextShow.date).toLocaleDateString(undefined, {
                weekday: 'long',
                month: 'short',
                day: 'numeric',
                year: 'numeric'
              })}{nextShowTz ? ` • ${nextShowTz}` : ''}
                                </span>}
                            </div>
                            <span className="bg-[#181a21]/90 backdrop-blur-sm border border-zinc-700 text-zinc-300 text-[8.5px] px-1.5 py-0.5 rounded font-mono font-semibold uppercase whitespace-nowrap">
                              {currentOrNextShow ? 'ACTIVE SHOW' : 'NO ACTIVE SHOW'}
                            </span>
                          </div>

                          {hasSettleReminder && firstShowToSettle && (
                            <div className="rounded-xl border border-amber-500/40 bg-amber-500/10 px-3 py-2.5 flex items-center justify-between gap-2.5 text-left">
                              <div className="flex items-center gap-2 min-w-0">
                                <AlertTriangle className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                                <div className="min-w-0">
                                  <span className="text-[8.5px] font-mono font-black uppercase tracking-widest text-amber-400 block leading-none">
                                    UNCLOSED COUNT
                                  </span>
                                  <span className="text-[11px] font-sans font-semibold text-amber-100 block truncate mt-0.5">
                                    {firstShowToSettle.festival_name || firstShowToSettle.venue || firstShowToSettle.name || 'Recent Show'}
                                  </span>
                                </div>
                              </div>
                              <button
                                type="button"
                                onClick={handleOpenCountOut}
                                className="px-2.5 py-1.5 rounded-lg bg-amber-400 hover:bg-amber-300 text-black font-mono font-black text-[9.5px] uppercase tracking-wider transition-colors cursor-pointer shrink-0 whitespace-nowrap"
                              >
                                Count Out
                              </button>
                            </div>
                          )}

                          {currentOrNextShow ? (
                            <>
                              {/* Countdown Pill Box */}
                              <div className="bg-[#141111] border border-[#2e3444]/40 rounded-xl p-3 flex flex-col items-center justify-center text-center shadow-inner">
                                <span className="text-[8px] font-mono text-zinc-455 uppercase tracking-widest block mb-0.5 font-bold">EST. SHOWTIME COUNTDOWN</span>
                                <span className="text-xs font-mono font-black text-[#00ffcc] tracking-wider animate-pulse flex items-center gap-1.5 justify-center">
                                  <span className="w-1.5 h-1.5 rounded-full bg-[#00ffcc] animate-ping inline-block" />
                                  {countdownString}
                                </span>
                              </div>

                              {/* Bus Call Times Section */}
                              <div className="bg-[#141111] border border-zinc-800 rounded-xl p-3 px-4.5 text-left shadow-lg">
                                {isEditingBusCall ? <div className="space-y-3 py-1">
                                    <div className="flex items-center justify-between">
                                      <span className="text-[7.5px] font-mono text-purple-300 uppercase block font-black">EDIT TIMINGS</span>
                                      <button type="button" onClick={() => {
                    const next = !isTime24Hour;
                    setIsTime24Hour(next);
                    updatePreferences({ timeFormat: next ? '24h' : '12h' });
                    localStorage.setItem('tour_time_is_24h', String(next));
                  }} className="text-[8px] font-mono font-bold text-purple-400 bg-zinc-900 px-1.5 py-0.5 rounded border border-zinc-800 hover:bg-zinc-800">
                                        Use {isTime24Hour ? "12h" : "24h"} format
                                      </button>
                                    </div>
                                    <div className="grid grid-cols-2 gap-3">
                                      <div className="space-y-1">
                                        <label className="text-[8px] font-mono text-zinc-400 block uppercase font-bold">Bus Call:</label>
                                        <input type="time" value={tempBusCallTime} onChange={e => setTempBusCallTime(e.target.value)} className="w-full bg-[#1c1829] border border-zinc-850 rounded px-2 py-1 text-[11px] text-zinc-100 font-mono focus:outline-none focus:ring-1 focus:ring-purple-500" />
                                      </div>
                                      <div className="space-y-1">
                                        <label className="text-[8px] font-mono text-zinc-400 block uppercase font-bold">Lockup / Load-out:</label>
                                        <input type="time" value={tempLockupTime} onChange={e => setTempLockupTime(e.target.value)} className="w-full bg-[#1c1829] border border-zinc-850 rounded px-2 py-1 text-[11px] text-zinc-100 font-mono focus:outline-none focus:ring-1 focus:ring-purple-500" />
                                      </div>
                                    </div>
                                    <div className="flex justify-end gap-2 pt-1.5 border-t border-zinc-900">
                                      <button type="button" onClick={() => setIsEditingBusCall(false)} className="text-[8.5px] font-mono text-zinc-400 hover:text-zinc-200 bg-zinc-900 px-2.5 py-1 rounded border border-zinc-850 transition-all flex items-center gap-1 cursor-pointer">
                                        <X className="w-3 h-3" /> Cancel
                                      </button>
                                      <button type="button" onClick={() => {
                    setBusCallTime(tempBusCallTime);
                    setLockupTime(tempLockupTime);
                    localStorage.setItem('tour_bus_call_time', tempBusCallTime);
                    localStorage.setItem('tour_lockup_time', tempLockupTime);
                    setIsEditingBusCall(false);
                  }} className="text-[8.5px] font-mono text-[#00ffcc] hover:text-[#00ffcc]/80 bg-purple-950/80 px-2.5 py-1 rounded border border-purple-800 transition-all flex items-center gap-1 cursor-pointer">
                                        <Check className="w-3 h-3" /> Save
                                      </button>
                                    </div>
                                  </div> : <div className="flex justify-between items-center w-full">
                                    <div className="flex items-center gap-2">
                                      <Coffee className="w-4 h-4 text-purple-400 animate-pulse" />
                                      <div className="text-left leading-tight">
                                        <span className="text-[7.5px] font-mono text-purple-300 uppercase block font-black">BUS CALL LOAD-OUT</span>
                                        <span className="text-[10px] text-zinc-200 font-sans font-semibold">
                                          {renderTime(busCallTime)} Sharp Tonight
                                        </span>
                                      </div>
                                    </div>
                                    <div className="flex items-center gap-2">
                                      <span className="text-[8.5px] font-mono font-bold text-purple-400 bg-purple-950/45 px-2 py-0.5 rounded border border-purple-900/30">
                                        Lockup call at {renderTime(lockupTime)}
                                      </span>
                                      
                                      <div className="flex items-center gap-1 pl-1">
                                        <button type="button" onClick={() => {
                      const nextVal = !isTime24Hour;
                      setIsTime24Hour(nextVal);
                      updatePreferences({ timeFormat: nextVal ? '24h' : '12h' });
                      localStorage.setItem('tour_time_is_24h', String(nextVal));
                    }} title={`Switch to ${isTime24Hour ? "12" : "24"} hour format`} className="text-[8px] font-mono font-bold text-zinc-400 hover:text-[#00ffcc] bg-zinc-900/30 hover:bg-zinc-800/55 px-1.5 py-0.5 rounded transition-all border border-zinc-800/40">
                                          {isTime24Hour ? "24H" : "12H"}
                                        </button>
                                        
                                        <button type="button" onClick={() => {
                      setTempBusCallTime(busCallTime);
                      setTempLockupTime(lockupTime);
                      setIsEditingBusCall(true);
                    }} title="Edit Bus Call & Lockup Times" className="text-zinc-500 hover:text-[#00ffcc] hover:bg-zinc-800/40 transition-all p-1 rounded font-mono">
                                          <Edit2 className="w-3 h-3" />
                                        </button>
                                      </div>
                                    </div>
                                  </div>}
                              </div>
                            </>
                          ) : (
                            <div className="space-y-2">
                              <button
                                type="button"
                                onClick={() => {
                                  openUnifiedShowModal();
                                }}
                                className="w-full flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-xl bg-[#10b981] hover:bg-emerald-400 border border-emerald-400/60 text-black font-mono font-black text-[10.5px] uppercase tracking-wider transition-all cursor-pointer shadow-[0_0_16px_rgba(16,185,129,0.28)]"
                              >
                                <Plus className="w-3.5 h-3.5 shrink-0 stroke-[2.5]" />
                                <span>ADD SHOW / FLYER</span>
                              </button>
                              <div className="grid grid-cols-3 gap-2">
                                <button
                                  type="button"
                                  onClick={() => setDashboardV2ActiveNav?.('SALES')}
                                  className="flex items-center justify-center gap-1.5 px-2.5 py-2 rounded-xl bg-black/85 hover:bg-zinc-900 border border-zinc-700 hover:border-[#10b981]/50 text-zinc-100 font-mono font-bold text-[10px] uppercase tracking-wider transition-all cursor-pointer whitespace-nowrap"
                                >
                                  <ShoppingCart className="w-3.5 h-3.5 shrink-0 text-[#10b981]" />
                                  <span className="truncate">Quick POS</span>
                                </button>
                                <button
                                  type="button"
                                  onClick={handleOpenAddMerch}
                                  className="flex items-center justify-center gap-1.5 px-2.5 py-2 rounded-xl bg-black/85 hover:bg-zinc-900 border border-zinc-700 hover:border-[#00ffcc]/50 text-zinc-100 font-mono font-bold text-[10px] uppercase tracking-wider transition-all cursor-pointer whitespace-nowrap"
                                >
                                  <Tag className="w-3.5 h-3.5 shrink-0 text-[#00ffcc]" />
                                  <span className="truncate">+ Merch</span>
                                </button>
                                <button
                                  type="button"
                                  onClick={handleOpenMusicAction}
                                  title={
                                    hasReleasesWithoutAudio
                                      ? 'Attach master audio tracks to your existing releases'
                                      : 'Upload or create a new release'
                                  }
                                  className="flex items-center justify-center gap-1.5 px-2.5 py-2 rounded-xl bg-black/85 hover:bg-zinc-900 border border-zinc-700 hover:border-purple-400/60 text-zinc-100 font-mono font-bold text-[10px] uppercase tracking-wider transition-all cursor-pointer whitespace-nowrap"
                                >
                                  {hasReleasesWithoutAudio ? (
                                    <Upload className="w-3.5 h-3.5 shrink-0 text-purple-400" />
                                  ) : (
                                    <Disc className="w-3.5 h-3.5 shrink-0 text-purple-400" />
                                  )}
                                  <span className="truncate">
                                    {hasReleasesWithoutAudio ? 'Upload Audio' : '+ Release'}
                                  </span>
                                </button>
                              </div>
                            </div>
                          )}

                          {/* Table Merchandise Stock Progress (3-State Meter) */}
                          {totalInventory === 0 ? (
                            <div
                              className="bg-zinc-900/75 border border-zinc-800 rounded-xl p-3.5 mt-2 flex flex-col gap-2 cursor-pointer hover:border-zinc-700 transition-all shadow-lg"
                              onClick={() => {
                                setActiveTab?.('inventory');
                                triggerNotification?.('Opening full Merch Inventory...');
                              }}
                            >
                              <div className="flex justify-between text-xs items-center gap-2">
                                <span className="text-zinc-300 font-sans flex items-center gap-2 font-semibold">
                                  <Package className="w-4 h-4 text-zinc-400 shrink-0" />
                                  Table Stock (Active Merch Area)
                                </span>
                                <span className="font-mono text-xs font-bold text-zinc-400 shrink-0">
                                  0%
                                </span>
                              </div>
                              <div className="w-full bg-zinc-950 rounded-full h-2 overflow-hidden border border-zinc-800/80">
                                <div className="h-full rounded-full bg-zinc-600 transition-all duration-500" style={{ width: '0%' }} />
                              </div>
                              <div className="flex items-center justify-between gap-2 pt-0.5">
                                <p className="text-[9.5px] text-zinc-400 font-mono">
                                  No merch cataloged yet{skuCount > 0 ? ` · ${skuCount} SKU${skuCount === 1 ? '' : 's'} at 0 pcs` : ''}
                                </p>
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    handleOpenAddMerch();
                                  }}
                                  className="px-2.5 py-1 rounded-lg bg-zinc-800 hover:bg-zinc-700 border border-zinc-600 text-zinc-100 font-mono font-bold text-[9.5px] uppercase tracking-wider transition-colors cursor-pointer shrink-0 whitespace-nowrap"
                                >
                                  + Add Merch
                                </button>
                              </div>
                            </div>
                          ) : safeVanStock > 0 && safeTableStock === 0 ? (
                            <div
                              className="bg-[#131d22]/85 border border-emerald-500/30 rounded-xl p-3.5 mt-2 flex flex-col gap-2 cursor-pointer hover:border-[#00ffcc]/55 transition-all shadow-lg"
                              onClick={() => {
                                setActiveTab?.('inventory');
                                triggerNotification?.('Opening full Merch Inventory...');
                              }}
                            >
                              <div className="flex justify-between text-xs items-center gap-2">
                                <span className="text-zinc-200 font-sans flex items-center gap-2 font-semibold">
                                  <Truck className="w-4 h-4 text-[#00ffcc] shrink-0" />
                                  Table Stock (Active Merch Area)
                                </span>
                                <span className="font-mono text-[10px] font-bold text-emerald-400 shrink-0">
                                  IN STORAGE
                                </span>
                              </div>
                              <div className="w-full bg-zinc-900 rounded-full h-2 overflow-hidden">
                                <div className="h-full rounded-full bg-emerald-500/40 transition-all duration-500" style={{ width: '100%' }} />
                              </div>
                              <div className="flex items-center justify-between gap-2 pt-0.5 flex-wrap">
                                <p className="text-[9.5px] text-emerald-200/90 font-mono">
                                  {safeVanStock} pcs in Van/Storage · 0 on table
                                </p>
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    handleOpenTransferToTable();
                                  }}
                                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#00ffcc]/15 hover:bg-[#00ffcc]/25 border border-[#00ffcc]/45 text-[#00ffcc] font-mono font-bold text-[9.5px] uppercase tracking-wider transition-colors cursor-pointer shrink-0 whitespace-nowrap"
                                >
                                  <ArrowRightLeft className="w-3 h-3 shrink-0" />
                                  Transfer to Table
                                </button>
                              </div>
                            </div>
                          ) : (
                            <div
                              className="bg-[#1c2230]/75 border border-[#00ffcc]/30 rounded-xl p-3.5 mt-2 flex flex-col gap-2 cursor-pointer hover:border-[#00ffcc]/65 transition-all shadow-lg"
                              onClick={() => {
                                setActiveTab?.('inventory');
                                triggerNotification?.('Opening full Merch Inventory...');
                              }}
                            >
                              <div className="flex justify-between text-xs items-start gap-2">
                                <span className="text-zinc-300 font-sans flex items-center gap-2 font-semibold">
                                  <Table className="w-4 h-4 text-[#00ffcc] shrink-0" />
                                  Table Stock (Active Merch Area)
                                </span>
                                <span
                                  className={`font-mono text-xs font-bold text-right flex flex-col items-end shrink-0 ${
                                    showCriticalTableWarning ? 'text-amber-400' : 'text-emerald-400'
                                  }`}
                                >
                                  <span>{tableStockPercent}%</span>
                                  <span className="text-[8.5px] text-zinc-400 font-normal mt-0.5 leading-none">
                                    {safeTableStock} on table · {safeVanStock} in van
                                  </span>
                                </span>
                              </div>
                              {/* Progress Bar */}
                              <div className="w-full bg-zinc-900 rounded-full h-2 overflow-hidden">
                                <div
                                  className={`h-full rounded-full transition-all duration-500 ${
                                    showCriticalTableWarning ? 'bg-amber-500 animate-pulse' : 'bg-[#00ffcc]'
                                  }`}
                                  style={{ width: `${tableStockPercent}%` }}
                                />
                              </div>
                              {showCriticalTableWarning ? (
                                <div className="text-[8.5px] font-mono text-amber-400 font-bold uppercase tracking-wider flex items-center gap-1.5 mt-0.5 bg-amber-500/10 p-1.5 rounded border border-amber-500/20">
                                  <AlertTriangle className="w-3 h-3 shrink-0" />
                                  WARNING: CRITICAL TABLE INVENTORY LEVELS
                                </div>
                              ) : (
                                <p className="text-[8.5px] text-zinc-500 font-mono mt-0.5">
                                  {safeTableStock} on table · {safeVanStock} in van — ready for purchase.
                                </p>
                              )}
                            </div>
                          )}
                          
                          {/* Show specific notes panel (if any) */}
                          {showSpecificNotes.length > 0 && <div className="bg-amber-500/5 border border-amber-500/15 rounded-xl p-3 space-y-1.5 text-left">
                              <span className="text-[8.5px] font-mono text-amber-500 uppercase tracking-widest font-black flex items-center gap-1 leading-none">
                                <FileText className="w-3 h-3 shrink-0" />
                                SHOW NOTES / DIRECTIVES ({showSpecificNotes.length})
                              </span>
                              <div className="space-y-1">
                                {showSpecificNotes.slice(0, 2).map((note, nIdx) => <div key={note.id ? `note-${note.id}-${nIdx}` : `note-${nIdx}`} className="text-[10.5px] text-zinc-300 font-sans leading-normal border-l-2 border-amber-500 pl-2">
                                    {note.text}
                                  </div>)}
                              </div>
                            </div>}
                        </div>
                      </div>
                    </div>
                    )}

                    {bandViewMode === 'simple' ? (
                      <div className="px-4 pb-6 space-y-5">
                        {/* Collapsible 4-Step Band Launch Checklist (auto-collapses into dismissible bar at 4/4) */}
                        {!isLaunchChecklistDismissed && (
                          <div className="rounded-2xl border border-[#10b981]/35 bg-black overflow-hidden shadow-lg">
                            {allChecklistStepsComplete && !isLaunchChecklistExpanded ? (
                              <div className="px-4 py-2.5 flex items-center justify-between gap-2 bg-[#10b981]/10">
                                <button
                                  type="button"
                                  onClick={() => setIsLaunchChecklistExpanded(true)}
                                  className="flex items-center gap-2 text-left cursor-pointer min-w-0 flex-1"
                                >
                                  <CheckCircle2 className="w-4 h-4 text-[#10b981] shrink-0" />
                                  <span className="text-[11px] font-mono font-black uppercase tracking-widest text-[#10b981] truncate">
                                    4/4 ESSENTIALS COMPLETE ✓
                                  </span>
                                  <ChevronDown className="w-3.5 h-3.5 text-[#10b981]/80 shrink-0" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => {
                                    setIsLaunchChecklistDismissed(true);
                                    try {
                                      localStorage.setItem(checklistDismissKey, 'true');
                                    } catch {}
                                  }}
                                  title="Dismiss checklist banner"
                                  className="p-1 rounded-md text-zinc-400 hover:text-white hover:bg-zinc-900 transition-colors cursor-pointer shrink-0"
                                >
                                  <X className="w-3.5 h-3.5" />
                                </button>
                              </div>
                            ) : (
                              <>
                                <div className="w-full px-4 py-3 flex items-center justify-between bg-[#10b981]/10 border-b border-zinc-900/80">
                                  <button
                                    type="button"
                                    onClick={() => setIsLaunchChecklistExpanded((prev) => !prev)}
                                    className="flex items-center justify-between flex-1 min-w-0 cursor-pointer text-left"
                                  >
                                    <div className="flex items-center gap-2.5 min-w-0">
                                      <span className="w-2 h-2 rounded-full bg-[#10b981] shadow-[0_0_8px_#10b981] shrink-0" />
                                      <div className="min-w-0">
                                        <span className="text-[11px] font-mono font-black uppercase tracking-widest text-[#10b981] block truncate">
                                          {allChecklistStepsComplete ? '4/4 ESSENTIALS COMPLETE ✓' : 'Band Launch Checklist'}
                                        </span>
                                        <span className="text-[9.5px] font-mono text-zinc-400">
                                          {completedStepsCount} of 4 essentials complete
                                        </span>
                                      </div>
                                    </div>
                                    <div className="flex items-center gap-2 text-[9px] font-mono font-bold text-zinc-400 shrink-0 ml-2">
                                      <span>{Math.round((completedStepsCount / 4) * 100)}%</span>
                                      {isLaunchChecklistExpanded ? (
                                        <ChevronUp className="w-4 h-4 text-[#10b981]" />
                                      ) : (
                                        <ChevronDown className="w-4 h-4 text-[#10b981]" />
                                      )}
                                    </div>
                                  </button>
                                  {allChecklistStepsComplete && (
                                    <button
                                      type="button"
                                      onClick={() => {
                                        setIsLaunchChecklistDismissed(true);
                                        try {
                                          localStorage.setItem(checklistDismissKey, 'true');
                                        } catch {}
                                      }}
                                      title="Dismiss checklist banner"
                                      className="ml-2 p-1 rounded-md text-zinc-400 hover:text-white hover:bg-zinc-900 transition-colors cursor-pointer shrink-0"
                                    >
                                      <X className="w-3.5 h-3.5" />
                                    </button>
                                  )}
                                </div>

                                {isLaunchChecklistExpanded && (
                                  <div className="p-3 space-y-2 bg-black">
                                    {checklistSteps.map((step) => (
                                      <button
                                        key={step.id}
                                        type="button"
                                        onClick={step.onClick}
                                        className={`w-full p-3 rounded-xl border flex items-center justify-between gap-3 text-left transition-all cursor-pointer ${
                                          step.completed
                                            ? 'bg-emerald-950/15 border-[#10b981]/30 opacity-80 hover:opacity-100'
                                            : 'bg-[#090b0f] border-zinc-800 hover:border-[#10b981]/50'
                                        }`}
                                      >
                                        <div className="flex items-center gap-3 min-w-0">
                                          {step.completed ? (
                                            <CheckCircle2 className="w-4 h-4 text-[#10b981] shrink-0" />
                                          ) : (
                                            <Circle className="w-4 h-4 text-zinc-500 shrink-0" />
                                          )}
                                          <div className="min-w-0">
                                            <span className={`text-xs font-bold block truncate ${step.completed ? 'text-emerald-300 line-through' : 'text-white'}`}>
                                              {step.title}
                                            </span>
                                            <span className="text-[10px] font-mono text-zinc-500 block truncate">
                                              {step.subtitle}
                                            </span>
                                          </div>
                                        </div>
                                        <ChevronRight className="w-4 h-4 text-zinc-500 shrink-0" />
                                      </button>
                                    ))}
                                  </div>
                                )}
                              </>
                            )}
                          </div>
                        )}

                        {/* Upcoming Show Calendar (Directly Expanded in Simple View) */}
                        <div className="rounded-2xl border border-[#10b981]/25 bg-black overflow-hidden shadow-lg">
                          <div className="px-4 py-3 bg-gradient-to-r from-emerald-950/40 via-black to-black border-b border-zinc-900 flex items-center justify-between">
                            <h3 className="text-xs font-display font-black text-[#10b981] uppercase tracking-widest">
                              Upcoming Show Calendar
                            </h3>
                            <button
                              type="button"
                              onClick={() => {
                                openUnifiedShowModal();
                              }}
                              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#10b981]/15 hover:bg-[#10b981]/25 border border-[#10b981]/40 text-[#10b981] text-[9.5px] font-mono font-bold uppercase tracking-wider cursor-pointer"
                            >
                              <Plus className="w-3 h-3" />
                              Add Show
                            </button>
                          </div>
                          {renderUpcomingCalendarBody()}
                        </div>

                        {/* Day-of-Show Essentials: Setlist Manager & Guest List Manager directly */}
                        <div className="space-y-4">
                          <div className="px-4 py-2.5 bg-gradient-to-r from-zinc-800/50 via-[#0d0d0d] to-black border-l-4 border-[#10b981] rounded-r-md">
                            <h3 className="text-xs font-display font-black text-zinc-200 uppercase tracking-widest">
                              Day-of-Show Essentials
                            </h3>
                          </div>

                          <div className="rounded-2xl border border-zinc-800 bg-black overflow-hidden">
                            <div className="px-4 py-2.5 border-b border-zinc-900 bg-[#080a0d] flex items-center justify-between">
                              <span className="text-[10.5px] font-mono font-black uppercase tracking-widest text-white">
                                Setlist Manager
                              </span>
                              <span className="text-[9px] font-mono uppercase tracking-wider text-[#10b981]">
                                Rehearsal &amp; Live Ready
                              </span>
                            </div>
                            <SetlistsView
                              shows={filteredShows || shows}
                              onBack={() => {}}
                              triggerNotification={triggerNotification}
                              addLog={addLog}
                              bandName={activeBand?.name || 'Artist'}
                              activeBandId={activeBand?.id || props.activeBandId}
                              embedded={true}
                            />
                          </div>

                          <div className="rounded-2xl border border-zinc-800 bg-black overflow-hidden">
                            <button
                              type="button"
                              onClick={() => setIsSimpleGuestlistOpen((prev) => !prev)}
                              className="w-full px-4 py-3 bg-[#080a0d] hover:bg-zinc-950 flex items-center justify-between gap-2 transition-colors cursor-pointer text-left border-b border-zinc-900"
                            >
                              <div className="flex items-center gap-2.5 min-w-0">
                                <User className="w-4 h-4 text-[#10b981] shrink-0" />
                                <div className="min-w-0">
                                  <span className="text-[10.5px] font-mono font-black uppercase tracking-widest text-white block">
                                    Guest List Manager
                                  </span>
                                  <span className="text-[9.5px] font-mono text-zinc-500 block truncate">
                                    {totalShows === 0
                                      ? 'Master VIP / Advance List ready — copy to any show once booked'
                                      : 'Manage door comps, VIP/AAA passes & rapid check-ins'}
                                  </span>
                                </div>
                              </div>
                              <div className="flex items-center gap-2 shrink-0">
                                <span className="text-[8.5px] font-mono uppercase tracking-wider px-2 py-0.5 rounded border border-zinc-800 text-zinc-400">
                                  {totalShows === 0 ? 'Master VIP' : `${totalShows} ${totalShows === 1 ? 'Show' : 'Shows'}`}
                                </span>
                                {isSimpleGuestlistOpen ? (
                                  <ChevronUp className="w-4 h-4 text-zinc-400" />
                                ) : (
                                  <ChevronDown className="w-4 h-4 text-zinc-400" />
                                )}
                              </div>
                            </button>
                            {(totalShows > 0 || isSimpleGuestlistOpen) && (
                              <GuestlistsView
                                shows={filteredShows || shows}
                                setShows={setShows}
                                onBack={() => {}}
                                triggerNotification={triggerNotification}
                                addLog={addLog}
                                initialShowId={selectedGuestlistShowId}
                                bandName={activeBand?.name || 'Artist'}
                                activeBandId={activeBand?.id || props.activeBandId}
                                activeBand={activeBand}
                                embedded={true}
                              />
                            )}
                          </div>
                        </div>

                        {/* Switch to Full Command Banner */}
                        {onSwitchToFullCommand && (
                          <button
                            type="button"
                            onClick={onSwitchToFullCommand}
                            className="w-full p-4 rounded-2xl border border-[#00ffcc]/30 bg-[#0c1016] hover:bg-[#101720] hover:border-[#00ffcc]/60 transition-all flex items-center justify-between gap-3 text-left cursor-pointer group"
                          >
                            <div>
                              <span className="text-[11px] font-sans font-bold text-zinc-200 block">
                                Need Tour Routing Mapbox, Multi-Band Tours, Flight Tracker &amp; Black Book?
                              </span>
                              <span className="text-[10px] font-mono font-black text-[#00ffcc] uppercase tracking-wider mt-1 inline-flex items-center gap-1 group-hover:translate-x-0.5 transition-transform">
                                Switch to Full Command <ArrowRight className="w-3 h-3" />
                              </span>
                            </div>
                          </button>
                        )}
                      </div>
                    ) : (
                    <>
                    {/* V2 Tour Notes Card */}
                    <div className="bg-black pb-2">
                      {props.renderTourNotesCard ? props.renderTourNotesCard() : <TourNotesCard {...props} />}
                    </div>

                    {/* ALWAYS VISIBLE INTERACTIVE MAP */}
                    <div className="px-5 py-2.5 bg-black" id="events-workspace-always-visible-map">
                      <ShowsView shows={filteredShows} setShows={setShows} sales={filteredSales} triggerNotification={triggerNotification} addLog={addLog} setModalType={setModalType} setIsModalOpen={setIsModalOpen} onBack={() => {}} hideBackButton={true} onlyMap={true} disableScrollToTop={true} activeBandId={props.activeBandId || activeBand?.id} bandName={activeBand?.name} activeBand={activeBand} userProfile={props.userProfile} />
                    </div>

                    
                    {/* CLUSTER: MASTER PLANNING & SCHEDULING */}
                    <div className="px-5 py-3.5 bg-gradient-to-r from-emerald-950/40 via-black to-black border-l-4 border-emerald-500 mt-6 mb-2 rounded-r-md flex flex-wrap items-center justify-between gap-3">
                      <h3 className="text-xs font-display font-black text-emerald-400 uppercase tracking-widest">Master Planning & Schedules</h3>
                      <div
                        role="group"
                        aria-label="Master planning view mode"
                        className="inline-flex items-center bg-zinc-950 border border-zinc-800 rounded-lg p-0.5 font-mono text-[9.5px] font-black uppercase tracking-wider"
                      >
                        <button
                          type="button"
                          onClick={() => handleToggleMasterPlanningMode('band')}
                          className={`px-2.5 py-1 rounded-md transition-all cursor-pointer ${
                            masterPlanningMode === 'band'
                              ? 'bg-emerald-500 text-black shadow-[0_0_10px_rgba(16,185,129,0.4)]'
                              : 'text-zinc-400 hover:text-white'
                          }`}
                        >
                          BAND VIEW
                        </button>
                        <button
                          type="button"
                          onClick={() => handleToggleMasterPlanningMode('tour_manager')}
                          className={`px-2.5 py-1 rounded-md transition-all cursor-pointer flex items-center gap-1 ${
                            masterPlanningMode === 'tour_manager'
                              ? 'bg-amber-500 text-black shadow-[0_0_10px_rgba(245,158,11,0.4)]'
                              : 'text-zinc-400 hover:text-amber-300'
                          }`}
                        >
                          <Compass className="w-3 h-3" />
                          <span>TOUR MANAGER</span>
                        </button>
                      </div>
                    </div>
                    {masterPlanningMode === 'tour_manager' ? (
                      <div className="px-4 py-2" id="tm-tour-package-planning-module">
                        <TourManagerPackageModule
                          userProfile={props.userProfile}
                          activeBand={activeBand}
                          shows={filteredShows}
                          setShows={setShows}
                          triggerNotification={triggerNotification}
                          addLog={addLog}
                          onSwitchToSingleBandView={() => handleToggleMasterPlanningMode('band')}
                        />
                      </div>
                    ) : (
                      <>
                        <V2ExpandableCard 
                          theme="green" 
                          title={props.activeClearanceLevel === 1 ? "🔒 [Level 2+ Req] Shows & Tour Planner" : "Shows & Tour Planner"} 
                          isExpanded={props.activeClearanceLevel !== 1 && activeEventsSection === 'PLANNER'} 
                          onToggle={() => {
                            if (props.activeClearanceLevel === 1) {
                              triggerNotification?.("🚫 Access Denied: Shows & Tour Planner is restricted for Security Clearance Level 1.");
                              return;
                            }
                            setActiveEventsSection(activeEventsSection === 'PLANNER' ? null : 'PLANNER');
                          }}
                        >
                          <div className="w-full">
                            <ShowsView shows={filteredShows} setShows={setShows} sales={filteredSales} triggerNotification={triggerNotification} addLog={addLog} setModalType={setModalType} setIsModalOpen={setIsModalOpen} onBack={() => {}} hideBackButton={true} hideMap={true} disableScrollToTop={true} activeBandId={props.activeBandId || activeBand?.id} bandName={activeBand?.name} activeBand={activeBand} userProfile={props.userProfile} initialOpenForm={props.pendingOpenShowsForm} onCloseForm={() => props.setPendingOpenShowsForm?.(false)} />
                          </div>
                        </V2ExpandableCard>
                        <V2ExpandableCard 
                          theme="green" 
                          title={props.activeClearanceLevel === 1 ? "🔒 [Level 2+ Req] Multi-Band Tour Planner" : "Multi-Band Tour Planner"} 
                          isExpanded={props.activeClearanceLevel !== 1 && activeEventsSection === 'COOP_PLANNER'} 
                          onToggle={() => {
                            if (props.activeClearanceLevel === 1) {
                              triggerNotification?.("🚫 Access Denied: Multi-Band Tour Planner is restricted for Security Clearance Level 1.");
                              return;
                            }
                            setActiveEventsSection(activeEventsSection === 'COOP_PLANNER' ? null : 'COOP_PLANNER');
                          }}
                        >
                          <div className="w-full">
                            <CoOpRouteStagingView
                              onBack={() => setActiveEventsSection(null)}
                              addLog={addLog}
                              triggerNotification={triggerNotification}
                              activeBandName={activeBand?.name || 'Artist'}
                              activeBandId={activeBand?.id || props.activeBandId}
                              activeBandHomebase={activeBand?.homebase || [activeBand?.city, activeBand?.state || activeBand?.state_province].filter(Boolean).join(', ') || ''}
                            />
                          </div>
                        </V2ExpandableCard>
                      </>
                    )}

                    {/* CLUSTER: TRANSIT & DAY-OF-SHOW */}
                    <div className="px-5 py-4 bg-gradient-to-r from-zinc-800/50 via-[#0d0d0d] to-black border-l-4 border-zinc-500 mt-6 mb-2 rounded-r-md">
                      <h3 className="text-xs font-display font-black text-zinc-300 uppercase tracking-widest">Transit & Day-Of-Show</h3>
                    </div>
                    <V2ExpandableCard theme="darkgrey" title="Driving Directions" isExpanded={activeEventsSection === 'DRIVING'} onToggle={() => setActiveEventsSection(activeEventsSection === 'DRIVING' ? null : 'DRIVING')}>
                      <div className="bg-[#0c0d12] border-t border-zinc-900 p-4 sm:p-6">
                        <DrivingDirectionsPanel
                          activeBand={activeBand}
                          activeBandId={props.activeBandId}
                          userProfile={userProfile}
                          shows={filteredShows || shows}
                          sortedShows={sortedShows}
                          currentOrNextShow={currentOrNextShow}
                          currentCoords={currentCoords}
                          localWeather={localWeather}
                          isTime24Hour={isTime24Hour}
                          customNavDestination={customNavDestination}
                          setCustomNavDestination={setCustomNavDestination}
                          isInteractiveMapExpanded={isInteractiveMapExpanded}
                          setIsInteractiveMapExpanded={setIsInteractiveMapExpanded}
                          isWaypointsExpanded={isWaypointsExpanded}
                          setIsWaypointsExpanded={setIsWaypointsExpanded}
                          isFuelCalculatorExpanded={isFuelCalculatorExpanded}
                          setIsFuelCalculatorExpanded={setIsFuelCalculatorExpanded}
                          isPreDriveChecklistExpanded={isPreDriveChecklistExpanded}
                          setIsPreDriveChecklistExpanded={setIsPreDriveChecklistExpanded}
                          isDriverRotationExpanded={isDriverRotationExpanded}
                          setIsDriverRotationExpanded={setIsDriverRotationExpanded}
                          waypoints={waypoints}
                          setWaypoints={setWaypoints}
                          newWaypointName={newWaypointName}
                          setNewWaypointName={setNewWaypointName}
                          newWaypointType={newWaypointType}
                          setNewWaypointType={setNewWaypointType}
                          vehicleType={vehicleType}
                          setVehicleType={setVehicleType}
                          fuelPrice={fuelPrice}
                          setFuelPrice={setFuelPrice}
                          customMpg={customMpg}
                          setCustomMpg={setCustomMpg}
                          checkedPreDriveItems={checkedPreDriveItems}
                          setCheckedPreDriveItems={setCheckedPreDriveItems}
                          activeDriver={activeDriver}
                          setActiveDriver={setActiveDriver}
                          driveHoursElapsed={driveHoursElapsed}
                          setDriveHoursElapsed={setDriveHoursElapsed}
                          triggerNotification={triggerNotification}
                        />
                      </div>
                    </V2ExpandableCard>
                    <V2ExpandableCard theme="darkgrey" title="Tour Weather Forecast" isExpanded={activeEventsSection === 'WEATHER'} onToggle={() => setActiveEventsSection(activeEventsSection === 'WEATHER' ? null : 'WEATHER')}>
                      <div className="bg-[#0c0d12] border-t border-zinc-900 p-4 sm:p-6">
                        <TourWeatherPanel
                          shows={filteredShows || shows}
                          sortedShows={sortedShows}
                          currentOrNextShow={currentOrNextShow}
                          localWeather={localWeather}
                          weatherLoading={weatherLoading}
                          weatherError={weatherError}
                          fetchLocalWeather={fetchLocalWeather}
                          getShowWeatherAndWarnings={getShowWeatherAndWarnings}
                        />
                      </div>
                    </V2ExpandableCard>
                    <V2ExpandableCard theme="darkgrey" title="Flight Tracker" isExpanded={activeEventsSection === 'FLIGHTS'} onToggle={() => setActiveEventsSection(activeEventsSection === 'FLIGHTS' ? null : 'FLIGHTS')}>
                      <div className="w-full">
                        <FlightTrackerModal
                          onClose={() => {}}
                          flights={flights}
                          setFlights={setFlights}
                          commitFlightMutation={commitFlightMutation}
                          triggerNotification={triggerNotification}
                          addLog={addLog}
                          initialIsAdding={false}
                          isOffline={isOfflineSimActive || !isOnline}
                          activeBand={activeBand}
                          activeBandId={activeBand?.id || props.activeBandId}
                          userProfile={userProfile}
                        />
                      </div>
                    </V2ExpandableCard>
                    <V2ExpandableCard theme="darkgrey" title="Core Checklist" isExpanded={activeEventsSection === 'CHECKLIST'} onToggle={() => setActiveEventsSection(activeEventsSection === 'CHECKLIST' ? null : 'CHECKLIST')}>
                      <div className="w-full">
                        <TourChecklistView
                          onBack={() => {}}
                          activeItems={checklistItems}
                          setActiveItems={setChecklistItems}
                          bankItems={checklistBank}
                          setBankItems={setChecklistBank}
                          triggerNotification={triggerNotification}
                          addLog={addLog}
                          activeBandId={activeBand?.id || props.activeBandId}
                          activeBandName={activeBand?.name}
                          shows={filteredShows || shows}
                          disableScrollToTop={true}
                        />
                      </div>
                    </V2ExpandableCard>
                    <V2ExpandableCard theme="darkgrey" title="Setlist Manager" isExpanded={activeEventsSection === 'SETLISTS'} onToggle={() => setActiveEventsSection(activeEventsSection === 'SETLISTS' ? null : 'SETLISTS')}>
                      <div className="w-full">
                        <SetlistsView shows={filteredShows || shows} onBack={() => {}} triggerNotification={triggerNotification} addLog={addLog} bandName={activeBand?.name || 'Artist'} activeBandId={activeBand?.id || props.activeBandId} embedded={true} />
                      </div>
                    </V2ExpandableCard>
                    <V2ExpandableCard theme="darkgrey" title="Guest List Manager" isExpanded={activeEventsSection === 'GUEST_LIST'} onToggle={() => setActiveEventsSection(activeEventsSection === 'GUEST_LIST' ? null : 'GUEST_LIST')}>
                      <div className="w-full">
                        <GuestlistsView
                          shows={filteredShows || shows}
                          setShows={setShows}
                          onBack={() => {}}
                          triggerNotification={triggerNotification}
                          addLog={addLog}
                          initialShowId={selectedGuestlistShowId}
                          bandName={activeBand?.name || 'Artist'}
                          activeBandId={activeBand?.id || props.activeBandId}
                          activeBand={activeBand}
                          embedded={true}
                        />
                      </div>
                    </V2ExpandableCard>

                    {/* CLUSTER: UTILITIES & BUSINESS OPERATIONS */}
                    <div className="px-5 py-4 bg-gradient-to-r from-amber-950/40 via-black to-black border-l-4 border-amber-500 mt-6 mb-2 rounded-r-md">
                      <h3 className="text-xs font-display font-black text-amber-400 uppercase tracking-widest">Utilities & Business Operations</h3>
                    </div>
                    <V2ExpandableCard theme="darkgrey" title="Amenities Finder" isExpanded={activeEventsSection === 'AMENITIES'} onToggle={() => setActiveEventsSection(activeEventsSection === 'AMENITIES' ? null : 'AMENITIES')}>
                      <div className="w-full">
                        <OnRouteEssentialsView
                          onBack={() => {}}
                          venueAddress={onRouteVenueAddress}
                          shows={filteredShows || shows}
                          activeBand={activeBand}
                          activeBandId={activeBand?.id || props.activeBandId}
                          embedded={true}
                        />
                      </div>
                    </V2ExpandableCard>
                    <V2ExpandableCard 
                      theme="yellow" 
                      title={props.activeClearanceLevel === 1 ? "🔒 [Level 2+ Req] Black Book Directory" : "Black Book Directory"} 
                      isExpanded={props.activeClearanceLevel !== 1 && activeEventsSection === 'BLACK_BOOK_DIR'} 
                      onToggle={() => {
                        if (props.activeClearanceLevel === 1) {
                          triggerNotification?.("🚫 Access Denied: Black Book Directory is restricted for Security Clearance Level 1.");
                          return;
                        }
                        setActiveEventsSection(activeEventsSection === 'BLACK_BOOK_DIR' ? null : 'BLACK_BOOK_DIR');
                      }}
                    >
                      <div className="w-full">
                        <BlackBookView
                          onBack={() => {}}
                          triggerNotification={triggerNotification}
                          userProfile={userProfile}
                          setUserProfile={setUserProfile}
                          activeBandId={resolvedActiveBandId}
                          activeBandName={activeBand?.name || ''}
                          activeBand={activeBand}
                          offers={bandScopedOffers}
                          blockedPromoters={props.blockedPromoters || []}
                          onUpdateOffer={handleUpdateOffer}
                          userReviews={userReviews}
                          venues={venues}
                          setVenues={setVenues}
                          initialTab="directory"
                          hideTabs={true}
                          disableScrollToTop={true}
                          focusedVenueRequest={focusedVenueRequest}
                        />
                      </div>
                    </V2ExpandableCard>
                    <V2ExpandableCard 
                      theme="yellow" 
                      title={props.activeClearanceLevel === 1 ? "🔒 [Level 2+ Req] Routing Beacons & Offers" : "Routing Beacons & Offers"} 
                      isExpanded={props.activeClearanceLevel !== 1 && activeEventsSection === 'BLACK_BOOK_BEACONS'} 
                      onToggle={() => {
                        if (props.activeClearanceLevel === 1) {
                          triggerNotification?.("🚫 Access Denied: Routing Beacons & Offers is restricted for Security Clearance Level 1.");
                          return;
                        }
                        setActiveEventsSection(activeEventsSection === 'BLACK_BOOK_BEACONS' ? null : 'BLACK_BOOK_BEACONS');
                      }}
                    >
                      <div className="w-full">
                        <BlackBookView
                          onBack={() => {}}
                          triggerNotification={triggerNotification}
                          userProfile={userProfile}
                          setUserProfile={setUserProfile}
                          activeBandId={resolvedActiveBandId}
                          activeBandName={activeBand?.name || ''}
                          activeBand={activeBand}
                          offers={bandScopedOffers}
                          blockedPromoters={props.blockedPromoters || []}
                          onUpdateOffer={handleUpdateOffer}
                          userReviews={userReviews}
                          venues={venues}
                          setVenues={setVenues}
                          initialTab="beacons"
                          hideTabs={true}
                          disableScrollToTop={true}
                          onFocusVenueInBlackBook={(venueQuery) => {
                            setFocusedVenueRequest({ ...venueQuery, nonce: Date.now() });
                            setActiveEventsSection('BLACK_BOOK_DIR');
                          }}
                        />
                      </div>
                    </V2ExpandableCard>
                    <V2ExpandableCard 
                      theme="yellow" 
                      title="Creatives Hub" 
                      isExpanded={activeEventsSection === 'CREATIVES_HUB'} 
                      onToggle={() => setActiveEventsSection(activeEventsSection === 'CREATIVES_HUB' ? null : 'CREATIVES_HUB')}
                    >
                      <div className="w-full bg-black">
                        <CreativesHubView
                          onBack={() => {}}
                          triggerNotification={triggerNotification}
                          addLog={addLog}
                          activeBandId={resolvedActiveBandId}
                          activeBandName={activeBand?.name || 'Artist'}
                          activeBand={activeBand}
                          shows={filteredShows || shows}
                          userProfile={userProfile}
                        />
                      </div>
                    </V2ExpandableCard>
                    <V2ExpandableCard theme="yellow" title="Tactical Road Tools" isExpanded={activeEventsSection === 'NOTES'} onToggle={() => setActiveEventsSection(activeEventsSection === 'NOTES' ? null : 'NOTES')}>
                      <div className="w-full">
                        <TourNotesView
                          notes={filteredNotes}
                          shows={shows}
                          onBack={() => {}}
                          onAddNote={() => {
                            setModalType('note');
                            setIsModalOpen(true);
                          }}
                          onDeleteNote={handleDeleteNote}
                          triggerNotification={triggerNotification}
                          addLog={addLog}
                          onUpdateNote={handleUpdateNote}
                          toolkitOnly={true}
                          activeBandId={resolvedActiveBandId}
                          activeBand={activeBand}
                          sales={filteredSales}
                          currentCoords={currentCoords}
                        />
                      </div>
                    </V2ExpandableCard>

                    <div className="h-[15px] w-full shrink-0" />
                    </>
                    )}

      <ShowFormModal
        isOpen={isShowFormModalOpen}
        onClose={() => setIsShowFormModalOpen(false)}
        shows={filteredShows || shows || []}
        onSubmit={async (payload) => {
          await saveShowFromForm({
            payload,
            activeBandId: resolvedActiveBandId,
            userId: userProfile?.id,
            setShows,
            addLog,
            triggerNotification,
          });
          setIsShowFormModalOpen(false);
        }}
        onBatchImportShows={async (stops) => {
          await batchImportShowsFromStops({
            selectedStops: stops,
            activeBandId: resolvedActiveBandId,
            userId: userProfile?.id,
            setShows,
            addLog,
            triggerNotification,
          });
        }}
      />
      <BorderCrossingDrawer
        leg={activeBorderLeg}
        activeBandId={resolvedActiveBandId}
        bandName={activeBand?.name || props.bandName || 'Artist'}
        preferredCurrency={defaultCurrency}
        onClose={() => setActiveBorderLeg(null)}
        triggerNotification={triggerNotification}
      />
      {isMasterAudioUploaderOpen && (
        <MasterAudioUploaderModal
          isOpen={isMasterAudioUploaderOpen}
          onClose={() => setIsMasterAudioUploaderOpen(false)}
          bandId={resolvedActiveBandId}
          bandName={activeBand?.name || activeBand?.band_name || props.bandName || 'Active Band'}
          ownerId={userProfile?.id}
          initialReleaseId={hasReleasesWithoutAudio ? firstReleaseNeedingAudioId : null}
          triggerNotification={triggerNotification}
        />
      )}
                 </div>
  );
}
