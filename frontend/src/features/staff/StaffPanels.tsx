import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { useState, type FormEvent, type ReactNode } from "react"

import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Textarea } from "@/components/ui/textarea"
import { useDebounce } from "@/hooks/useDebounce"
import {
  staffRequest, type DataRequest, type Evidence, type Page, type Report, type ReportState,
  type Sanction, type SanctionKind, type StaffEvent, type StaffUser, type UserActivity,
} from "@/services/staff.service"

const card = "min-w-0 rounded-xl border border-border bg-card p-4"
const selectStyle = "rounded-md border border-border bg-card p-2 text-sm"
const wrap = "whitespace-pre-wrap [overflow-wrap:anywhere]"
const date = (value: string) => new Date(value).toLocaleString()
const ongoing = (value: string | null) => value !== null && Date.parse(value) > Date.now()

function usePage<T>(path: string, offset: number) {
  const separator = path.includes("?") ? "&" : "?"
  return useQuery({
    queryKey: [path, offset],
    queryFn: ({ signal }) => staffRequest<Page<T>>(`${path}${separator}offset=${offset}`, signal),
  })
}

function useAction() {
  const client = useQueryClient()
  return useMutation({
    mutationFn: ({ path, method = "POST", body }: { path: string; method?: string; body?: unknown }) =>
      staffRequest<unknown>(path, undefined, method, body),
    onSuccess: () => void client.invalidateQueries({ predicate: (query) => query.queryKey[0] !== "evidence" }),
  })
}

function ErrorText({ error }: { error: Error | null }) {
  return error && <p role="alert" className="my-2 text-sm text-destructive">{error.message}</p>
}

function Pagination({ offset, next, change }: { offset: number; next: number | null; change: (value: number) => void }) {
  return <nav aria-label="Pagination" className="mt-4 flex flex-wrap items-center gap-2">
    <Button variant="outline" disabled={offset === 0} onClick={() => change(Math.max(0, offset - 30))}>Previous</Button>
    <span className="text-sm text-muted-foreground">Page {offset / 30 + 1}</span>
    <Button variant="outline" disabled={next === null} onClick={() => { if (next !== null) change(next) }}>Next</Button>
  </nav>
}

function List<T>({ rows, children }: { rows: T[]; children: (row: T) => ReactNode }) {
  return rows.length ? <ul className="grid gap-2">{rows.map(children)}</ul> : <p className="py-3 text-sm text-muted-foreground">No matching records.</p>
}

function PageList<T>({ path, offset, change, children }: {
  path: string; offset: number; change: (value: number) => void; children: (row: T) => ReactNode
}) {
  const query = usePage<T>(path, offset)
  if (query.isPending) return <p role="status">Loading…</p>
  if (query.error) return <ErrorText error={query.error} />
  return query.data && <>
    <List rows={query.data.items}>{children}</List>
    <Pagination offset={offset} next={query.data.next_offset} change={change} />
  </>
}

function accountStatus(user: StaffUser) {
  if (!user.is_active) return "Inactive"
  if (user.moderation_banned) return "Banned"
  if (ongoing(user.access_suspended_until)) return "Suspended"
  return ongoing(user.contact_restricted_until) || ongoing(user.suspended_until) ? "Restricted" : "Active"
}

export function UsersPanel({ canBan }: { canBan: boolean }) {
  const [search, setSearch] = useState("")
  const [offset, setOffset] = useState(0)
  const [selected, setSelected] = useState<StaffUser>()
  const value = useDebounce(search.trim(), 250)
  return <div className="grid gap-4 xl:grid-cols-2">
    <section aria-label="Identities">
      <label className="mb-3 grid gap-1 text-sm">Search identities<Input value={search} maxLength={80}
        onChange={(event) => { setSearch(event.target.value); setOffset(0) }} placeholder="Username or display name" /></label>
      <PageList<StaffUser> path={"/users?q=" + encodeURIComponent(value)} offset={offset} change={setOffset}>{(user) =>
        <li key={user.id} className={card}>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className={wrap}>
              <p>{user.display_name} <span className="text-muted-foreground">@{user.username}</span></p>
              <p className="text-sm capitalize text-muted-foreground">{user.role} · {accountStatus(user)}</p>
            </div>
            <Button size="sm" variant="outline" aria-pressed={selected?.id === user.id} onClick={() => setSelected(user)}>Activity</Button>
          </div>
        </li>
      }</PageList>
    </section>
    {selected && <UserActivityPanel key={selected.id} user={selected} canBan={canBan} />}
  </div>
}

function UserActivityPanel({ user, canBan }: { user: StaffUser; canBan: boolean }) {
  const [offset, setOffset] = useState(0)
  const query = useQuery({
    queryKey: ["activity", user.id, offset],
    queryFn: ({ signal }) => staffRequest<UserActivity>(`/users/${user.id}/activity?offset=${offset}`, signal),
  })
  return <section className={card} aria-label={`Activity for ${user.username}`}>
    <h2 className="mb-3 text-lg font-semibold">Activity for @{user.username}</h2>
    {user.role === "user" && <SanctionForm id={user.id} canBan={canBan} />}
    {query.isPending && <p role="status">Loading activity…</p>}
    <ErrorText error={query.error} />
    {query.data && <>
      <h3 className="mt-5 mb-2 font-medium">Active sessions</h3>
      <List rows={query.data.sessions.items}>{(session) =>
        <li key={session.session_id} className="rounded-md bg-muted p-2 text-sm">
          Started {date(session.created_at)}
        </li>
      }</List>
      <h3 className="mt-5 mb-2 font-medium">Sanction history</h3>
      <Sanctions rows={query.data.sanctions.items} canBan={canBan} />
      <Pagination offset={offset} next={query.data.sanctions.next_offset ?? query.data.sessions.next_offset} change={setOffset} />
    </>}
  </section>
}

function SanctionForm({ id, canBan }: { id: string; canBan: boolean }) {
  const [kind, setKind] = useState<SanctionKind>("warning")
  const action = useAction()
  const timed = kind === "restriction" || kind === "suspension"
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (kind === "ban" && !window.confirm("Ban this identity and revoke its sessions?")) return
    const element = event.currentTarget
    const form = new FormData(element)
    action.mutate({
      path: `/users/${id}/sanctions`,
      body: { kind, reason: form.get("reason"), minutes: timed ? Number(form.get("minutes")) : null },
    }, { onSuccess: () => element.reset() })
  }
  return <form className="grid gap-3 rounded-lg border border-border p-3" onSubmit={submit}>
    <label className="grid gap-1 text-sm">Sanction
      <select className={selectStyle} value={kind} onChange={(event) => setKind(event.target.value as SanctionKind)}>
        <option value="warning">Warning</option><option value="restriction">Restriction</option>
        <option value="suspension">Suspension</option>{canBan && <option value="ban">Ban</option>}
      </select>
    </label>
    {timed && <label className="grid gap-1 text-sm">Duration in minutes<Input name="minutes" type="number" min={1} max={10080} required /></label>}
    <label className="grid gap-1 text-sm">Reason shown to the affected user<Textarea name="reason" rows={2} maxLength={500} required /></label>
    <Button type="submit" disabled={action.isPending}>Apply sanction</Button>
    {action.isSuccess && <p role="status" className="text-sm text-success">Sanction applied.</p>}
    <ErrorText error={action.error} />
  </form>
}

function Sanctions({ rows, canBan }: { rows: Sanction[]; canBan: boolean }) {
  return <List rows={rows}>{(row) => <SanctionRow key={row.id} row={row} canBan={canBan} />}</List>
}

function SanctionRow({ row, canBan }: { row: Sanction; canBan: boolean }) {
  const action = useAction()
  return <li className={card}>
    <p className="capitalize">{row.kind} · {date(row.created_at)}</p>
    <p className={wrap}>{row.reason}</p>
    <p className="text-xs text-muted-foreground [overflow-wrap:anywhere]">Identity {row.user_id} · Staff {row.actor_id}</p>
    {row.expires_at && <p className="text-sm text-muted-foreground">Expires {date(row.expires_at)}</p>}
    {row.revoked_at && <p className="text-sm text-muted-foreground">Revoked {date(row.revoked_at)}</p>}
    {!row.revoked_at && (row.kind !== "ban" || canBan) && <Button className="mt-2" size="sm" variant="outline" disabled={action.isPending}
      onClick={() => action.mutate({ path: `/sanctions/${row.id}/revoke` })}>Revoke</Button>}
    <ErrorText error={action.error} />
  </li>
}

export function ModerationPanel({ canBan }: { canBan: boolean }) {
  const [offset, setOffset] = useState(0)
  return <PageList<Sanction> path="/sanctions" offset={offset} change={setOffset}>
    {(row) => <SanctionRow key={row.id} row={row} canBan={canBan} />}
  </PageList>
}

export function ReportsPanel() {
  const [offset, setOffset] = useState(0)
  const [filter, setFilter] = useState("pending")
  const [selected, setSelected] = useState<string>()
  return <section>
    <label className="mb-4 flex flex-wrap items-center gap-2 text-sm">Status
      <select className={selectStyle} value={filter} onChange={(event) => {
        setFilter(event.target.value); setOffset(0); setSelected(undefined)
      }}>
        <option value="">All</option><option value="pending">Pending</option><option value="reviewing">Reviewing</option>
        <option value="resolved">Resolved</option><option value="dismissed">Dismissed</option>
      </select>
    </label>
    <PageList<Report> path={filter ? `/reports?state=${filter}` : "/reports"} offset={offset}
      change={(next) => { setSelected(undefined); setOffset(next) }}>{(row) => <li className={card} key={row.id}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <p className="capitalize">{row.category} · {row.target_type} · {row.state}</p>
          <p className="text-xs text-muted-foreground [overflow-wrap:anywhere]">{date(row.created_at)} · Identity {row.subject_id}</p>
        </div>
        <Button variant="outline" size="sm" aria-expanded={selected === row.id}
          onClick={() => setSelected(selected === row.id ? undefined : row.id)}>{selected === row.id ? "Close evidence" : "Review evidence"}</Button>
      </div>
      {selected === row.id && <ReportDetail row={row} />}
    </li>}</PageList>
  </section>
}

function ReportDetail({ row }: { row: Report }) {
  const action = useAction()
  const evidence = useQuery({
    queryKey: ["evidence", row.id],
    queryFn: ({ signal }) => staffRequest<Evidence>(`/reports/${row.id}/evidence`, signal, "POST"),
    staleTime: Infinity, refetchOnWindowFocus: false,
  })
  const decide = (state: ReportState) => action.mutate({ path: `/reports/${row.id}`, method: "PATCH", body: { state } })
  return <div className="mt-3 grid gap-2 border-t border-border pt-3 text-sm">
    {evidence.isPending && <p role="status">Loading evidence…</p>}
    <ErrorText error={evidence.error} />
    {evidence.data && <>
      <p className={wrap}>{evidence.data.description ?? "No description submitted."}</p>
      {evidence.data.evidence && <blockquote className={`rounded-md border-l-2 border-ring bg-muted p-3 ${wrap}`}>{evidence.data.evidence}</blockquote>}
      {row.state === "pending" && <Button size="sm" disabled={action.isPending} onClick={() => decide("reviewing")}>Start review</Button>}
      {row.state === "reviewing" && <div className="flex gap-2">
        <Button size="sm" disabled={action.isPending} onClick={() => decide("resolved")}>Resolve</Button>
        <Button size="sm" variant="outline" disabled={action.isPending} onClick={() => decide("dismissed")}>Dismiss</Button>
      </div>}
    </>}
    <ErrorText error={action.error} />
  </div>
}

export function AuditPanel({ category }: { category: "security" | "audit" }) {
  const [offset, setOffset] = useState(0)
  return <PageList<StaffEvent> path={`/events/${category}`} offset={offset} change={setOffset}>{(row) =>
    <li className={card} key={row.id}>
      <p className="capitalize">{row.action.replaceAll("_", " ")}</p>
      <p className="text-xs text-muted-foreground [overflow-wrap:anywhere]">
        {date(row.created_at)}{row.actor_id && ` · Staff ${row.actor_id}`}{row.target_id && ` · Target ${row.target_id}`}
      </p>
    </li>
  }</PageList>
}

export function DataPanel() {
  const [offset, setOffset] = useState(0)
  const action = useAction()
  function decide(row: DataRequest, resolution: "completed" | "declined" | "erase") {
    if (resolution === "erase" && !window.confirm("Permanently remove this identity’s sign-in credentials and profile details?")) return
    action.mutate({ path: `/data/${row.id}`, method: "PATCH", body: { resolution } })
  }
  return <>
    <ErrorText error={action.error} />
    <PageList<DataRequest> path="/data" offset={offset} change={setOffset}>{(row) =>
      <li className={card} key={row.id}>
        <p className="capitalize">{row.kind} · {row.resolution ?? "Pending"}</p>
        <p className="text-xs text-muted-foreground [overflow-wrap:anywhere]">{date(row.created_at)} · Identity {row.user_id}</p>
        {row.description && <p className={`my-2 text-sm ${wrap}`}>{row.description}</p>}
        {!row.resolved_at && <div className="mt-3 flex flex-wrap gap-2">
          <Button disabled={action.isPending} size="sm" onClick={() => decide(row, row.kind === "erasure" ? "erase" : "completed")}>
            {row.kind === "erasure" ? "Erase identity" : "Mark completed"}
          </Button>
          <Button disabled={action.isPending} size="sm" variant="outline" onClick={() => decide(row, "declined")}>Decline</Button>
        </div>}
      </li>
    }</PageList>
  </>
}
