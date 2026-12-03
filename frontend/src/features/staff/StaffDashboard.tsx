import { useMutation, useQuery } from "@tanstack/react-query"
import { Activity, ClipboardList, Flag, Gauge, LogOut, Shield, Users } from "lucide-react"
import { useState } from "react"
import { Link } from "react-router-dom"

import { Button } from "@/components/ui/button"
import { AdoptionPanel } from "@/features/staff/AdoptionPanel"
import { AuditPanel, DataPanel, ModerationPanel, ReportsPanel, UsersPanel } from "@/features/staff/StaffPanels"
import { staffRequest, type Staff } from "@/services/staff.service"

const sections = [
  { id: "overview", label: "Overview", icon: Gauge },
  { id: "users", label: "Users", icon: Users },
  { id: "reports", label: "Reports", icon: Flag },
  { id: "moderation", label: "Moderation", icon: Shield },
  { id: "system", label: "System", icon: Activity },
  { id: "adoption", label: "Adoption", icon: Gauge, admin: true },
  { id: "security", label: "Security", icon: Shield, admin: true },
  { id: "audit", label: "Audit logs", icon: ClipboardList, admin: true },
  { id: "data", label: "Data requests", icon: ClipboardList, admin: true },
] as const

type Module = (typeof sections)[number]["id"]

export function StaffDashboard({ user, onExit }: { user: Staff; onExit: () => Promise<void> }) {
  const [active, setActive] = useState<Module>("overview")
  const exit = useMutation({ mutationFn: onExit })
  const administrator = user.role === "admin"
  const allowed = sections.filter((item) => !("admin" in item) || administrator)
  const section = allowed.find((item) => item.id === active) ?? sections[0]
  return <main className="min-h-dvh bg-background text-foreground lg:grid lg:grid-cols-[15rem_minmax(0,1fr)]">
    <aside className="border-b border-border bg-sidebar p-4 lg:border-r lg:border-b-0 lg:p-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <Link to="/" className="text-lg font-semibold tracking-tight">PulseChat</Link>
          <p className="text-sm capitalize text-muted-foreground">{user.username} · {user.role}</p>
        </div>
        <Button variant="ghost" size="sm" disabled={exit.isPending} onClick={() => exit.mutate()}>
          <LogOut aria-hidden="true" className="size-4" /> Sign out
        </Button>
      </div>
      {exit.isError && <p role="alert" className="mt-2 text-sm text-destructive">Could not sign out. Try again.</p>}
      <nav aria-label="Administration" className="mt-5 flex flex-wrap gap-1 lg:grid">
        {allowed.map(({ id, label, icon: Icon }) => <Button key={id} size="sm"
          aria-current={id === section.id ? "page" : undefined}
          variant={id === section.id ? "secondary" : "ghost"} className="justify-start" onClick={() => setActive(id)}>
          <Icon aria-hidden="true" className="size-4" />{label}
        </Button>)}
      </nav>
    </aside>
    <section aria-labelledby="staff-title" className="mx-auto w-full max-w-7xl px-4 py-6 sm:px-8 lg:py-10">
      <h1 id="staff-title" className="mb-5 text-3xl font-semibold tracking-tight">{section.label}</h1>
      {(section.id === "overview" || section.id === "system") && <Stats key={section.id} system={section.id === "system"} />}
      {section.id === "adoption" && <AdoptionPanel />}
      {section.id === "users" && <UsersPanel canBan={administrator} />}
      {section.id === "reports" && <ReportsPanel />}
      {section.id === "moderation" && <ModerationPanel canBan={administrator} />}
      {(section.id === "security" || section.id === "audit") && <AuditPanel key={section.id} category={section.id} />}
      {section.id === "data" && <DataPanel />}
    </section>
  </main>
}

const overview = [
  ["identities", "Active identities"], ["conversations", "Conversations"], ["messages", "Stored messages"],
  ["websockets", "WebSocket connections"], ["restricted", "Restricted identities"], ["open_reports", "Open reports"],
]
const health = [
  ["fastapi", "FastAPI"], ["postgres", "PostgreSQL"], ["websockets", "WebSocket connections"],
  ["requests", "HTTP requests"], ["http_errors", "HTTP errors"], ["server_errors", "Server errors"],
  ["mean_latency_ms", "Mean latency (ms)"], ["max_latency_ms", "Max latency (ms)"], ["websocket_errors", "WebSocket errors"],
]

function Stats({ system }: { system: boolean }) {
  const path = system ? "/system" : "/overview"
  const data = useQuery({
    queryKey: [path], queryFn: ({ signal }) => staffRequest<Record<string, string | number>>(path, signal),
    refetchInterval: 10_000,
  })
  if (data.isPending) return <p role="status">Loading statistics…</p>
  if (data.isError) return <p role="alert" className="text-destructive">Statistics unavailable.</p>
  return <dl className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
    {(system ? health : overview).map(([key, label]) => <div key={key} className="rounded-xl border border-border bg-card p-5">
      <dt className="text-sm text-muted-foreground">{label}</dt>
      <dd className="mt-2 text-2xl font-semibold tabular-nums">{data.data[key]?.toLocaleString() ?? "—"}</dd>
    </div>)}
  </dl>
}
