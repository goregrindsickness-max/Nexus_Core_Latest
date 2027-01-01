import React, { useState, useEffect, useRef } from 'react';
import { uploadBase64ToStorage, uploadCommunityBandMedia, upsertBandToDatabase, verifyAndResyncBandLogo } from '../supabase';
import { patchBandFields, sanitizeMicroGenres } from '../services/bandService';
import { cacheBandImage } from '../services/profileImageCacheService';

interface UseBandManagementParams {
  activeBand: any;
  setBands: React.Dispatch<React.SetStateAction<any[]>>;
  userProfile: any;
  setUserProfile: React.Dispatch<React.SetStateAction<any>>;
  triggerNotification?: (msg: string) => void;
  addLog?: (msg: string) => void;
  editingBand?: any;
  setEditingBand?: (band: any) => void;
  setBandLogoUrl?: (url: string, bandId?: string) => void;
  setBandCoverUrl?: (url: string, bandId?: string) => void;
  setSelectedMicroGenres?: (genres: string[] | ((prev: string[]) => string[])) => void;
}

export function useBandManagement({
  activeBand,
  setBands,
  userProfile,
  setUserProfile,
  triggerNotification,
  addLog,
  editingBand,
  setEditingBand,
  setBandLogoUrl: externalSetBandLogoUrl,
  setBandCoverUrl: externalSetBandCoverUrl,
  setSelectedMicroGenres: externalSetSelectedMicroGenres
}: UseBandManagementParams) {
  const [newBandForm, setNewBandForm] = useState({
    name: '',
    genre: '',
    logo_url: '',
    is_managed_client: false,
    management_role: 'tour_manager' as 'tour_manager' | 'booking_agent' | 'executive_producer' | 'owner',
    management_commission_pct: 15,
    management_day_rate: 250,
    executive_contact_name: userProfile?.name || userProfile?.full_name || '',
    executive_contact_email: userProfile?.email || '',
    executive_contact_phone: '',
    client_roster_notes: ''
  });

  const [customLogoPreset, setCustomLogoPreset] = useState(0);
  const logoPresets = [
    'https://images.unsplash.com/photo-1501386761578-eac5c94b800a?q=80&w=120',
    'https://images.unsplash.com/photo-1470225620780-dba8ba36b745?q=80&w=120',
    'https://images.unsplash.com/photo-1511192336575-5a79af67a629?q=80&w=120',
    'https://images.unsplash.com/photo-1514525253161-7a46d19cd819?q=80&w=120',
    'https://images.unsplash.com/photo-1618005182384-a83a8bd57fbe?q=80&w=120',
    'https://images.unsplash.com/photo-1550684848-fac1c5b4e853?q=80&w=120'
  ];

  // Roster Editing & Deleting State
  const [editName, setEditName] = useState('');
  const [editGenre, setEditGenre] = useState('');
  const [editLogoUrl, setEditLogoUrl] = useState('');
  const [editLogoPresetIdx, setEditLogoPresetIdx] = useState(-1);
  const [editIsManagedClient, setEditIsManagedClient] = useState(false);
  const [editManagementRole, setEditManagementRole] = useState<'tour_manager' | 'booking_agent' | 'executive_producer' | 'owner'>('tour_manager');
  const [editCommissionPct, setEditCommissionPct] = useState(15);
  const [editDayRate, setEditDayRate] = useState(250);
  const [editExecutiveContactName, setEditExecutiveContactName] = useState('');
  const [editExecutiveContactEmail, setEditExecutiveContactEmail] = useState('');
  const [editExecutiveContactPhone, setEditExecutiveContactPhone] = useState('');
  const [editClientRosterNotes, setEditClientRosterNotes] = useState('');
  const [dragActive, setDragActive] = useState(false);

  const rosterFileInputRef = useRef<HTMLInputElement | null>(null);
  const editRosterFileInputRef = useRef<HTMLInputElement | null>(null);

  // Band Information edit states
  const [bandInfoName, setBandInfoName] = useState('');
  const [bandInfoHomebase, setBandInfoHomebase] = useState('');
  const [bandInfoFoundedYear, setBandInfoFoundedYear] = useState('');
  const [bandInfoBio, setBandInfoBio] = useState('');
  const [bandInfoCustomSlug, setBandInfoCustomSlug] = useState('');
  const [bandInfoBookingEmail, setBandInfoBookingEmail] = useState('');
  const [bandInfoBookingPhone, setBandInfoBookingPhone] = useState('');
  const [bandInfoYoutubeVideo, setBandInfoYoutubeVideo] = useState('');
  const [bandInfoStreamingUrl, setBandInfoStreamingUrl] = useState('');
  const [bandInfoTechRider, setBandInfoTechRider] = useState('');
  const [bandInfoTourVehicle, setBandInfoTourVehicle] = useState('');
  const [bandInfoMetalArchivesUrl, setBandInfoMetalArchivesUrl] = useState('');
  const [selectedMicroGenres, setInternalSelectedMicroGenres] = useState<string[]>([]);
  const [bandLogoUrl, setInternalBandLogoUrl] = useState('');
  const [bandCoverUrl, setInternalBandCoverUrl] = useState('');

  const setBandLogoUrl = externalSetBandLogoUrl || setInternalBandLogoUrl;
  const setBandCoverUrl = externalSetBandCoverUrl || setInternalBandCoverUrl;
  const setSelectedMicroGenres = externalSetSelectedMicroGenres || setInternalSelectedMicroGenres;

  const activeBandIdRef = useRef<string>(String(activeBand?.id || ''));
  activeBandIdRef.current = String(activeBand?.id || '');

  const [logoUploaderDragActive, setLogoUploaderDragActive] = useState(false);
  const [coverUploaderDragActive, setCoverUploaderDragActive] = useState(false);
  const bandInfoLogoFileInputRef = useRef<HTMLInputElement | null>(null);
  const bandInfoCoverFileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (activeBand) {
      setBandInfoName(activeBand.name || activeBand.band_name || '');
      setBandInfoHomebase(activeBand.homebase || '');
      setBandInfoFoundedYear(activeBand.founded_year || '');
      setBandInfoBio(activeBand.bio || '');
      setBandInfoCustomSlug(activeBand.custom_slug || '');
      setBandInfoBookingEmail(activeBand.booking_email || '');
      setBandInfoBookingPhone(activeBand.booking_phone || '');
      setBandInfoYoutubeVideo(activeBand.featured_youtube_url || '');
      setBandInfoStreamingUrl(activeBand.streaming_url || '');
      setBandInfoTechRider(activeBand.tech_rider_url || '');
      setBandInfoTourVehicle(activeBand.tour_vehicle || '');
      setBandInfoMetalArchivesUrl(activeBand.metal_archives_url || '');
      const parsedGenres = sanitizeMicroGenres(
        Array.isArray(activeBand.micro_genres) && activeBand.micro_genres.length > 0
          ? activeBand.micro_genres
          : (Array.isArray(activeBand.genres) && activeBand.genres.length > 0
              ? activeBand.genres
              : (activeBand.genre && activeBand.genre !== 'Metal / Hardcore' && activeBand.genre !== 'Alternative'
                  ? activeBand.genre.split(/[•/]/).map((g: string) => g.trim()).filter(Boolean)
                  : []))
      );
      setSelectedMicroGenres(parsedGenres);
      if (externalSetSelectedMicroGenres) setInternalSelectedMicroGenres(parsedGenres);
      const nextLogo = activeBand.logo_url || activeBand.avatar_url || '';
      const nextCover = activeBand.cover_url || activeBand.banner_url || '';
      setBandLogoUrl(nextLogo, activeBand.id);
      if (externalSetBandLogoUrl) setInternalBandLogoUrl(nextLogo);
      setBandCoverUrl(nextCover, activeBand.id);
      if (externalSetBandCoverUrl) setInternalBandCoverUrl(nextCover);
    } else {
      setBandInfoName('');
      setBandInfoHomebase('');
      setBandInfoFoundedYear('');
      setBandInfoBio('');
      setBandInfoCustomSlug('');
      setBandInfoBookingEmail('');
      setBandInfoBookingPhone('');
      setBandInfoYoutubeVideo('');
      setBandInfoStreamingUrl('');
      setBandInfoTechRider('');
      setBandInfoTourVehicle('');
      setBandInfoMetalArchivesUrl('');
      setSelectedMicroGenres([]);
      setBandLogoUrl('');
      setBandCoverUrl('');
    }
  }, [activeBand]);

  // Keep band state and Settings form fields synced when inline edits happen on Band/ProfileCard
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const handleBandUpdated = (evt: Event) => {
      const detail = (evt as CustomEvent)?.detail;
      if (!detail || typeof detail !== 'object' || Array.isArray(detail)) return;
      const updatedId = String(detail.id || detail.band_id || detail.bandId || '').trim();
      const updatedName = String(detail.band_name || detail.name || '').trim().toLowerCase();
      if (!updatedId && !updatedName) return;

      const patch: Record<string, any> = {};
      const syncKeys = [
        'bio',
        'featured_youtube_url',
        'youtube_url',
        'featured_video_band_name',
        'featured_video_track_name',
        'streaming_url',
        'spotify',
        'spotify_url',
        'bandcamp',
        'bandcamp_url',
        'metal_archives_url',
        'micro_genres',
        'genre_tags',
        'genre',
        'record_label',
        'logo_url',
        'avatar_url',
        'cover_url',
        'banner_url',
        'custom_slug',
        'updated_at',
      ];
      for (const key of syncKeys) {
        if (Object.prototype.hasOwnProperty.call(detail, key) && detail[key] !== undefined) {
          patch[key] = detail[key];
        }
      }
      if (Object.keys(patch).length === 0) return;

      const stripIdPrefix = (raw: string) =>
        raw.replace(/^(real-b-|db-band-|real-p-band-|db-p-band-|p-band-|band-|band:)/i, '').trim().toLowerCase();
      const normUpdatedId = stripIdPrefix(updatedId);

      const matchesBand = (b: any) => {
        if (!b) return false;
        const bId = stripIdPrefix(String(b.id || b.band_id || ''));
        if (normUpdatedId && bId && normUpdatedId === bId) return true;
        const bName = String(b.band_name || b.name || '').trim().toLowerCase();
        if (!normUpdatedId && updatedName && bName && updatedName === bName) return true;
        return false;
      };

      setBands((prev) => {
        if (!Array.isArray(prev) || prev.length === 0) return prev;
        let changed = false;
        const next = prev.map((b) => {
          if (!matchesBand(b)) return b;
          changed = true;
          return { ...b, ...patch };
        });
        return changed ? next : prev;
      });

      const currentActiveId = stripIdPrefix(activeBandIdRef.current);
      const isActiveMatch = Boolean(
        (normUpdatedId && currentActiveId && normUpdatedId === currentActiveId) ||
        (!normUpdatedId && updatedName && activeBand && updatedName === String(activeBand.band_name || activeBand.name || '').trim().toLowerCase())
      );
      if (isActiveMatch) {
        if (Object.prototype.hasOwnProperty.call(patch, 'bio')) {
          setBandInfoBio(String(patch.bio ?? ''));
        }
        if (Object.prototype.hasOwnProperty.call(patch, 'featured_youtube_url')) {
          setBandInfoYoutubeVideo(String(patch.featured_youtube_url ?? ''));
        }
        if (Object.prototype.hasOwnProperty.call(patch, 'streaming_url')) {
          setBandInfoStreamingUrl(String(patch.streaming_url ?? ''));
        }
        if (Object.prototype.hasOwnProperty.call(patch, 'metal_archives_url')) {
          setBandInfoMetalArchivesUrl(String(patch.metal_archives_url ?? ''));
        }
      }
    };

    window.addEventListener('nexus_band_updated', handleBandUpdated);
    return () => window.removeEventListener('nexus_band_updated', handleBandUpdated);
  }, [setBands, activeBand]);

  const compressLogoImage = (dataUrl: string, maxDimension: number, callback: (compressed: string) => void) => {
    const img = document.createElement('img');
    img.onload = () => {
      try {
        const canvas = document.createElement('canvas');
        let width = img.width;
        let height = img.height;

        if (width <= 0 || height <= 0) {
          callback(dataUrl);
          return;
        }

        if (width > height) {
          if (width > maxDimension) {
            height = Math.round((height * maxDimension) / width);
            width = maxDimension;
          }
        } else {
          if (height > maxDimension) {
            width = Math.round((width * maxDimension) / height);
            height = maxDimension;
          }
        }

        if (width <= 0 || height <= 0) {
          callback(dataUrl);
          return;
        }

        canvas.width = width;
        canvas.height = height;

        const ctx = canvas.getContext('2d');
        if (ctx) {
          ctx.imageSmoothingEnabled = true;
          ctx.imageSmoothingQuality = 'high';
          ctx.drawImage(img, 0, 0, width, height);
          try {
            const compressedUrl = canvas.toDataURL('image/webp', 0.92);
            callback(compressedUrl);
          } catch (e) {
            callback(dataUrl);
          }
        } else {
          callback(dataUrl);
        }
      } catch (err) {
        console.error('Logo compression failed:', err);
        callback(dataUrl);
      }
    };
    img.onerror = () => {
      callback(dataUrl);
    };
    img.src = dataUrl;
  };

  const handleBandInfoLogoUpload = (file: File) => {
    if (file.size > 20 * 1024 * 1024) {
      triggerNotification?.('Please upload a smaller image (under 20MB).');
      return;
    }
    const targetBand = activeBand;
    const targetBandId = String(targetBand?.id || '').trim();
    const reader = new FileReader();
    reader.onload = (e) => {
      const dataUrl = e.target?.result as string;
      if (dataUrl) {
        compressLogoImage(dataUrl, 400, async (compressedUrl) => {
          try {
            const bandIdToUse = targetBandId || 'band';
            const publicUrl = await uploadCommunityBandMedia(compressedUrl, bandIdToUse, 'logo');
            if (publicUrl && !publicUrl.startsWith('data:')) {
              if (targetBandId && activeBandIdRef.current === targetBandId) {
                setBandLogoUrl(publicUrl, targetBandId);
                if (externalSetBandLogoUrl) setInternalBandLogoUrl(publicUrl);
              }
              if (targetBandId) {
                verifyAndResyncBandLogo(publicUrl, targetBandId);
                localStorage.setItem(`nexus_core_band_logo_${targetBandId}`, publicUrl);
                cacheBandImage(targetBandId, 'logo', publicUrl);
                setBands(prev => prev.map(b => b.id === targetBandId ? {
                  ...b,
                  logo_url: publicUrl,
                  avatar_url: publicUrl,
                  avatar: publicUrl,
                  image: publicUrl
                } : b));
                await patchBandFields(targetBandId, { logo_url: publicUrl }, { triggerNotification });
              }
            } else {
              triggerNotification?.('⚠️ Failed to store logo.');
            }
          } catch (err) {
            console.error('Failed to upload logo:', err);
            triggerNotification?.('⚠️ Failed to upload logo.');
          }
        });
      }
    };
    reader.readAsDataURL(file);
  };

  const handleBandInfoCoverUpload = (file: File) => {
    if (file.size > 20 * 1024 * 1024) {
      triggerNotification?.('Please upload a smaller image (under 20MB).');
      return;
    }
    const targetBand = activeBand;
    const targetBandId = String(targetBand?.id || '').trim();
    const reader = new FileReader();
    reader.onload = (e) => {
      const dataUrl = e.target?.result as string;
      if (dataUrl) {
        compressLogoImage(dataUrl, 1000, async (compressedUrl) => {
          try {
            const bandIdToUse = targetBandId || 'band';
            const publicUrl = await uploadCommunityBandMedia(compressedUrl, bandIdToUse, 'cover');
            if (publicUrl && !publicUrl.startsWith('data:')) {
              if (targetBandId && activeBandIdRef.current === targetBandId) {
                setBandCoverUrl(publicUrl, targetBandId);
                if (externalSetBandCoverUrl) setInternalBandCoverUrl(publicUrl);
              }
              if (targetBandId) {
                localStorage.setItem(`nexus_core_band_cover_${targetBandId}`, publicUrl);
                cacheBandImage(targetBandId, 'cover', publicUrl);
                setBands(prev => prev.map(b => b.id === targetBandId ? {
                  ...b,
                  cover_url: publicUrl,
                  banner_url: publicUrl
                } : b));
                await patchBandFields(targetBandId, { cover_url: publicUrl }, { triggerNotification });
              }
            } else {
              triggerNotification?.('⚠️ Failed to store cover banner in community-bands bucket.');
            }
          } catch (err) {
            console.error('Failed to upload cover:', err);
            triggerNotification?.('⚠️ Failed to upload cover.');
          }
        });
      }
    };
    reader.readAsDataURL(file);
  };

  const handleLogoUpload = (file: File, isEdit: boolean) => {
    if (file.size > 20 * 1024 * 1024) {
      triggerNotification?.('Please upload a smaller image (under 20MB).');
      return;
    }
    const reader = new FileReader();
    reader.onload = (e) => {
      const dataUrl = e.target?.result as string;
      if (dataUrl) {
        compressLogoImage(dataUrl, 400, async (compressedUrl) => {
          try {
            const userProfileId = userProfile?.id || editingBand?.creator_id || 'profile_anonymous';
            const publicUrl = await uploadBase64ToStorage(compressedUrl, 'community-bands', userProfileId, 'band-logo');
            const finalLogo = (publicUrl && !publicUrl.startsWith('data:')) ? publicUrl : publicUrl;
            if (isEdit) {
              setEditLogoUrl(finalLogo);
              setEditLogoPresetIdx(-1);
            } else {
              setNewBandForm(prev => ({ ...prev, logo_url: finalLogo }));
              setCustomLogoPreset(-1); // Deselect preset
            }
          } catch (err) {
            console.error('Failed to upload logo:', err);
            triggerNotification?.('⚠️ Failed to upload logo.');
          }
        });
      }
    };
    reader.readAsDataURL(file);
  };

  const handleUpdateBand = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingBand) return;
    if (!editName.trim()) {
      triggerNotification?.('Artist name is required.');
      return;
    }

    let updatedLogo = editLogoUrl || (editLogoPresetIdx >= 0 ? logoPresets[editLogoPresetIdx] : editingBand?.logo_url);
    if (updatedLogo && updatedLogo.startsWith('data:')) {
      try {
        const userProfileId = userProfile?.id || editingBand?.creator_id || 'profile_anonymous';
        const publicUrl = await uploadBase64ToStorage(updatedLogo, 'community-bands', userProfileId, 'band-logo');
        if (publicUrl && !publicUrl.startsWith('data:')) {
          updatedLogo = publicUrl;
        }
      } catch (err) {
        console.warn('Failed to upload logo in handleUpdateBand:', err);
      }
    }

    const updatedBandObj = {
      ...editingBand,
      name: editName.trim(),
      band_name: editName.trim(),
      genre: editGenre.trim() || '',
      logo_url: updatedLogo || '',
      is_managed_client: editIsManagedClient,
      management_role: editManagementRole,
      management_commission_pct: editCommissionPct,
      management_day_rate: editDayRate,
      executive_contact_name: editExecutiveContactName,
      executive_contact_email: editExecutiveContactEmail,
      executive_contact_phone: editExecutiveContactPhone,
      client_roster_notes: editClientRosterNotes
    };

    setBands(prev => prev.map(b => b.id === editingBand.id ? updatedBandObj : b));

    try {
      if (editingBand.id) {
        await upsertBandToDatabase(updatedBandObj);
      }
    } catch (err) {
      console.warn('Failed to sync updated band to Supabase:', err);
    }

    addLog?.(`Updated details for managed artist: ${editName.trim()}`);
    setEditingBand?.(null);
  };

  return {
    newBandForm,
    setNewBandForm,
    customLogoPreset,
    setCustomLogoPreset,
    logoPresets,
    editName,
    setEditName,
    editGenre,
    setEditGenre,
    editLogoUrl,
    setEditLogoUrl,
    editLogoPresetIdx,
    setEditLogoPresetIdx,
    editIsManagedClient,
    setEditIsManagedClient,
    editManagementRole,
    setEditManagementRole,
    editCommissionPct,
    setEditCommissionPct,
    editDayRate,
    setEditDayRate,
    editExecutiveContactName,
    setEditExecutiveContactName,
    editExecutiveContactEmail,
    setEditExecutiveContactEmail,
    editExecutiveContactPhone,
    setEditExecutiveContactPhone,
    editClientRosterNotes,
    setEditClientRosterNotes,
    dragActive,
    setDragActive,
    rosterFileInputRef,
    editRosterFileInputRef,
    bandInfoName,
    setBandInfoName,
    bandInfoHomebase,
    setBandInfoHomebase,
    bandInfoFoundedYear,
    setBandInfoFoundedYear,
    bandInfoBio,
    setBandInfoBio,
    bandInfoCustomSlug,
    setBandInfoCustomSlug,
    bandInfoBookingEmail,
    setBandInfoBookingEmail,
    bandInfoBookingPhone,
    setBandInfoBookingPhone,
    bandInfoYoutubeVideo,
    setBandInfoYoutubeVideo,
    bandInfoStreamingUrl,
    setBandInfoStreamingUrl,
    bandInfoTechRider,
    setBandInfoTechRider,
    bandInfoTourVehicle,
    setBandInfoTourVehicle,
    bandInfoMetalArchivesUrl,
    setBandInfoMetalArchivesUrl,
    selectedMicroGenres,
    setSelectedMicroGenres,
    bandLogoUrl,
    setBandLogoUrl,
    bandCoverUrl,
    setBandCoverUrl,
    logoUploaderDragActive,
    setLogoUploaderDragActive,
    coverUploaderDragActive,
    setCoverUploaderDragActive,
    bandInfoLogoFileInputRef,
    bandInfoCoverFileInputRef,
    handleBandInfoLogoUpload,
    handleBandInfoCoverUpload,
    compressLogoImage,
    handleLogoUpload,
    handleUpdateBand
  };
}
