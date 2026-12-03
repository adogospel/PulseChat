import { useQuery } from "@tanstack/react-query"
import { useState, type FormEvent } from "react"

import { queryClient } from "@/app/query-client"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog"
import { refreshLifecycle, scrubConversation } from "@/features/conversations/conversations.queries"
import { RetentionPicker } from "@/features/conversations/RetentionPicker"
import { conversationAction, readOffer } from "@/services/lifecycle.service"
import { safetyError } from "@/services/safety.service"
import type { Conversation } from "@/types/conversation.types"
import { permanent, retentionLabel, validTerms, type Terms } from "@/types/lifecycle.types"

export function ConversationControls({ conversation, userId, onClose }: {
  conversation: Conversation; userId: string; onClose: () => void
}) {
  const [terms, setTerms] = useState<Terms>(permanent)
  const [confirm, setConfirm] = useState<"close" | "clear-history">()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState("")
  const id = conversation.id
  const offerQuery = useQuery({
    queryKey: ["realtime", "retention-offer", id], queryFn: ({ signal }) => readOffer(id, signal),
  })
  const offer = offerQuery.data
  const state = conversation.state ?? "active"

  async function apply(action: string, body?: unknown) {
    if (busy) return
    setBusy(true)
    setError("")
    try {
      await conversationAction(id, action, body)
      if (action === "clear-history") scrubConversation(id, false)
      setConfirm(undefined)
      await Promise.all([
        refreshLifecycle(id),
        queryClient.invalidateQueries({ queryKey: ["realtime", "retention-offer", id] }),
      ])
    } catch (failure) {
      setError(safetyError(failure))
    } finally {
      setBusy(false)
    }
  }

  function propose(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (validTerms(terms)) void apply("retention-offer", { terms, reopen: state === "closed" })
  }

  return <Dialog open onOpenChange={(open) => { if (!open && !busy) onClose() }}>
    <DialogContent className="max-h-[90dvh] overflow-y-auto">
      <DialogTitle>Conversation settings</DialogTitle>
      <div className="grid gap-3">
        <p className="text-sm text-muted-foreground">{retentionLabel({ mode: conversation.retention_mode ?? "permanent", until: conversation.expires_at })}</p>
        <div className="flex flex-wrap gap-2">
          {state === "active" && <Button size="sm" variant="outline" onClick={() => setConfirm("close")}>Close for both</Button>}
          <Button size="sm" variant="outline" disabled={busy} onClick={() => void apply("archive", { enabled: !conversation.archived })}>
            {conversation.archived ? "Unarchive" : "Archive for me"}
          </Button>
          {state !== "expired" && <Button size="sm" variant="outline" onClick={() => setConfirm("clear-history")}>Clear history for me</Button>}
          <Button size="sm" variant="outline" disabled={busy} onClick={() => void apply("request-mute", { enabled: !conversation.requests_muted })}>
            {conversation.requests_muted ? "Allow new requests" : "Decline new requests from this contact"}
          </Button>
        </div>
        {confirm && <section className="grid gap-2 rounded-md border border-warning/30 p-3">
          <p className="text-sm">{confirm === "close"
            ? "Close this chat for both participants? Sending stops. Its retention deadline still applies."
            : "Hide all messages sent so far on your own devices? The other participant keeps their view. Messages you receive later can still appear."}</p>
          <div className="flex gap-2">
            <Button variant="outline" size="sm" disabled={busy} onClick={() => setConfirm(undefined)}>Cancel</Button>
            <Button size="sm" disabled={busy} onClick={() => void apply(confirm)}>Confirm</Button>
          </div>
        </section>}
        {offerQuery.isPending && <p role="status" className="text-sm">Checking proposals…</p>}
        {offerQuery.isError && <p role="alert" className="text-sm text-destructive">Could not load retention proposals.</p>}
        {offer ? <section className="grid gap-2 rounded-lg border border-border p-3">
          <h3 className="font-medium">{offer.reopen ? "Reopening proposal" : "Retention proposal"}</h3>
          <p className="text-sm">{retentionLabel(offer.terms)}</p>
          <div className="flex gap-2">
            {offer.proposer_id === userId ? <>
              <span className="self-center text-sm text-muted-foreground">Waiting for the other participant</span>
              <Button size="sm" disabled={busy} onClick={() => void apply(`retention-offer/${offer.id}`, { action: "cancel" })}>Withdraw</Button>
            </> : <>
              <Button size="sm" disabled={busy} onClick={() => void apply(`retention-offer/${offer.id}`, { action: "accept" })}>Accept these terms</Button>
              <Button size="sm" disabled={busy} variant="outline" onClick={() => void apply(`retention-offer/${offer.id}`, { action: "reject" })}>Decline</Button>
            </>}
          </div>
        </section> : offerQuery.isSuccess && state !== "expired" && <form onSubmit={propose} className="grid gap-2">
          <RetentionPicker value={terms} onChange={setTerms} />
          <Button type="submit" disabled={busy || !validTerms(terms)}>{state === "closed" ? "Propose reopening" : "Propose new terms"}</Button>
        </form>}
        {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
      </div>
    </DialogContent>
  </Dialog>
}
