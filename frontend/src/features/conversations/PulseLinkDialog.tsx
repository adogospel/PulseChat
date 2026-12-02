import { useQuery, useQueryClient } from "@tanstack/react-query"
import { useState, type FormEvent } from "react"

import { Turnstile } from "@/components/common/Turnstile"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { RetentionPicker } from "@/features/conversations/RetentionPicker"
import { useChallenge } from "@/hooks/useChallenge"
import { createPulseLink, listPulseLinks, revokePulseLink } from "@/services/lifecycle.service"
import { safetyError } from "@/services/safety.service"
import { permanent, retentionLabel, validTerms, type Terms } from "@/types/lifecycle.types"

export function PulseLinkDialog({ onClose }: { onClose: () => void }) {
  const [terms, setTerms] = useState<Terms>(permanent)
  const [token, setToken] = useState<string>()
  const [revision, setRevision] = useState(0)
  const [link, setLink] = useState<{ id: string; url: string }>()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState("")
  const [copied, setCopied] = useState(false)
  const challenge = useChallenge()
  const query = useQueryClient()
  const list = useQuery({ queryKey: ["pulse-links"], queryFn: ({ signal }) => listPulseLinks(signal) })
  const ready = challenge.data?.required === false || Boolean(token)

  async function create(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!ready || busy || !validTerms(terms)) return
    setError("")
    setBusy(true)
    try {
      const generated = await createPulseLink(terms, token)
      setLink({ id: generated.id, url: `${location.origin}/invite#${generated.token}` })
      setCopied(false)
      void query.invalidateQueries({ queryKey: ["pulse-links"] })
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
      await revokePulseLink(id)
      if (link?.id === id) setLink(undefined)
      await query.invalidateQueries({ queryKey: ["pulse-links"] })
    } catch (failure) {
      setError(safetyError(failure))
    } finally {
      setBusy(false)
    }
  }

  return <Dialog open onOpenChange={(open) => { if (!open && !busy) onClose() }}>
    <DialogContent className="max-h-[90dvh] overflow-y-auto">
      <DialogTitle>Create a PulseLink</DialogTitle>
      <p className="text-sm text-zinc-300">The first eligible person who accepts this link can start a conversation. Share it privately. It expires in at most 24 hours.</p>
      <form className="grid gap-2" onSubmit={(event) => void create(event)}>
        <RetentionPicker value={terms} onChange={setTerms} />
        {challenge.data?.site_key && challenge.data.required && <Turnstile key={revision}
          action="contact" siteKey={challenge.data.site_key} onToken={setToken} />}
        {(challenge.isError || (challenge.data?.required && !challenge.data.site_key)) && <p role="alert">Human verification is unavailable.</p>}
        <Button type="submit" disabled={!ready || busy || !validTerms(terms)}>Create link</Button>
      </form>
      {link && <div className="grid gap-2">
        <Input aria-label="Invitation URL" readOnly value={link.url} onFocus={(event) => event.currentTarget.select()} />
        <Button size="sm" variant="outline" onClick={() => {
          void navigator.clipboard.writeText(link.url).then(() => setCopied(true)).catch(() => setError("Select the link and copy it manually."))
        }}>{copied ? "Copied" : "Copy link"}</Button>
      </div>}
      {!!list.data?.length && <ul aria-label="Active invitations" className="grid gap-2">
        {list.data.map((item) => <li key={item.id} className="flex flex-wrap items-center justify-between gap-2 border-t border-white/10 pt-2 text-sm">
          <span>{retentionLabel(item.terms)}<br />Link expires {new Date(item.expires_at).toLocaleString()}</span>
          <Button size="sm" variant="outline" disabled={busy} onClick={() => void revoke(item.id)}>Revoke</Button>
        </li>)}
      </ul>}
      {list.isError && <p role="alert" className="text-sm text-rose-300">Could not load your active links.</p>}
      {error && <p role="alert" className="text-sm text-rose-300">{error}</p>}
    </DialogContent>
  </Dialog>
}
