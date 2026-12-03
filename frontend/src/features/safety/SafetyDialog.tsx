import { useQueryClient } from "@tanstack/react-query"
import { useState, type FormEvent } from "react"
import { toast } from "sonner"

import { Turnstile } from "@/components/common/Turnstile"
import { useChallenge } from "@/hooks/useChallenge"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog"
import { Textarea } from "@/components/ui/textarea"
import { RetentionPicker } from "@/features/conversations/RetentionPicker"
import { changeBlock, requestContact, safetyError, sendReport, type ReportCategory, type ReportTarget } from "@/services/safety.service"
import { permanent, validTerms, type Terms } from "@/types/lifecycle.types"

export type SafetyAction = { kind: "request" | "block"; id: string; label: string }
  | { kind: "report"; target: ReportTarget }

const categories: [ReportCategory, string][] = [
  ["spam", "Spam"], ["harassment", "Harassment"], ["impersonation", "Impersonation"],
  ["threat", "Threat"], ["inappropriate", "Inappropriate content"], ["other", "Other"],
]

export function SafetyDialog({ action, onClose }: { action: SafetyAction; onClose: () => void }) {
  const [text, setText] = useState("")
  const [terms, setTerms] = useState<Terms>(permanent)
  const [category, setCategory] = useState<ReportCategory>("spam")
  const [token, setToken] = useState<string>()
  const [revision, setRevision] = useState(0)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState("")
  const challenge = useChallenge(action.kind !== "block")
  const query = useQueryClient()
  const ready = action.kind === "block" || challenge.data?.required === false || Boolean(token)

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (busy || !ready) return
    setBusy(true)
    setError("")
    try {
      if (action.kind === "report") await sendReport(action.target, category, text.trim(), token)
      else if (action.kind === "request") await requestContact(action.id, text.trim(), token, terms)
      else await changeBlock(action.id, true)
      void query.invalidateQueries({ queryKey: ["safety"] })
      if (action.kind === "block") void query.invalidateQueries({ queryKey: ["realtime"] })
      toast.success(action.kind === "report" ? "Report sent privately" : action.kind === "request" ? "Request sent" : "Contact blocked")
      onClose()
    } catch (failure) {
      setError(safetyError(failure))
      setToken(undefined)
      setRevision((value) => value + 1)
    } finally {
      setBusy(false)
    }
  }

  const label = action.kind === "report" ? action.target.label : action.label
  const title = action.kind === "report" ? `Report ${label}` : action.kind === "block" ? `Block ${label}` : `Message request to ${label}`
  return <Dialog open onOpenChange={(open) => { if (!open && !busy) onClose() }}>
    <DialogContent showCloseButton={false} className="max-h-[90dvh] overflow-y-auto">
      <DialogTitle>{title}</DialogTitle>
      <form onSubmit={(event) => void submit(event)} className="grid gap-4">
        {action.kind === "report" && <label className="grid gap-2 text-sm">Reason
          <select value={category} onChange={(event) => setCategory(event.target.value as ReportCategory)}
            className="w-full rounded-md border border-input bg-popover px-3 py-2">
            {categories.map(([id, name]) => <option key={id} value={id}>{name}</option>)}
          </select>
        </label>}
        {action.kind === "block" ? <p className="text-sm text-muted-foreground">
          New messages and requests stop in both directions. Existing history stays available.
        </p> : <label className="grid gap-2 text-sm">
          {action.kind === "request" ? "Introduce yourself" : "Add context (optional)"}
          <Textarea value={text} onChange={(event) => setText(event.target.value)}
            maxLength={action.kind === "request" ? 300 : 500} required={action.kind === "request"} />
        </label>}
        {action.kind === "request" && <RetentionPicker value={terms} onChange={setTerms} />}
        {action.kind !== "block" && (challenge.isError || (challenge.data?.required && !challenge.data.site_key))
          && <p role="alert" className="text-sm text-destructive">Human verification is unavailable.</p>}
        {action.kind !== "block" && challenge.data?.required && challenge.data.site_key &&
          <Turnstile key={revision} siteKey={challenge.data.site_key} action={action.kind === "request" ? "contact" : "report"} onToken={setToken} />}
        {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
        <div className="flex flex-wrap gap-2">
          <Button type="button" variant="outline" onClick={onClose} disabled={busy}>Cancel</Button>
          <Button type="submit" className="chat-primary" disabled={!ready || busy || (action.kind === "request" && (!text.trim() || !validTerms(terms)))}>
            {action.kind === "block" ? "Block contact" : action.kind === "request" ? "Send request" : "Send report"}
          </Button>
        </div>
      </form>
    </DialogContent>
  </Dialog>
}
