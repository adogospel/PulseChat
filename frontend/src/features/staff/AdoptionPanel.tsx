import { useQuery } from "@tanstack/react-query"

import { staffRequest } from "@/services/staff.service"

type Adoption = {
  identities: number
  active: number
  shares: number
  opens: number
  invitations: number
  first_responses: number
  devices: number
  subscribers: number
  activations: number
  retention: Record<"1" | "7" | "30", { eligible: number; returned: number }>
  delivery: Partial<Record<"accepted" | "temporary" | "failed" | "gone", number>>
}

const metrics = [
  ["identities", "Identities created"], ["active", "Active participants"],
  ["shares", "Link-sharing identity days"], ["opens", "Link-opening identity days"],
  ["invitations", "Invitation acceptance identity days"], ["first_responses", "Identities with a first reply"],
  ["devices", "Subscribed devices"], ["subscribers", "Subscribed identities"],
  ["activations", "Device activations"],
] as const

export function AdoptionPanel() {
  const result = useQuery({
    queryKey: ["staff-adoption"],
    queryFn: ({ signal }) => staffRequest<Adoption>("/adoption", signal),
    staleTime: 60_000,
  })
  if (result.isPending) return <p role="status">Loading adoption statistics…</p>
  if (result.isError) return <p role="alert">Adoption statistics are unavailable.</p>
  const data = result.data
  const accepted = data.delivery.accepted ?? 0
  const errors = (data.delivery.temporary ?? 0) + (data.delivery.failed ?? 0) + (data.delivery.gone ?? 0)
  return <div className="grid gap-5">
    <p className="text-sm text-muted-foreground">Last 30 UTC days. Engagement and retention use identities that chose to participate. Subscriptions show the current total.</p>
    <dl className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
      {metrics.map(([field, label]) => <div key={field} className="rounded-xl border border-border bg-card p-4">
        <dt className="text-sm text-muted-foreground">{label}</dt>
        <dd className="mt-1 text-2xl font-semibold tabular-nums">{data[field].toLocaleString()}</dd>
      </div>)}
    </dl>
    <section aria-labelledby="retention-title" className="rounded-xl border border-border p-4">
      <h2 id="retention-title" className="mb-3 font-semibold">Retention</h2>
      <ul className="grid gap-2 sm:grid-cols-3">
        {(["1", "7", "30"] as const).map((day) => {
          const { returned, eligible } = data.retention[day]
          return <li key={day} className="text-sm">Day {day} · {returned} / {eligible} returned</li>
        })}
      </ul>
    </section>
    <section aria-labelledby="delivery-title" className="rounded-xl border border-border p-4">
      <h2 id="delivery-title" className="mb-2 font-semibold">Push providers</h2>
      <p className="text-sm text-muted-foreground">{accepted} accepted attempts · {errors} errors · {accepted + errors ? ((100 * accepted) / (accepted + errors)).toFixed(1) + "%" : "—"} accepted</p>
      <p className="mt-1 text-xs text-muted-foreground">The provider response measures acceptance. Device display depends on the browser and operating system.</p>
    </section>
  </div>
}
