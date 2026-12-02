import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { Link2, Send } from "lucide-react"
import { useState, type FormEvent } from "react"
import { Link, Navigate, useLocation, useNavigate, useParams } from "react-router-dom"

import { Turnstile } from "@/components/common/Turnstile"
import { Button } from "@/components/ui/button"
import { Textarea } from "@/components/ui/textarea"
import { isLinkCode, linkTarget, type LinkKind } from "@/features/contact-sharing/contact-link"
import { mergeConversation } from "@/features/conversations/conversations.queries"
import { useChallenge } from "@/hooks/useChallenge"
import { acceptPulseLink, previewPulseLink, sendContactLinkRequest } from "@/services/lifecycle.service"
import { safetyError } from "@/services/safety.service"
import { useAuthStore } from "@/stores/auth.store"
import { retentionLabel } from "@/types/lifecycle.types"

const unavailable = {
  invalid: ["This link is unavailable", "Check the link or ask the sender for a new one."],
  expired: ["This invitation has expired", "Ask the sender to create a new invitation."],
  revoked: ["This link was revoked", "Ask the sender for a current link."],
  consumed: ["This invitation was already used", "Each invitation can open one conversation."],
}

export function InvitePage() {
  const location = useLocation()
  const { code } = useParams()
  const kind = location.pathname === "/p" || location.pathname.startsWith("/p/") ? "contact" : "invite"
  if (code && isLinkCode(code)) return <Navigate replace to={linkTarget(kind, code)} />
  const token = code ? "" : location.hash.slice(1)

  return (
    <main className="mx-auto grid min-h-dvh max-w-lg content-center gap-5 px-4 py-10 sm:px-6">
      <section className="grid gap-4 rounded-3xl border border-indigo-400/15 bg-[#141419] p-5 shadow-2xl sm:p-8">
        <span aria-hidden="true" className="grid size-11 place-items-center rounded-2xl bg-indigo-500/15 text-indigo-200"><Link2 size={22} /></span>
        {isLinkCode(token) ? <LinkLanding key={location.key} kind={kind} token={token} entry={location.key} />
          : <Unavailable status="invalid" />}
      </section>
      <Link className="justify-self-center text-sm text-indigo-300 underline" to="/">Back to PulseChat</Link>
    </main>
  )
}

function Unavailable({ status }: { status: keyof typeof unavailable }) {
  const [title, details] = unavailable[status]
  return <><h1 className="text-2xl font-semibold">{title}</h1><p className="text-sm text-zinc-300">{details}</p></>
}

function LinkLanding({ kind, token, entry }: { kind: LinkKind; token: string; entry: string }) {
  const status = useAuthStore((state) => state.status)
  const preview = useQuery({
    queryKey: ["pulse-link-preview", entry, status],
    queryFn: ({ signal }) => previewPulseLink(kind, token, status === "authenticated", signal),
    enabled: status !== "loading",
    retry: false,
    gcTime: 0,
  })

  if (preview.data && preview.data.status !== "active") return <Unavailable status={preview.data.status} />
  const from = linkTarget(kind, token)
  const sender = preview.data?.sender
  const terms = preview.data?.terms
  return (
    <>
      <h1 className="text-2xl font-semibold">{kind === "contact" ? "Connect on PulseChat" : "Your PulseChat invitation"}</h1>
      {preview.isPending && <p role="status" className="text-sm text-zinc-300">Checking the link…</p>}
      {preview.isError && <>
        <p role="alert">{safetyError(preview.error)}</p>
        <Button variant="outline" onClick={() => void preview.refetch()}>Try again</Button>
      </>}
      {preview.data?.status === "active" && !preview.isError && <>
        {sender && <p className="break-words text-sm text-zinc-300">{sender.display_name} (@{sender.username}) shared this link.</p>}
        {terms && <p className="rounded-xl border border-white/10 bg-white/5 p-3 text-sm">{retentionLabel(terms)}</p>}
        {terms?.mode === "ephemeral" && <p className="text-sm text-zinc-400">Screenshots, reported evidence and temporary backups may remain.</p>}
        {status === "loading" && <p role="status">Checking your session…</p>}
        {status === "anonymous" && <div className="grid gap-3">
          <p className="text-sm text-zinc-300">Choose a username to continue as a guest, or use your existing identity.</p>
          <Link className="rounded-lg bg-indigo-400 px-4 py-2.5 text-center text-sm font-semibold text-zinc-950 hover:bg-indigo-300" to="/login" state={{ from }}>Continue with a username</Link>
          <Link className="justify-self-center text-sm text-indigo-300 underline" to="/login" state={{ from, recover: true }}>Recover my identity</Link>
        </div>}
        {status === "authenticated" && <ConfirmLink kind={kind} token={token} onFailure={() => void preview.refetch()} />}
      </>}
    </>
  )
}

function ConfirmLink({ kind, token, onFailure }: { kind: LinkKind; token: string; onFailure: () => void }) {
  const navigate = useNavigate()
  const query = useQueryClient()
  const [introduction, setIntroduction] = useState("")
  const [challengeToken, setChallengeToken] = useState<string>()
  const [revision, setRevision] = useState(0)
  const challenge = useChallenge(kind === "contact")
  const ready = kind === "invite" || challenge.data?.required === false || Boolean(challengeToken)
  const confirm = useMutation({
    mutationFn: async () => {
      const version = useAuthStore.getState().version
      if (kind === "contact") {
        await sendContactLinkRequest(token, introduction.trim(), challengeToken)
        return { version, conversation: null }
      }
      return { version, conversation: await acceptPulseLink(token) }
    },
    onSuccess: ({ version, conversation }) => {
      if (version !== useAuthStore.getState().version) return
      if (conversation) {
        mergeConversation(conversation)
        void navigate("/chat/" + conversation.id, { replace: true })
      } else {
        void query.invalidateQueries({ queryKey: ["safety", "requests"] })
        void navigate("/contacts", { replace: true, state: { requestSent: true } })
      }
    },
    onError: onFailure,
    onSettled: () => {
      setChallengeToken(undefined)
      setRevision((value) => value + 1)
    },
  })

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (ready && !confirm.isPending && (kind === "invite" || introduction.trim())) confirm.mutate()
  }

  return <form className="grid gap-3" onSubmit={submit}>
    {kind === "contact" && <>
      <label className="text-sm font-medium" htmlFor="link-introduction">Introduce yourself</label>
      <Textarea id="link-introduction" value={introduction} onChange={(event) => setIntroduction(event.target.value)} required maxLength={300} rows={3} />
      {challenge.data?.required && challenge.data.site_key && <Turnstile key={revision} action="contact" siteKey={challenge.data.site_key} onToken={setChallengeToken} />}
      {challenge.isPending && <p role="status" className="text-sm">Checking verification requirements…</p>}
      {(challenge.isError || (challenge.data?.required && !challenge.data.site_key)) && <p role="alert">Human verification is unavailable.</p>}
    </>}
    <Button type="submit" disabled={confirm.isPending || !ready || (kind === "contact" && !introduction.trim())}>
      <Send aria-hidden="true" />{confirm.isPending ? "Sending…" : kind === "contact" ? "Send conversation request" : "Accept invitation"}
    </Button>
    {confirm.error && <p role="alert" className="text-sm text-rose-300">{safetyError(confirm.error)}</p>}
  </form>
}
