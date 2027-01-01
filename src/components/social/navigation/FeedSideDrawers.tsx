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
  onOpenAdminConsole?: () => void;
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
  onOpenAdminConsole,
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
        onOpenAdminConsole={onOpenAdminConsole}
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
            className={`fixed left-0 top-[55%] z-30 border border-l-0 rounded-r-xl py-4 px-1.5 flex flex-col items-center gap-2 group transition-colors duration-200 bg-[#0d0d11] ${
              portalRole === 'band'
                ? 'border-white/[0.08] hover:border-[#39ff14]/45 hover:bg-[#111116]'
                : portalRole === 'promoter'
                ? 'border-white/[0.08] hover:border-amber-500/45 hover:bg-[#111116]'
                : portalRole === 'label'
                ? 'border-white/[0.08] hover:border-orange-500/45 hover:bg-[#111116]'
                : portalRole === 'creative'
                ? 'border-white/[0.08] hover:border-pink-500/45 hover:bg-[#111116]'
                : portalRole === 'fan_only'
                ? 'border-white/[0.08] hover:border-cyan-500/45 hover:bg-[#111116]'
                : 'border-white/[0.08] hover:border-purple-500/45 hover:bg-[#111116]'
            }`}
            title="Open Profile & Settings"
          >
            <User className={`w-4 h-4 group-hover:scale-105 transition-transform ${
              portalRole === 'band' ? 'text-[#39ff14]' : portalRole === 'promoter' ? 'text-amber-400' : portalRole === 'label' ? 'text-orange-400' : portalRole === 'creative' ? 'text-pink-400' : portalRole === 'fan_only' ? 'text-cyan-400' : 'text-[#a855f7]'
            }`} />
            <span className="text-[8px] font-black uppercase text-zinc-400 group-hover:text-white tracking-widest [writing-mode:vertical-lr] select-none">PROFILE</span>
            <Settings className="w-3.5 h-3.5 text-zinc-500 group-hover:rotate-45 group-hover:text-zinc-300 transition-all mt-0.5" />
          </button>

          {/* Floating Right Handle - Pull to open Notifications */}
          <button
            onClick={() => setRightDrawerOpen(true)}
            className={`fixed right-0 top-[55%] z-30 border border-r-0 rounded-l-xl py-4 px-1.5 flex flex-col items-center gap-1.5 group transition-colors duration-200 bg-[#0d0d11] ${
              unreadNotifsCount > 0
                ? portalRole === 'band'
                  ? 'border-[#39ff14]/50 hover:bg-[#111116]'
                  : portalRole === 'promoter'
                  ? 'border-amber-500/50 hover:bg-[#111116]'
                  : portalRole === 'label'
                  ? 'border-orange-500/50 hover:bg-[#111116]'
                  : portalRole === 'creative'
                  ? 'border-pink-500/50 hover:bg-[#111116]'
                  : portalRole === 'fan_only'
                  ? 'border-cyan-500/50 hover:bg-[#111116]'
                  : 'border-[#a855f7]/50 hover:bg-[#111116]'
                : portalRole === 'band'
                ? 'border-white/[0.08] hover:border-[#39ff14]/45 hover:bg-[#111116]'
                : portalRole === 'promoter'
                ? 'border-white/[0.08] hover:border-amber-500/45 hover:bg-[#111116]'
                : portalRole === 'label'
                ? 'border-white/[0.08] hover:border-orange-500/45 hover:bg-[#111116]'
                : portalRole === 'creative'
                ? 'border-white/[0.08] hover:border-pink-500/45 hover:bg-[#111116]'
                : portalRole === 'fan_only'
                ? 'border-white/[0.08] hover:border-cyan-500/45 hover:bg-[#111116]'
                : 'border-white/[0.08] hover:border-[#a855f7]/45 hover:bg-[#111116]'
            }`}
            title="Open Notifications"
          >
            <div className="relative">
              <Bell className={`w-4 h-4 group-hover:scale-105 transition-transform ${
                portalRole === 'band' ? 'text-[#39ff14]' : portalRole === 'promoter' ? 'text-amber-400' : portalRole === 'label' ? 'text-orange-400' : portalRole === 'creative' ? 'text-pink-400' : portalRole === 'fan_only' ? 'text-cyan-400' : 'text-[#a855f7]'
              }`} />
              {unreadNotifsCount > 0 && (
                <span className={`absolute -top-1 -right-1 w-2 h-2 rounded-full border border-[#070709] ${
                  portalRole === 'band' ? 'bg-[#39ff14]' : portalRole === 'promoter' ? 'bg-amber-400' : portalRole === 'label' ? 'bg-orange-500' : portalRole === 'creative' ? 'bg-pink-500' : portalRole === 'fan_only' ? 'bg-cyan-400' : 'bg-[#a855f7]'
                }`} />
              )}
            </div>
            <span className="text-[8px] font-black uppercase text-zinc-400 group-hover:text-white tracking-widest [writing-mode:vertical-lr] select-none">NOTICES</span>
            {unreadNotifsCount > 0 && (
              <span className={`text-[8px] font-black px-1.5 py-0.5 rounded-md mt-1 scale-90 border ${
                portalRole === 'band' ? 'bg-[#39ff14] text-black border-[#39ff14]' : portalRole === 'promoter' ? 'bg-amber-500 text-black border-amber-400' : portalRole === 'label' ? 'bg-orange-500 text-black border-orange-400' : portalRole === 'creative' ? 'bg-pink-500 text-white border-pink-400/70' : portalRole === 'fan_only' ? 'bg-cyan-400 text-black border-cyan-300' : 'bg-purple-500 text-white border-purple-400/60'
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
