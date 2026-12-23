import React from 'react';
import { User, Settings, Bell } from 'lucide-react';
import { LeftProfileDrawer } from '../drawers/LeftProfileDrawer';
import { RightNotificationsDrawer } from '../drawers/RightNotificationsDrawer';


export interface FeedSideDrawersProps {
  leftDrawerOpen: boolean;
  setLeftDrawerOpen: (val: boolean) => void;
  drawerCurrentView: string;
  setDrawerCurrentView: (val: string) => void;
  followingActiveTab: any;
  setFollowingActiveTab: (val: any) => void;
  followingSearchQuery: string;
  setFollowingSearchQuery: (val: string) => void;
  discoverProfiles: any[];
  setDiscoverProfiles: React.Dispatch<React.SetStateAction<any[]>>;
  handleFollowProfile: (id: string) => void;
  filterShowFollowedOnly: boolean;
  setFilterShowFollowedOnly: (val: boolean) => void;
  pinEntered: string;
  setPinEntered: (val: string) => void;
  pinError: string;
  setPinError: (val: string) => void;
  collectionTab: any;
  setCollectionTab: (val: any) => void;
  saveProfileData: (finalSave?: boolean) => void;
  setViewingReceipt: (val: any) => void;
  isMiguelNameOrProfile: any;
  userProfile?: any;
  setUserProfile?: React.Dispatch<React.SetStateAction<any>>;
  activeBand?: any;
  portalRole: string;
  isEmbedded?: boolean;
  profileAvatarUrl: string | null;
  setProfileAvatarUrl: (val: string | null) => void;
  profileCoverUrl: string | null;
  setProfileCoverUrl: (val: string | null) => void;
  profileFullLegalName: string;
  setProfileFullLegalName: (val: string) => void;
  profileHandle: string;
  setProfileHandle: (val: string) => void;
  profileBlurb: string;
  setProfileBlurb: (val: string) => void;
  profileLocation: string;
  setProfileLocation: (val: string) => void;
  profileZip: string;
  setProfileZip: (val: string) => void;
  profileMetalArchivesUrl: string;
  setProfileMetalArchivesUrl: (val: string) => void;
  profileTopSongArtist: string;
  setProfileTopSongArtist: (val: string) => void;
  profileTopSongTitle: string;
  setProfileTopSongTitle: (val: string) => void;
  profileTopSongUrl: string;
  setProfileTopSongUrl: (val: string) => void;
  profileGenres: string[];
  setProfileGenres: (val: string[]) => void;
  profileMicroGenres: string[];
  setProfileMicroGenres: (val: string[]) => void;
  profileStealthMode: boolean;
  setProfileStealthMode: (val: boolean) => void;
  profileFavoriteSong: string;
  setProfileFavoriteSong: (val: string) => void;
  profileBirthdayMonth?: number | null;
  setProfileBirthdayMonth?: (val: number | null) => void;
  profileBirthdayDay?: number | null;
  setProfileBirthdayDay?: (val: number | null) => void;
  profileShowBirthdayShoutout?: boolean;
  setProfileShowBirthdayShoutout?: (val: boolean) => void;
  profileEmail: string;
  setProfileEmail: (val: string) => void;
  profilePassword: string;
  setProfilePassword: (val: string) => void;
  profilePin: string;
  setProfilePin: (val: string) => void;
  isPinModalOpen: boolean;
  setIsPinModalOpen: (val: boolean) => void;
  showMapModal: boolean;
  setShowMapModal: (val: boolean) => void;
  showReportModal: boolean;
  setShowReportModal: (val: boolean) => void;
  showAdminPINModal: boolean;
  setShowAdminPINModal: (val: boolean) => void;
  showLabelEpkModal: boolean;
  setShowLabelEpkModal: (val: boolean) => void;
  showViewEpksModal: boolean;
  setShowViewEpksModal: (val: boolean) => void;
  showSubmitEpkModal: boolean;
  setShowSubmitEpkModal: (val: boolean) => void;
  setActiveTab: (val: any) => void;
  triggerNotification?: (msg: string) => void;
  getSupabase: () => any;
  handleLogout: () => void;

  // Right Notifications Drawer Props
  rightDrawerOpen: boolean;
  setRightDrawerOpen: (val: boolean) => void;
  unreadNotifsCount: number;
  notifications: any[];
  setNotifications: React.Dispatch<React.SetStateAction<any[]>>;
  notifFilter: string;
  setNotifFilter: (val: string) => void;
  markAllNotifsAsRead: () => void;
  clearAllNotifs: () => void;
  deleteNotif: (id: string) => void;
  setSelectedChatId: (id: string | null) => void;

  // Scene Radio Player Props
  showSceneRadio: boolean;
  setShowSceneRadio: React.Dispatch<React.SetStateAction<boolean>>;
  activeTab: string;
  selectedChatId: string | null;
  traysHiddenOnMobile: boolean;
}

export const FeedSideDrawers: React.FC<FeedSideDrawersProps> = ({
  leftDrawerOpen,
  setLeftDrawerOpen,
  drawerCurrentView,
  setDrawerCurrentView,
  followingActiveTab,
  setFollowingActiveTab,
  followingSearchQuery,
  setFollowingSearchQuery,
  discoverProfiles,
  setDiscoverProfiles,
  handleFollowProfile,
  filterShowFollowedOnly,
  setFilterShowFollowedOnly,
  pinEntered,
  setPinEntered,
  pinError,
  setPinError,
  collectionTab,
  setCollectionTab,
  saveProfileData,
  setViewingReceipt,
  isMiguelNameOrProfile,
  userProfile,
  setUserProfile,
  activeBand,
  portalRole,
  isEmbedded,
  profileAvatarUrl,
  setProfileAvatarUrl,
  profileCoverUrl,
  setProfileCoverUrl,
  profileFullLegalName,
  setProfileFullLegalName,
  profileHandle,
  setProfileHandle,
  profileBlurb,
  setProfileBlurb,
  profileLocation,
  setProfileLocation,
  profileZip,
  setProfileZip,
  profileMetalArchivesUrl,
  setProfileMetalArchivesUrl,
  profileTopSongArtist,
  setProfileTopSongArtist,
  profileTopSongTitle,
  setProfileTopSongTitle,
  profileTopSongUrl,
  setProfileTopSongUrl,
  profileGenres,
  setProfileGenres,
  profileMicroGenres,
  setProfileMicroGenres,
  profileStealthMode,
  setProfileStealthMode,
  profileFavoriteSong,
  setProfileFavoriteSong,
  profileBirthdayMonth,
  setProfileBirthdayMonth,
  profileBirthdayDay,
  setProfileBirthdayDay,
  profileShowBirthdayShoutout,
  setProfileShowBirthdayShoutout,
  profileEmail,
  setProfileEmail,
  profilePassword,
  setProfilePassword,
  profilePin,
  setProfilePin,
  isPinModalOpen,
  setIsPinModalOpen,
  showMapModal,
  setShowMapModal,
  showReportModal,
  setShowReportModal,
  showAdminPINModal,
  setShowAdminPINModal,
  showLabelEpkModal,
  setShowLabelEpkModal,
  showViewEpksModal,
  setShowViewEpksModal,
  showSubmitEpkModal,
  setShowSubmitEpkModal,
  setActiveTab,
  triggerNotification,
  getSupabase,
  handleLogout,

  rightDrawerOpen,
  setRightDrawerOpen,
  unreadNotifsCount,
  notifications,
  setNotifications,
  notifFilter,
  setNotifFilter,
  markAllNotifsAsRead,
  clearAllNotifs,
  deleteNotif,
  setSelectedChatId,

  showSceneRadio,
  setShowSceneRadio,
  activeTab,
  selectedChatId,
  traysHiddenOnMobile,
}) => {
  return (
    <>
      {/* Left Drawer - Profile Hub & Settings */}
      <LeftProfileDrawer
        leftDrawerOpen={leftDrawerOpen}
        drawerCurrentView={drawerCurrentView}
        setDrawerCurrentView={setDrawerCurrentView}
        followingActiveTab={followingActiveTab}
        setFollowingActiveTab={setFollowingActiveTab}
        followingSearchQuery={followingSearchQuery}
        setFollowingSearchQuery={setFollowingSearchQuery}
        discoverProfiles={discoverProfiles}
        setDiscoverProfiles={setDiscoverProfiles}
        handleFollowProfile={handleFollowProfile}
        filterShowFollowedOnly={filterShowFollowedOnly}
        setFilterShowFollowedOnly={setFilterShowFollowedOnly}
        pinEntered={pinEntered}
        setPinEntered={setPinEntered}
        pinError={pinError}
        setPinError={setPinError}
        collectionTab={collectionTab}
        setCollectionTab={setCollectionTab}
        saveProfileData={saveProfileData}
        setViewingReceipt={setViewingReceipt}
        isMiguelNameOrProfile={typeof isMiguelNameOrProfile === "function" ? isMiguelNameOrProfile : () => Boolean(isMiguelNameOrProfile)}
        setLeftDrawerOpen={setLeftDrawerOpen}
        userProfile={userProfile}
        setUserProfile={setUserProfile}
        activeBand={activeBand}
        portalRole={portalRole}
        isEmbedded={isEmbedded}
        profileAvatarUrl={profileAvatarUrl}
        setProfileAvatarUrl={setProfileAvatarUrl}
        profileCoverUrl={profileCoverUrl}
        setProfileCoverUrl={setProfileCoverUrl}
        profileFullLegalName={profileFullLegalName}
        setProfileFullLegalName={setProfileFullLegalName}
        profileHandle={profileHandle}
        setProfileHandle={setProfileHandle}
        profileBlurb={profileBlurb}
        setProfileBlurb={setProfileBlurb}
        profileLocation={profileLocation}
        setProfileLocation={setProfileLocation}
        profileZip={profileZip}
        setProfileZip={setProfileZip}
        profileMetalArchivesUrl={profileMetalArchivesUrl}
        setProfileMetalArchivesUrl={setProfileMetalArchivesUrl}
        profileTopSongArtist={profileTopSongArtist}
        setProfileTopSongArtist={setProfileTopSongArtist}
        profileTopSongTitle={profileTopSongTitle}
        setProfileTopSongTitle={setProfileTopSongTitle}
        profileTopSongUrl={profileTopSongUrl}
        setProfileTopSongUrl={setProfileTopSongUrl}
        profileGenres={profileGenres}
        setProfileGenres={setProfileGenres}
        profileMicroGenres={profileMicroGenres}
        setProfileMicroGenres={setProfileMicroGenres}
        profileStealthMode={profileStealthMode}
        setProfileStealthMode={setProfileStealthMode}
        profileFavoriteSong={profileFavoriteSong}
        setProfileFavoriteSong={setProfileFavoriteSong}
        profileBirthdayMonth={profileBirthdayMonth}
        setProfileBirthdayMonth={setProfileBirthdayMonth}
        profileBirthdayDay={profileBirthdayDay}
        setProfileBirthdayDay={setProfileBirthdayDay}
        profileShowBirthdayShoutout={profileShowBirthdayShoutout}
        setProfileShowBirthdayShoutout={setProfileShowBirthdayShoutout}
        profileEmail={profileEmail}
        setProfileEmail={setProfileEmail}
        profilePassword={profilePassword}
        setProfilePassword={setProfilePassword}
        profilePin={profilePin}
        setProfilePin={setProfilePin}
        isPinModalOpen={isPinModalOpen}
        setIsPinModalOpen={setIsPinModalOpen}
        showMapModal={showMapModal}
        setShowMapModal={setShowMapModal}
        showReportModal={showReportModal}
        setShowReportModal={setShowReportModal}
        showAdminPINModal={showAdminPINModal}
        setShowAdminPINModal={setShowAdminPINModal}
        showLabelEpkModal={showLabelEpkModal}
        setShowLabelEpkModal={setShowLabelEpkModal}
        showViewEpksModal={showViewEpksModal}
        setShowViewEpksModal={setShowViewEpksModal}
        showSubmitEpkModal={showSubmitEpkModal}
        setShowSubmitEpkModal={setShowSubmitEpkModal}
        setActiveTab={setActiveTab}
        triggerNotification={triggerNotification}
        getSupabase={getSupabase}
        handleLogout={handleLogout}
      />

      {/* Right Drawer - Notifications & Notices */}
      <RightNotificationsDrawer
        rightDrawerOpen={rightDrawerOpen}
        setRightDrawerOpen={setRightDrawerOpen}
        unreadNotifsCount={unreadNotifsCount}
        notifications={notifications}
        setNotifications={setNotifications}
        notifFilter={notifFilter}
        setNotifFilter={setNotifFilter}
        markAllNotifsAsRead={markAllNotifsAsRead}
        clearAllNotifs={clearAllNotifs}
        deleteNotif={deleteNotif}
        setActiveTab={setActiveTab}
        setSelectedChatId={setSelectedChatId}
        userProfile={userProfile}
      />



      {/* Floating Left Handle - Pull to open User/Profile settings */}
      {activeTab !== 'reels' && activeTab !== 'messages' && !traysHiddenOnMobile && (
        <>
          <button
            onClick={() => setLeftDrawerOpen(true)}
            className={`fixed left-0 top-[55%] z-30 border border-l-0 rounded-r-xl py-4 px-1.5 shadow-[2px_0_12px_rgba(0,0,0,0.7)] flex flex-col items-center gap-2 group transition-all duration-300 ${
              portalRole === 'band'
                ? 'bg-zinc-900/90 border-zinc-800 hover:bg-emerald-950/90 hover:border-emerald-500/50'
                : portalRole === 'promoter'
                ? 'bg-zinc-900/90 border-zinc-800 hover:bg-yellow-950/90 hover:border-yellow-500/50'
                : portalRole === 'label'
                ? 'bg-zinc-900/90 border-zinc-800 hover:bg-orange-950/90 hover:border-orange-500/60'
                : portalRole === 'creative'
                ? 'bg-[#090a0f]/95 border-pink-500/40 shadow-[2px_0_14px_rgba(236,72,153,0.22)] hover:bg-pink-950/85 hover:border-pink-400/80'
                : portalRole === 'fan_only'
                ? 'bg-zinc-900/90 border-zinc-800 hover:bg-cyan-950/90 hover:border-cyan-500/50'
                : 'bg-zinc-900/90 border-zinc-800 hover:bg-[#291244]/95 hover:border-[#a855f7]/60'
            }`}
            title="Open Profile & Settings"
          >
            <User className={`w-4 h-4 group-hover:scale-110 transition-transform ${
              portalRole === 'band' ? 'text-[#39ff14]' : portalRole === 'promoter' ? 'text-yellow-400' : portalRole === 'label' ? 'text-orange-400' : portalRole === 'creative' ? 'text-pink-400' : portalRole === 'fan_only' ? 'text-cyan-400' : 'text-[#a855f7]'
            }`} />
            <span className="text-[8px] font-black uppercase text-zinc-400 group-hover:text-white tracking-widest [writing-mode:vertical-lr] select-none">PROFILE</span>
            <Settings className={`w-3.5 h-3.5 text-zinc-500 group-hover:rotate-45 transition-all mt-0.5 ${portalRole === 'creative' ? 'group-hover:text-pink-300' : 'group-hover:text-zinc-300'}`} />
          </button>

          {/* Floating Right Handle - Pull to open Notifications */}
          <button
            onClick={() => setRightDrawerOpen(true)}
            className={`fixed right-0 top-[55%] z-30 border border-r-0 rounded-l-xl py-4 px-1.5 flex flex-col items-center gap-1.5 group transition-all duration-300 ${
              portalRole === 'creative' ? 'bg-[#090a0f]/95' : 'bg-zinc-900/95'
            } ${
              unreadNotifsCount > 0
                ? portalRole === 'band'
                  ? 'border-[#39ff14]/70 shadow-[-3px_0_14px_rgba(57,255,20,0.42)] hover:bg-emerald-950/95'
                  : portalRole === 'promoter'
                  ? 'border-yellow-400/75 shadow-[-3px_0_14px_rgba(234,179,8,0.42)] hover:bg-yellow-950/95'
                  : portalRole === 'label'
                  ? 'border-orange-500/80 shadow-[-3px_0_14px_rgba(249,115,22,0.45)] hover:bg-orange-950/95'
                  : portalRole === 'creative'
                  ? 'border-pink-500/85 shadow-[-3px_0_14px_rgba(236,72,153,0.45)] hover:bg-pink-950/90'
                  : portalRole === 'fan_only'
                  ? 'border-cyan-400/75 shadow-[-3px_0_14px_rgba(34,211,238,0.42)] hover:bg-cyan-950/95'
                  : 'border-[#a855f7] shadow-[0_0_12px_#6601BB] hover:bg-[#291244]/95'
                : portalRole === 'band'
                ? 'border-zinc-800 shadow-[-2px_0_12px_rgba(0,0,0,0.7)] hover:bg-emerald-950/95 hover:border-emerald-500/50'
                : portalRole === 'promoter'
                ? 'border-zinc-800 shadow-[-2px_0_12px_rgba(0,0,0,0.7)] hover:bg-yellow-950/95 hover:border-yellow-500/50'
                : portalRole === 'label'
                ? 'border-zinc-800 shadow-[-2px_0_12px_rgba(0,0,0,0.7)] hover:bg-orange-950/95 hover:border-orange-500/60'
                : portalRole === 'creative'
                ? 'border-pink-500/40 shadow-[-2px_0_14px_rgba(236,72,153,0.2)] hover:bg-pink-950/90 hover:border-pink-400/80'
                : portalRole === 'fan_only'
                ? 'border-zinc-800 shadow-[-2px_0_12px_rgba(0,0,0,0.7)] hover:bg-cyan-950/95 hover:border-cyan-500/50'
                : 'border-zinc-800 shadow-[-2px_0_12px_rgba(0,0,0,0.7)] hover:bg-[#291244]/95 hover:border-[#a855f7]/60'
            }`}
            title="Open Notifications"
          >
            <div className="relative">
              <Bell className={`w-4 h-4 group-hover:scale-115 transition-transform ${
                portalRole === 'band' ? 'text-[#39ff14]' : portalRole === 'promoter' ? 'text-yellow-400' : portalRole === 'label' ? 'text-orange-400' : portalRole === 'creative' ? 'text-pink-400' : portalRole === 'fan_only' ? 'text-cyan-400' : 'text-[#a855f7]'
              }`} />
              {unreadNotifsCount > 0 && (
                <span className={`absolute -top-1 -right-1 w-2.5 h-2.5 rounded-full border border-zinc-950 animate-ping ${
                  portalRole === 'band' ? 'bg-[#39ff14] shadow-[0_0_8px_#39ff14]' : portalRole === 'promoter' ? 'bg-yellow-400 shadow-[0_0_8px_#eab308]' : portalRole === 'label' ? 'bg-orange-500 shadow-[0_0_8px_#f97316]' : portalRole === 'creative' ? 'bg-pink-500 shadow-[0_0_8px_#ec4899]' : portalRole === 'fan_only' ? 'bg-cyan-400 shadow-[0_0_8px_#22d3ee]' : 'bg-[#a855f7] shadow-[0_0_8px_#6601BB]'
                }`} />
              )}
            </div>
            <span className="text-[8px] font-black uppercase text-zinc-400 group-hover:text-white tracking-widest [writing-mode:vertical-lr] select-none">NOTICES</span>
            {unreadNotifsCount > 0 && (
              <span className={`text-[8px] font-black px-1.5 py-0.5 rounded-md mt-1 scale-90 border ${
                portalRole === 'band' ? 'bg-[#39ff14] text-black border-[#39ff14]' : portalRole === 'promoter' ? 'bg-yellow-400 text-black border-yellow-300' : portalRole === 'label' ? 'bg-orange-500 text-black border-amber-400' : portalRole === 'creative' ? 'bg-gradient-to-r from-pink-500 to-fuchsia-500 text-white border-pink-400/70' : portalRole === 'fan_only' ? 'bg-cyan-400 text-black border-cyan-300' : 'bg-[#6601BB] text-white border-[#a855f7]/50'
              }`}>
                {unreadNotifsCount}
              </span>
            )}
          </button>
        </>
      )}
    </>
  );
};
