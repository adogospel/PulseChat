import { useMutation, useQuery } from "@tanstack/react-query"
import { Link, useLocation, useNavigate } from "react-router-dom"

import { Button } from "@/components/ui/button"
import { mergeConversation } from "@/features/conversations/conversations.queries"
import { acceptPulseLink, previewPulseLink } from "@/services/lifecycle.service"
import { safetyError } from "@/services/safety.service"
import { useAuthStore } from "@/stores/auth.store"
import { retentionLabel } from "@/types/lifecycle.types"

export function InvitePage() {
  const location = useLocation()
  const token = location.hash.slice(1)
  const valid = /^[A-Za-z0-9_-]{43}$/.test(token)
  const status = useAuthStore((state) => state.status)
  const authenticated = status === "authenticated"
  const navigate = useNavigate()
  const preview = useQuery({
    queryKey: ["pulse-link-preview", location.key], enabled: valid && authenticated,
    queryFn: ({ signal }) => previewPulseLink(token, signal), retry: false, gcTime: 0,
  })
  const accept = useMutation({
    mutationFn: () => acceptPulseLink(token),
    onSuccess: (conversation) => {
      mergeConversation(conversation)
      void navigate(`/chat/${conversation.id}`, { replace: true })
    },
  })
  return <main className="mx-auto grid max-w-md gap-4 px-5 py-12">
    <h1 className="text-2xl font-semibold">PulseLink invitation</h1>
    {!valid ? <p role="alert">This invitation is unavailable.</p> : !authenticated ? <>
      <p className="text-sm text-zinc-300">Sign in to check who invited you and review the proposed retention terms.</p>
      <Link className="text-indigo-300 underline" to="/login" state={{ from: { pathname: "/invite", hash: `#${token}` } }}>Sign in to PulseChat</Link>
    </> : <>
      {preview.isPending && <p role="status">Checking invitation…</p>}
      {preview.error && <p role="alert">{safetyError(preview.error)}</p>}
      {preview.data && <>
        <p>{preview.data.sender.display_name} (@{preview.data.sender.username}) invited you to chat.</p>
        <p className="rounded-lg border border-white/10 bg-white/5 p-3">{retentionLabel(preview.data.terms)}</p>
        {preview.data.terms.mode === "ephemeral" && <p className="text-sm text-zinc-400">Screenshots, reported evidence and temporary backups may remain.</p>}
        <Button disabled={accept.isPending} onClick={() => accept.mutate()}>Accept invitation and terms</Button>
      </>}
      {accept.error && <p role="alert">{safetyError(accept.error)}</p>}
    </>}
    <Link className="text-sm text-indigo-300 underline" to="/">Back to PulseChat</Link>
  </main>
}
