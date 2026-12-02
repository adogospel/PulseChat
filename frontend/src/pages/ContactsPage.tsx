import { useMutation, useQuery } from "@tanstack/react-query"
import axios from "axios"
import { ArrowUpRight, Link2, ScanLine, Search, SearchX, UsersRound } from "lucide-react"
import { useState } from "react"
import { useLocation, useNavigate } from "react-router-dom"
import { toast } from "sonner"

import { EmptyState } from "@/components/common/EmptyState"
import { UserAvatar } from "@/components/common/UserAvatar"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Skeleton } from "@/components/ui/skeleton"
import { ScanLinkDialog } from "@/features/contact-sharing/ScanLinkDialog"
import { mergeConversation } from "@/features/conversations/conversations.queries"
import { PulseLinkDialog } from "@/features/conversations/PulseLinkDialog"
import { RequestsPanel } from "@/features/safety/RequestsPanel"
import { SafetyDialog, type SafetyAction } from "@/features/safety/SafetyDialog"
import { useDebounce } from "@/hooks/useDebounce"
import { openConversation } from "@/services/conversation.service"
import { searchUsers } from "@/services/user.service"
import { useAuthStore } from "@/stores/auth.store"
import type { Contact } from "@/services/safety.service"

export function ContactsPage() {
  const [showLink, setShowLink] = useState(false)
  const [showScanner, setShowScanner] = useState(false)
  const [search, setSearch] = useState("")
  const [safety, setSafety] = useState<SafetyAction>()
  const query = useDebounce(search.trim(), 300)
  const navigate = useNavigate()
  const location = useLocation()
  const requestSent = location.state?.requestSent === true
  const directory = useQuery({
    queryKey: ["realtime", "directory", query],
    enabled: query.length >= 2,
    queryFn: ({ signal }) => searchUsers(query, signal),
    gcTime: 0,
  })
  const open = useMutation({
    mutationFn: async (person: Contact) => {
      const version = useAuthStore.getState().version
      return { conversation: await openConversation(person.id), version }
    },
    onSuccess: ({ conversation, version }) => {
      if (version !== useAuthStore.getState().version) return
      mergeConversation(conversation)
      void navigate(`/chat/${conversation.id}`)
    },
    onError: (error, person) => {
      if (axios.isAxiosError(error) && error.response?.status === 403) {
        setSafety({ kind: "request", id: person.id, label: person.display_name })
        return
      }
      if (useAuthStore.getState().status === "authenticated") toast.error("Couldn't open the conversation.")
    },
  })
  const canSearch = search.trim().length >= 2
  const waiting = canSearch && (query !== search.trim() || directory.isPending)

  return (
    <section aria-labelledby="contacts-title" className="chat-scroll min-h-0 flex-1 overflow-y-auto">
      <div className="mx-auto w-full max-w-3xl px-4 pt-6 pb-8 sm:px-8 sm:pt-10">
        <div className="mb-6 flex items-center gap-3.5">
          <span aria-hidden="true" className="grid size-12 shrink-0 place-items-center rounded-2xl border border-indigo-400/20 bg-indigo-500/15 text-indigo-200">
            <UsersRound className="size-5" />
          </span>
          <div className="min-w-0">
            <h2 id="contacts-title" className="text-[1.8rem] leading-tight font-semibold tracking-[-0.045em]">Contacts</h2>
            <p className="text-sm text-zinc-400">Find someone to start a conversation.</p>
          </div>
        </div>
        <div className="mb-3 flex flex-wrap gap-2">
          <Button variant="outline" onClick={() => setShowLink(true)}><Link2 aria-hidden="true" />Share contact</Button>
          <Button variant="outline" onClick={() => setShowScanner(true)}><ScanLine aria-hidden="true" />Open link or QR</Button>
        </div>
        {requestSent && <p role="status" className="mb-3 text-sm text-indigo-200">Conversation request sent.</p>}
        <RequestsPanel key={location.key} showSent={requestSent} />
        {showLink && <PulseLinkDialog onClose={() => setShowLink(false)} />}
        {showScanner && <ScanLinkDialog onClose={() => setShowScanner(false)} />}
        <label htmlFor="contact-search" className="sr-only">Search people</label>
        <div className="relative">
          <Search aria-hidden="true" className="pointer-events-none absolute top-1/2 left-3.5 size-[18px] -translate-y-1/2 text-zinc-400" />
          <Input id="contact-search" type="search" autoComplete="off" placeholder="Search by name, username or PulseID"
            maxLength={80} value={search} onChange={(event) => setSearch(event.target.value)}
            className="h-12 rounded-xl border-white/10 bg-[#151518] pl-11 placeholder:text-zinc-400" />
        </div>
        <div className="mt-6">
          {!canSearch && <EmptyState icon={Search} title="Search the directory" description="Enter at least two characters." />}
          {waiting && <div role="status" aria-label="Searching people" className="grid gap-4">
            {[1, 2, 3].map((row) => <Skeleton key={row} className="h-14 w-full rounded-xl" />)}
          </div>}
          {canSearch && !waiting && directory.isError && <EmptyState icon={SearchX} title="Couldn't search contacts"
            action={<Button variant="outline" onClick={() => void directory.refetch()}>Try again</Button>} />}
          {canSearch && !waiting && directory.data?.length === 0 && <EmptyState icon={SearchX} title="No people found"
            description="Check the name, username or exact PulseID." />}
          {canSearch && !waiting && (directory.data?.length ?? 0) > 0 && (
            <ul aria-label="Search results" className="divide-y divide-white/[0.075] rounded-xl border border-white/[0.085] bg-[#111114]">
              {directory.data?.map((person) => (
                <li key={person.id}>
                  <button type="button" aria-label={`Message ${person.display_name}`}
                    disabled={open.isPending} onClick={() => open.mutate(person)}
                    className="flex min-h-16 w-full min-w-0 items-center gap-3 rounded-xl px-3 py-2 text-left transition-colors hover:bg-white/[0.05] focus-visible:outline-2 focus-visible:outline-indigo-400 disabled:opacity-70">
                    <UserAvatar name={person.display_name} identity={person.id} />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm font-semibold">{person.display_name}</span>
                      <span className="block truncate text-xs text-zinc-400">@{person.username}</span>
                    </span>
                    <ArrowUpRight aria-hidden="true" className="size-4 shrink-0 text-indigo-300" />
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
        {safety && <SafetyDialog action={safety} onClose={() => setSafety(undefined)} />}
      </div>
    </section>
  )
}
