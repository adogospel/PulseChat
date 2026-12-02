export type Staff = { id: string; username: string; role: "moderator" | "admin" }
export type Page<T> = { items: T[]; next_offset: number | null }
export type SanctionKind = "warning" | "restriction" | "suspension" | "ban"
export type ReportState = "pending" | "reviewing" | "resolved" | "dismissed"
export type StaffUser = {
  id: string; username: string; display_name: string; role: "user" | Staff["role"]; is_active: boolean
  moderation_banned: boolean; access_suspended_until: string | null; contact_restricted_until: string | null
  suspended_until: string | null
}
export type Report = {
  id: string; subject_id: string; target_type: string; category: string; state: ReportState; created_at: string
}
export type Evidence = { description: string | null; evidence: string | null }
export type Sanction = {
  id: string; user_id: string; actor_id: string; kind: SanctionKind; reason: string
  created_at: string; expires_at: string | null; revoked_at: string | null
}
export type Device = { session_id: string; created_at: string; expires_at: string }
export type UserActivity = { sanctions: Page<Sanction>; sessions: Page<Device> }
export type StaffEvent = {
  id: number; actor_id: string | null; target_id: string | null; action: string; created_at: string
}
export type DataRequest = {
  id: string; user_id: string; kind: "access" | "erasure" | "appeal"; created_at: string
  description: string | null; resolved_at: string | null; resolution: string | null
}

export class StaffError extends Error {
  readonly status: number

  constructor(status: number, message: string) {
    super(message)
    this.status = status
  }
}

export async function staffRequest<T>(path: string, signal?: AbortSignal, method = "GET", input?: unknown): Promise<T> {
  const response = await fetch(`/api/v1/admin${path}`, {
    cache: "no-store", credentials: "same-origin", signal, method,
    ...(input !== undefined ? { headers: { "Content-Type": "application/json" }, body: JSON.stringify(input) } : {}),
  })
  if (!response.ok) {
    const error: unknown = await response.json().catch(() => null)
    const detail = error && typeof error === "object" && "detail" in error && typeof error.detail === "string"
      ? error.detail : "The request could not be completed."
    throw new StaffError(response.status, detail)
  }
  if (response.status === 204) return undefined as T
  return response.json() as Promise<T>
}
