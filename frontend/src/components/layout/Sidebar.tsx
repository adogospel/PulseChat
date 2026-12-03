import { MessageSquareDashed, Plus, Search, SearchX, X } from "lucide-react"
import { useState, type ReactNode } from "react"
import { Link, NavLink } from "react-router-dom"

import { EmptyState } from "@/components/common/EmptyState"
import { UserAvatar } from "@/components/common/UserAvatar"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Skeleton } from "@/components/ui/skeleton"
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip"
import { useNow } from "@/hooks/useNow"
import { cn } from "@/lib/utils"
import { usePresenceStore } from "@/stores/presence.store"
import type { Conversation } from "@/types/conversation.types"
import { relativeTime } from "@/utils/date"

function ConversationRow({ item, userId, now }: { item: Conversation; userId: string; now: number }) {
  const online = usePresenceStore((state) => state.peers[item.peer.id]?.online ?? item.peer.online)
  const last = item.last_message
  return (
    <NavLink to={`/chat/${item.id}`}
      className={({ isActive }) => cn(
        "group relative grid min-h-[4.25rem] min-w-0 grid-cols-[auto_minmax(0,1fr)] items-center gap-3 rounded-xl border px-2.5 py-2.5 transition-colors focus-visible:outline-2 focus-visible:outline-ring",
        isActive ? "border-brand/30 bg-brand-soft" : "border-transparent hover:bg-muted",
      )}>
      <UserAvatar name={item.peer.display_name} identity={item.peer.id} online={online} />
      <span className="grid min-w-0 gap-1">
        <span className="flex min-w-0 items-baseline gap-2">
          <span className="min-w-0 flex-1 truncate font-heading text-sm font-bold">{item.peer.display_name}</span>
          {last && <time dateTime={last.created_at} className="shrink-0 text-xs text-muted-foreground">{relativeTime(last.created_at, now, true)}</time>}
        </span>
        <span className="flex min-w-0 items-center gap-2">
          <span className={cn("min-w-0 flex-1 truncate text-sm", item.unread_count ? "font-medium text-foreground" : "text-muted-foreground")}>
            {item.state === "expired" ? "Conversation expired" : last
              ? `${last.sender_id === userId ? "You: " : ""}${last.content}`
              : item.state === "closed" ? "Closed conversation" : "Start the conversation"}
          </span>
          {item.unread_count > 0 && <>
            <span className="sr-only">{item.unread_count} unread</span>
            <span aria-hidden="true" className="grid h-5 min-w-5 shrink-0 place-items-center rounded-full bg-primary px-1 text-[0.7rem] font-bold text-primary-foreground">{item.unread_count > 99 ? "99+" : item.unread_count}</span>
          </>}
        </span>
      </span>
    </NavLink>
  )
}

interface SidebarProps {
  conversations: Conversation[]
  userId: string
  loading: boolean
  incomplete: boolean
  retry?: () => void
  error: boolean
  archived?: boolean
  onToggleArchive?: () => void
  className?: string
}

export function Sidebar({ conversations, userId, loading, incomplete, retry, error, className, archived, onToggleArchive }: SidebarProps) {
  const [search, setSearch] = useState("")
  const [unreadOnly, setUnreadOnly] = useState(false)
  const now = useNow()
  const query = search.trim().toLocaleLowerCase()
  const filtered = conversations.filter(({ peer, unread_count, last_message }) => (
    (archived || !unreadOnly || unread_count > 0)
    && `${peer.display_name} ${peer.username} ${last_message?.content ?? ""}`.toLocaleLowerCase().includes(query)
  ))
  let content: ReactNode
  if (loading && !filtered.length) {
    content = (
      <div aria-label="Loading conversations" role="status" className="grid gap-5 px-3 py-4">
        {[1, 2, 3].map((row) => <div key={row} className="flex items-center gap-3"><Skeleton className="size-11 rounded-xl" /><div className="grid flex-1 gap-2"><Skeleton className="h-3 w-2/3" /><Skeleton className="h-2.5 w-4/5" /></div></div>)}
      </div>
    )
  } else if (error && !conversations.length) {
    content = <EmptyState icon={MessageSquareDashed} title="Couldn't load messages" action={<Button variant="outline" onClick={retry}>Try again</Button>} />
  } else if (!filtered.length) {
    content = query
      ? <EmptyState icon={SearchX} title={incomplete ? "Searching conversations…" : "No matching conversations"} description={incomplete ? undefined : "Try a name, username, or message."} />
      : archived ? <EmptyState icon={MessageSquareDashed} title="No archived conversations" />
        : unreadOnly ? <EmptyState icon={MessageSquareDashed} title="You’re all caught up" action={<Button variant="outline" onClick={() => setUnreadOnly(false)}>Show all messages</Button>} />
        : <EmptyState icon={MessageSquareDashed} title="No conversations yet" description="Find someone to start a private conversation." action={<Link to="/contacts" className="chat-secondary">Find a person</Link>} />
  } else {
    content = filtered.map((item) => <ConversationRow key={item.id} item={item} userId={userId} now={now} />)
  }

  return (
    <aside aria-label="Conversations" className={cn("min-h-0 min-w-0 flex flex-col bg-card lg:border-r lg:border-border", className)}>
      <div className="shrink-0 px-4 pt-4 pb-3 sm:px-5 sm:pt-6">
        <div className="mb-4 flex items-center justify-between gap-2">
          <h1 className="text-[1.45rem] leading-none font-semibold tracking-[-0.045em]">{archived ? "Archived" : "Messages"}</h1>
          <Tooltip>
            <TooltipTrigger render={<Link to="/contacts" aria-label="New conversation" className="grid size-11 place-items-center rounded-xl border border-brand/30 bg-brand-soft text-brand transition-colors hover:bg-brand-soft focus-visible:outline-2 focus-visible:outline-ring" />}>
              <Plus aria-hidden="true" className="size-[19px]" />
            </TooltipTrigger>
            <TooltipContent>New conversation</TooltipContent>
          </Tooltip>
        </div>
        <div className="mt-3 flex flex-wrap gap-1" role="group" aria-label="Filter conversations">
          <Button size="sm" className="min-h-10" variant={!archived && !unreadOnly ? "secondary" : "ghost"} aria-pressed={!archived && !unreadOnly}
            onClick={() => { setUnreadOnly(false); if (archived) onToggleArchive?.() }}>All</Button>
          <Button size="sm" className="min-h-10" variant={!archived && unreadOnly ? "secondary" : "ghost"} aria-pressed={!archived && unreadOnly}
            onClick={() => { setUnreadOnly(true); if (archived) onToggleArchive?.() }}>Unread</Button>
          {onToggleArchive && <Button size="sm" className="min-h-10" variant={archived ? "secondary" : "ghost"} aria-pressed={Boolean(archived)}
            onClick={() => { if (!archived) onToggleArchive() }}>Archived</Button>}
        </div>
        <div className="relative mt-2">
          <Search aria-hidden="true" className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input type="search" aria-label="Search conversations" placeholder="Search conversations" value={search}
            onChange={(event) => setSearch(event.target.value)} className="h-11 rounded-xl bg-card pr-11 pl-9" />
          {search && <button type="button" aria-label="Clear search" onClick={() => setSearch("")}
            className="absolute top-0 right-0 grid size-11 place-items-center rounded-xl text-muted-foreground hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring"><X aria-hidden="true" className="size-4" /></button>}
        </div>
      </div>
      <div className="chat-scroll min-h-0 flex-1 space-y-0.5 overflow-y-auto px-2.5 pb-3 sm:px-3">
        {content}
        {retry && conversations.length > 0 && <Button variant="ghost" onClick={retry} className="mx-auto mt-2 flex">Retry loading conversations</Button>}
      </div>
    </aside>
  )
}
