import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { useState } from "react"

import { Button } from "@/components/ui/button"
import { changeBlock, listBlocks, loadPrivacy, safetyError, savePrivacy, type Privacy } from "@/services/safety.service"

export function PrivacyPanel() {
  const query = useQueryClient()
  const [open, setOpen] = useState(false)
  const [draft, setDraft] = useState<Privacy>()
  const [feedback, setFeedback] = useState("")
  const privacy = useQuery({ queryKey: ["safety", "privacy"], enabled: open, queryFn: ({ signal }) => loadPrivacy(signal) })
  const blocks = useQuery({ queryKey: ["safety", "blocks"], enabled: open, queryFn: ({ signal }) => listBlocks(signal) })
  const save = useMutation({
    mutationFn: savePrivacy,
    onSuccess: (data) => { query.setQueryData(["safety", "privacy"], data); setDraft(undefined); setFeedback("Privacy preferences saved.") },
  })
  const unblock = useMutation({
    mutationFn: (id: string) => changeBlock(id, false),
    onSuccess: () => { void query.invalidateQueries({ queryKey: ["safety", "blocks"] }); void query.invalidateQueries({ queryKey: ["realtime"] }) },
  })
  const value = draft ?? privacy.data
  const error = save.error ?? unblock.error

  return <section className="grid gap-4 rounded-2xl border border-border bg-card p-4 sm:p-5">
    <h3 className="font-semibold">Privacy and safety</h3>
    <Button variant="outline" className="justify-self-start" aria-expanded={open} onClick={() => setOpen(!open)}>
      {open ? "Hide privacy controls" : "Manage privacy and blocks"}
    </Button>
    {open && <>
      {(privacy.isPending || blocks.isPending) && <p role="status" className="text-sm text-muted-foreground">Loading preferences…</p>}
      {(privacy.isError || blocks.isError) && <Button variant="outline" onClick={() => { void privacy.refetch(); void blocks.refetch() }}>Retry loading</Button>}
      {value && <>
        <label className="grid gap-2 text-sm">Discoverability
          <select value={value.visibility} onChange={(event) =>
            setDraft({ ...value, visibility: event.target.value as Privacy["visibility"] })}
            className="w-full rounded-lg border border-input bg-popover px-3 py-2">
            <option value="public">Public — name, username or PulseID</option>
            <option value="private">Private — exact username or PulseID</option>
            <option value="invisible">Invisible — I initiate contact</option>
          </select>
        </label>
        {([["allow_requests", "Allow new message requests"], ["share_online", "Show when I’m online"],
          ["share_last_seen", "Show when I was last seen"]] as const).map(([key, label]) =>
          <label key={key} className="flex items-center gap-3 text-sm">
            <input type="checkbox" checked={value[key]} onChange={(event) => setDraft({ ...value, [key]: event.target.checked })} />
            {label}
          </label>)}
        <Button className="chat-primary justify-self-start" disabled={!draft || save.isPending} onClick={() => {
          if (draft) { setFeedback(""); save.mutate(draft) }
        }}>Save privacy preferences</Button>
        {feedback && <p role="status" className="text-sm text-muted-foreground">{feedback}</p>}
      </>}
      {error && <p role="alert" className="text-sm text-destructive">{safetyError(error)}</p>}
      <h4 className="border-t border-border pt-4 text-sm font-semibold">Blocked users</h4>
      {blocks.isSuccess && blocks.data.length === 0 && <p className="text-sm text-muted-foreground">No blocked users.</p>}
      <ul className="grid gap-2">
        {blocks.data?.map((contact) => <li key={contact.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-muted p-3">
          <span className="min-w-0 break-words text-sm">@{contact.username}</span>
          <Button variant="outline" disabled={unblock.isPending} onClick={() => unblock.mutate(contact.id)}>Unblock</Button>
        </li>)}
      </ul>
    </>}
  </section>
}
