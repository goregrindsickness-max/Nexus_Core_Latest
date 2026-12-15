export type CollaboratorRole = 'BAND_MEMBER' | 'SESSION_ARTIST' | 'ENGINEER' | 'GUEST_FEATURE';

export type ProjectStatus = 'DRAFT' | 'IN_PROGRESS' | 'MIXING' | 'MASTERING' | 'COMPLETED';

export type StemCategory = 'drums' | 'guitars' | 'bass' | 'vocals' | 'synths' | 'other';

export interface ProjectCollaborator {
  id: string;
  project_id: string;
  user_id?: string;
  handle?: string;
  email?: string;
  name?: string;
  avatar_url?: string;
  access_level: CollaboratorRole;
  track_role: string;
  joined_at?: string;
}

export interface StemVersion {
  id: string;
  version_number: number;
  file_url: string;
  file_name?: string;
  file_size_bytes?: number;
  duration_sec?: number;
  uploaded_by?: string;
  uploaded_by_id?: string;
  uploaded_at?: string;
  notes?: string;
}

export interface StemComment {
  id: string;
  timestamp_sec: number;
  user_id?: string;
  user_name: string;
  user_avatar?: string;
  comment: string;
  created_at: string;
}

export interface StemTrack {
  id: string;
  project_id: string;
  band_id?: string;
  title: string;
  track_type?: string;
  track_role?: string;
  instrument_category?: StemCategory;
  volume: number; // 0 to 100
  muted: boolean;
  solo: boolean;
  selected_version_id: string;
  versions: StemVersion[];
  comments?: StemComment[];
  created_by?: string;
  created_at?: string;
}

export interface SongProject {
  id: string;
  band_id?: string;
  title: string;
  bpm: number;
  musical_key: string;
  time_signature?: string;
  status: ProjectStatus;
  created_at?: string;
  updated_at?: string;
  created_by?: string;
  created_by_name?: string;
  description?: string;
  liner_notes?: string;
  credits?: string;
  collaborators?: ProjectCollaborator[];
  stems?: StemTrack[];
}

export interface AudioVaultTrack {
  id: string;
  band_id: string;
  title: string;
  album_title?: string;
  url: string;
  duration?: string;
  duration_sec?: number;
  file_type?: string;
  track_preview_mode?: string;
  track_price?: number;
  track_visibility?: boolean;
  owner_id?: string;
  created_at?: string;
}
