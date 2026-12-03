import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { useState } from "react"
import { useNavigate } from "react-router-dom"
import { toast } from "sonner"

import { Button } from "@/components/ui/button"
import { SafetyDialog, type SafetyAction } from "@/features/safety/SafetyDialog"
import { decideRequest, listRequests, markRequestsSeen, safetyError } from "@/services/safety.service"
import { permanent, retentionLabel } from "@/types/lifecycle.types"

export function RequestsPanel({ showSent = false }: { showSent?: boolean }) {
  const [open, setOpen] = useState(showSent)
  const [incoming, setIncoming] = useState(!showSent)
  const [dialog, setDialog] = useState<SafetyAction>()
  const query = useQueryClient()
  const navigate = useNavigate()
  const requests = useQuery({ queryKey: ["safety", "requests"], queryFn: ({ signal }) => listRequests(signal) })
  const mark = useMutation({
    mutationFn: markRequestsSeen,
    onSuccess: () => void query.invalidateQueries({ queryKey: ["safety", "requests"] }),
    onError: (error) => toast.error(safetyError(error)),
  })
  const change = useMutation({
    mutationFn: ({ id, action }: { id: string; action: "accept" | "reject" | "cancel" }) => decideRequest(id, action),
    onSuccess: (result) => {
      void query.invalidateQueries({ queryKey: ["safety", "requests"] })
      void query.invalidateQueries({ queryKey: ["realtime"] })
      if (result.conversation_id && result.state === "accepted") void navigate(`/chat/${result.conversation_id}`)
    },
    onError: (error) => toast.error(safetyError(error)),
  })
  const unseen = requests.data?.filter((row) => row.incoming && !row.seen && row.state === "pending").length ?? 0
  const rows = requests.data?.filter((row) => row.incoming === incoming) ?? []
  return <section aria-label="Conversation requests" className="mb-5 grid gap-3">
    <Button variant="outline" aria-expanded={open} className="justify-self-start" onClick={() => {
      setOpen(!open)
      if (!open && unseen) mark.mutate()
    }}>Conversation requests {unseen > 0 && <span aria-label={`${unseen} unread`} className="rounded-full bg-brand-soft px-2 py-0.5 text-xs">{unseen}</span>}</Button>
    {open && <>
      <div className="flex flex-wrap gap-2">
        <Button variant={incoming ? "secondary" : "ghost"} aria-pressed={incoming} onClick={() => { setIncoming(true); if (unseen) mark.mutate() }}>Received</Button>
        <Button variant={!incoming ? "secondary" : "ghost"} aria-pressed={!incoming} onClick={() => setIncoming(false)}>Sent</Button>
      </div>
      {requests.isPending && <p role="status" className="text-sm text-muted-foreground">Loading requests…</p>}
      {requests.isError && <Button variant="ghost" onClick={() => void requests.refetch()}>Retry loading requests</Button>}
      {requests.isSuccess && rows.length === 0 && <p className="text-sm text-muted-foreground">No {incoming ? "received" : "sent"} requests.</p>}
      {unseen > 0 && incoming && <Button variant="ghost" onClick={() => mark.mutate()}>Mark as read</Button>}
      <ul className="grid gap-2">
        {rows.map((row) => <li key={row.id} className="grid gap-2 rounded-xl border border-border bg-card p-3">
          <div className="flex flex-wrap justify-between gap-1">
            <p className="font-medium [overflow-wrap:anywhere]">{row.peer.display_name} <span className="text-sm text-muted-foreground">@{row.peer.username}</span></p>
            <span className="text-xs capitalize text-muted-foreground">{row.state}</span>
          </div>
          <p className="whitespace-pre-wrap text-sm text-muted-foreground [overflow-wrap:anywhere]">{row.introduction}</p>
          <p className="text-sm text-brand">{retentionLabel(row.terms ?? permanent)}</p>
          <div className="flex flex-wrap gap-1">
            {row.state === "pending" && (row.incoming ? <>
              <Button className="chat-primary" disabled={change.isPending} onClick={() => change.mutate({ id: row.id, action: "accept" })}>Accept request and terms</Button>
              <Button variant="outline" disabled={change.isPending} onClick={() => change.mutate({ id: row.id, action: "reject" })}>Decline</Button>
            </> : <Button variant="outline" disabled={change.isPending} onClick={() => change.mutate({ id: row.id, action: "cancel" })}>Cancel request</Button>)}
            {row.state === "accepted" && row.conversation_id && <Button variant="outline" onClick={() => void navigate(`/chat/${row.conversation_id}`)}>Open conversation</Button>}
            {row.incoming && <>
              <Button variant="ghost" onClick={() => setDialog({ kind: "block", id: row.peer.id, label: row.peer.display_name })}>Block</Button>
              <Button variant="ghost" onClick={() => setDialog({ kind: "report", target: { type: "request", ref: row.id, label: "request" } })}>Report</Button>
            </>}
          </div>
        </li>)}
      </ul>
    </>}
    {dialog && <SafetyDialog action={dialog} onClose={() => setDialog(undefined)} />}
  </section>
}
