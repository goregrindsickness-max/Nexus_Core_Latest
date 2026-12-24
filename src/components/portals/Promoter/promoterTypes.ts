export type PromoterSectionMode =
  | 'calendar'
  | 'shows'
  | 'regional'
  | 'workspace'
  | 'offers'
  | 'sales';

export interface RoutingBeacon {
  id: string;
  band_id?: string;
  band_name: string;
  target_region: string;
  start_date: string;
  end_date: string;
  availability_start?: string;
  availability_end?: string;
  radius_miles?: number;
  booking_email: string;
  contact_local?: string;
  created_at: string;
  genre_tags?: string[];
  is_active?: boolean;
}
