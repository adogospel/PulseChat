import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { useState, type FormEvent } from "react"
import { Link } from "react-router-dom"

import { Button } from "@/components/ui/button"
import { Textarea } from "@/components/ui/textarea"
import { api } from "@/services/api"
import { safetyError } from "@/services/safety.service"

type Kind = "access" | "erasure" | "appeal"
type RequestEntry = { id: string; kind: Kind; created_at: string; resolution: string | null }
type Notice = { id: string; kind: string; reason: string; created_at: string; revoked_at: string | null }
const key = ["personal-data-requests"]

export function DataRequests() {
  const [kind, setKind] = useState<Kind>("access")
  const [description, setDescription] = useState("")
  const [offset, setOffset] = useState(0)
  const client = useQueryClient()
  const requests = useQuery({
    queryKey: [...key, offset], queryFn: async ({ signal }) =>
      (await api.get<RequestEntry[]>("/data/requests", { signal, params: { offset } })).data,
  })
  const notices = useQuery({
    queryKey: ["personal-moderation-notices"], queryFn: async ({ signal }) =>
      (await api.get<Notice[]>("/data/notices", { signal })).data,
  })
  const submit = useMutation({
    mutationFn: () => api.post("/data/requests", { kind, description: description.trim() || null }),
    onSuccess: () => {
      setDescription("")
      setOffset(0)
      void client.invalidateQueries({ queryKey: key })
    },
  })
  function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (kind === "erasure" && !window.confirm("Request deletion of this identity and its sign-in credentials? Previously shared messages may remain.")) return
    submit.mutate()
  }
  return <section className="grid gap-4 rounded-2xl border border-border bg-card p-4 sm:p-6">
    <div>
      <h3 className="font-semibold">Personal data and appeals</h3>
      <p className="mt-1 text-sm text-muted-foreground">Request a copy of your data, identity erasure, or a moderation review.</p>
    </div>
    <form onSubmit={save} className="grid items-start gap-3">
      <label className="grid gap-2 text-sm">Request type
        <select value={kind} onChange={(event) => setKind(event.target.value as Kind)}
          className="w-full rounded-md border border-input bg-popover p-2">
          <option value="access">Access to my data</option><option value="erasure">Erase my identity</option><option value="appeal">Appeal a decision</option>
        </select>
      </label>
      <label className="grid gap-2 text-sm">Context (optional)<Textarea rows={2} maxLength={500} value={description} onChange={(event) => setDescription(event.target.value)} /></label>
      <Button className="justify-self-start" type="submit" disabled={submit.isPending}>Submit request</Button>
      {submit.isSuccess && <p role="status" className="text-sm text-success">Request received.</p>}
      {submit.error && <p role="alert" className="text-sm text-destructive">{safetyError(submit.error)}</p>}
    </form>
    {requests.isError && <p role="alert" className="text-sm text-destructive">Could not load your requests.</p>}
    {!!requests.data?.length && <ul className="grid gap-2">{requests.data.map((request) =>
      <li key={request.id} className="rounded-md bg-muted p-2 text-sm capitalize">
        {request.kind} · {request.resolution ?? "Pending"} · {new Date(request.created_at).toLocaleDateString()}
      </li>)}</ul>}
    {(offset > 0 || requests.data?.length === 30) && <div className="flex gap-2">
      <Button variant="outline" disabled={offset === 0} onClick={() => setOffset(offset - 30)}>Previous</Button>
      <Button variant="outline" disabled={requests.data?.length !== 30 || offset >= 9990} onClick={() => setOffset(offset + 30)}>Next</Button>
    </div>}
    {!!notices.data?.length && <div className="grid gap-2">
      <h4 className="font-medium">Moderation notices</h4>
      <ul className="grid gap-2">{notices.data.map((notice) => <li key={notice.id} className="rounded-md bg-muted p-2 text-sm">
        <p className="capitalize">{notice.kind} · {new Date(notice.created_at).toLocaleDateString()}{notice.revoked_at && " · Revoked"}</p>
        <p className="whitespace-pre-wrap [overflow-wrap:anywhere] text-muted-foreground">{notice.reason}</p>
      </li>)}</ul>
    </div>}
    <nav aria-label="Policies" className="flex flex-wrap gap-3 text-sm text-brand">
      <Link to="/privacy">Privacy</Link><Link to="/terms">Terms</Link><Link to="/community">Community guidelines</Link><Link to="/support">Contact</Link>
    </nav>
  </section>
}
