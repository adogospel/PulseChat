export interface PublicUser {
  id: string
  username: string
  pulse_id: string
  email: string | null
  display_name: string
  bio: string | null
  avatar_url: string | null
  is_active: boolean
  last_seen_at: string | null
  created_at: string
  updated_at: string
}
