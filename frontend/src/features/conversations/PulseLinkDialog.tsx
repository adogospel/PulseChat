import { useQuery, useQueryClient } from "@tanstack/react-query"
import { useState, type FormEvent } from "react"

import { Turnstile } from "@/components/common/Turnstile"
import { UserAvatar } from "@/components/common/UserAvatar"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog"
import { linkTarget } from "@/features/contact-sharing/contact-link"
import { ShareLink } from "@/features/contact-sharing/ShareLink"
import { RetentionPicker } from "@/features/conversations/RetentionPicker"
import { useChallenge } from "@/hooks/useChallenge"
import { createContactLink, createPulseLink, listPulseLinks, readContactLink, revokePulseLink, type ContactLink } from "@/services/lifecycle.service"
import { safetyError } from "@/services/safety.service"
import { useAuthStore } from "@/stores/auth.store"
import { permanent, retentionLabel, validTerms, type Terms } from "@/types/lifecycle.types"

export function PulseLinkDialog({ onClose }: { onClose: () => void }) {
  const [mode, setMode] = useState<"contact" | "invite">("contact")
  const [terms, setTerms] = useState<Terms>(permanent)
  const [minutes, setMinutes] = useState(1440)
  const [token, setToken] = useState<string>()
  const [revision, setRevision] = useState(0)
  const [link, setLink] = useState<{ id: string; url: string }>()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState("")
  const [feedback, setFeedback] = useState("")
  const [pendingRevoke, setPendingRevoke] = useState<{ id: string; kind: "contact" | "invite" }>()
  const user = useAuthStore((state) => state.user)
  const pulseId = user?.pulse_id
  const challenge = useChallenge()
  const query = useQueryClient()
  const list = useQuery({ queryKey: ["pulse-links", "invites"], queryFn: ({ signal }) => listPulseLinks(signal), enabled: mode === "invite" })
  const contact = useQuery({ queryKey: ["pulse-links", "contact"], queryFn: ({ signal }) => readContactLink(signal), enabled: mode === "contact" })
  const ready = challenge.data?.required === false || Boolean(token)
  const needsForm = mode === "invite" || (contact.isSuccess && !contact.data)

  function changeMode(next: typeof mode) {
    if (next === mode) return
    setMode(next)
    setError("")
    setToken(undefined)
    setRevision((value) => value + 1)
  }

  async function create(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!ready || busy || (mode === "invite" && !validTerms(terms))) return
    setError("")
    setBusy(true)
    try {
      const version = useAuthStore.getState().version
      if (mode === "contact") {
        const generated = await createContactLink(token)
        if (version !== useAuthStore.getState().version) return
        query.setQueryData<ContactLink | null>(["pulse-links", "contact"], generated)
      } else {
        const generated = await createPulseLink(terms, minutes, token)
        if (version !== useAuthStore.getState().version) return
        const target = linkTarget("invite", generated.token)
        setLink({ id: generated.id, url: window.location.origin + target.pathname + target.hash })
        void query.invalidateQueries({ queryKey: ["pulse-links", "invites"] })
      }
    } catch (failure) {
      setError(safetyError(failure))
    } finally {
      setBusy(false)
      setToken(undefined)
      setRevision((value) => value + 1)
    }
  }

  async function revoke(id: string) {
    setBusy(true)
    setError("")
    try {
      const version = useAuthStore.getState().version
      await revokePulseLink(id)
      if (version !== useAuthStore.getState().version) return
      if (link?.id === id) setLink(undefined)
      setFeedback(pendingRevoke?.kind === "contact" ? "Contact link revoked." : "Invitation revoked.")
      setPendingRevoke(undefined)
      await query.invalidateQueries({ queryKey: ["pulse-links"] })
    } catch (failure) {
      setError(safetyError(failure))
    } finally {
      setBusy(false)
    }
  }

  async function copyPulseId() {
    if (!pulseId) return
    try {
      await navigator.clipboard.writeText(pulseId)
      setFeedback("PulseID copied.")
    } catch {
      setFeedback("Select the PulseID to copy it manually.")
    }
  }

  const contactTarget = contact.data ? linkTarget("contact", contact.data.code) : undefined
  return <Dialog open onOpenChange={(open) => { if (!open && !busy) onClose() }}>
    <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-lg">
      <DialogTitle className="pr-8">Contact Sharing Center</DialogTitle>
      <DialogDescription>Share your contact details or invite one person to chat.</DialogDescription>
      {pulseId && user && <div className="grid gap-3 rounded-2xl border border-bubble-line bg-brand-soft p-4">
        <div className="flex min-w-0 items-center gap-3">
          <UserAvatar name={user.display_name} identity={user.id} />
          <div className="min-w-0">
            <p className="font-heading text-base font-bold [overflow-wrap:anywhere]">{user.display_name}</p>
            <p className="text-sm text-muted-foreground [overflow-wrap:anywhere]">@{user.username}</p>
          </div>
        </div>
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-bubble-line pt-2">
          <code className="select-all break-all text-sm text-brand">{pulseId}</code>
          <Button size="sm" variant="ghost" onClick={() => void copyPulseId()}>Copy PulseID</Button>
        </div>
      </div>}
      <div className="flex flex-wrap gap-2" aria-label="Link type" role="group">
        <Button variant={mode === "contact" ? "secondary" : "outline"} aria-pressed={mode === "contact"} disabled={busy} onClick={() => changeMode("contact")}>My PulseLink</Button>
        <Button variant={mode === "invite" ? "secondary" : "outline"} aria-pressed={mode === "invite"} disabled={busy} onClick={() => changeMode("invite")}>Invitations</Button>
      </div>
      <p className="text-sm text-muted-foreground">{mode === "contact"
        ? "People can use your contact link to send a conversation request. The link stays active until you revoke it, even if you renew your PulseID."
        : "Share an invitation privately. The first eligible person to accept can open a conversation."}</p>
      {mode === "contact" && contact.isPending && <p role="status">Loading your PulseLink…</p>}
      {mode === "contact" && contact.isError && <Button variant="outline" onClick={() => void contact.refetch()}>Retry loading PulseLink</Button>}
      {mode === "contact" && contact.data && contactTarget && <>
        <ShareLink key={contact.data.id} title="Contact link" url={window.location.origin + contactTarget.pathname + contactTarget.hash} />
        <Button variant="ghost" className="justify-self-start text-destructive" disabled={busy || Boolean(pendingRevoke)} onClick={() => {
          if (contact.data) setPendingRevoke({ id: contact.data.id, kind: "contact" })
        }}>Revoke contact link</Button>
      </>}
      {needsForm && <form className="grid gap-2" onSubmit={(event) => void create(event)}>
        {mode === "invite" && <>
          <label className="text-sm font-medium" htmlFor="invite-validity">Invitation expires after</label>
          <select id="invite-validity" className="rounded-lg border border-border bg-muted p-2" value={minutes} onChange={(event) => setMinutes(Number(event.target.value))}>
            <option value={15}>15 minutes</option>
            <option value={60}>1 hour</option>
            <option value={1440}>24 hours</option>
            <option value={10080}>7 days</option>
          </select>
          <RetentionPicker value={terms} onChange={setTerms} />
        </>}
        {challenge.data?.site_key && challenge.data.required && <Turnstile key={revision}
          action="contact" siteKey={challenge.data.site_key} onToken={setToken} />}
        {(challenge.isError || (challenge.data?.required && !challenge.data.site_key)) && <p role="alert">Human verification is unavailable.</p>}
        {challenge.isPending && <p role="status">Checking verification requirements…</p>}
        <Button type="submit" disabled={!ready || busy || (mode === "invite" && !validTerms(terms))}>
          {busy ? "Creating…" : mode === "contact" ? "Create my PulseLink" : "Create invitation"}
        </Button>
      </form>}
      {mode === "invite" && link && <div className="grid gap-2 rounded-xl border border-brand/30 p-3">
        <p>Copy, share or download this invitation now. Its URL is shown once.</p>
        <ShareLink key={link.id} title="Invitation" url={link.url} />
      </div>}
      {mode === "invite" && list.isPending && <p role="status">Loading invitations…</p>}
      {mode === "invite" && !!list.data?.length && <ul aria-label="Active invitations" className="grid gap-2">
        {list.data.map((item) => <li key={item.id} className="flex flex-wrap items-center justify-between gap-2 border-t border-border pt-2 text-sm">
          <span>{retentionLabel(item.terms)}<br />Link expires {new Date(item.expires_at).toLocaleString()}</span>
          <Button size="sm" variant="outline" disabled={busy || Boolean(pendingRevoke)}
            onClick={() => setPendingRevoke({ id: item.id, kind: "invite" })}>Revoke</Button>
        </li>)}
      </ul>}
      {mode === "invite" && list.isError && <Button variant="outline" onClick={() => void list.refetch()}>Retry loading invitations</Button>}
      {pendingRevoke && <section className="grid gap-2 rounded-xl border border-destructive/30 bg-danger-soft p-3">
        <h3 className="font-bold">Revoke this {pendingRevoke.kind === "contact" ? "contact link" : "invitation"}?</h3>
        <p className="text-sm text-muted-foreground">Anyone who has the link will need a new one. Existing conversations stay available.</p>
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" disabled={busy} onClick={() => setPendingRevoke(undefined)}>Keep link</Button>
          <Button variant="destructive" disabled={busy} onClick={() => void revoke(pendingRevoke.id)}>Confirm revocation</Button>
        </div>
      </section>}
      {feedback && <p role="status" className="text-sm text-brand">{feedback}</p>}
      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
    </DialogContent>
  </Dialog>
}
