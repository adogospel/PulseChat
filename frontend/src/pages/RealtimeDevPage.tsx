import { useMutation, useQuery } from "@tanstack/react-query"
import { useState, type FormEvent } from "react"
import { Link } from "react-router-dom"

import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Textarea } from "@/components/ui/textarea"
import { mergeConversation, useConversation, useConversations } from "@/features/conversations/conversations.queries"
import { persistedStatus, useTimeline } from "@/features/messages/messages.queries"
import { useTyping } from "@/hooks/useTyping"
import { openConversation } from "@/services/conversation.service"
import { searchUsers } from "@/services/user.service"
import { retryMessage, sendMessage, sendRead } from "@/services/websocket.service"
import { useAuthStore } from "@/stores/auth.store"
import { useChatStore } from "@/stores/chat.store"
import { usePresenceStore } from "@/stores/presence.store"
import type { Conversation } from "@/types/conversation.types"

function ConversationPanel({ conversation }: { conversation: Conversation }) {
  const [content, setContent] = useState("")
  const [olderError, setOlderError] = useState(false)
  const userId = useAuthStore((state) => state.user?.id)
  const status = useChatStore((state) => state.connection)
  const optimistic = useChatStore((state) => state.optimistic)
  const presence = usePresenceStore((state) => state.peers[conversation.peer.id])
  const peerTyping = usePresenceStore((state) => state.typing[conversation.id])
  const timeline = useTimeline(conversation.id)
  const typing = useTyping(conversation.id)
  const latest = timeline.items.at(-1)
  const drafts = Object.values(optimistic).filter((draft) => draft.conversation_id === conversation.id)
  const online = presence?.online ?? conversation.peer.online

  function submit(event: FormEvent) {
    event.preventDefault()
    if (!content.trim() || [...content].length > 4_000 || content.includes("\0")) return
    sendMessage(conversation.id, content)
    setContent("")
    typing.stop()
  }

  return (
    <section aria-labelledby="realtime-peer" className="grid min-w-0 gap-4 rounded-xl border p-4">
      <div>
        <h2 id="realtime-peer" className="text-lg font-semibold">{conversation.peer.display_name}</h2>
        <p className="text-sm text-muted-foreground">
          @{conversation.peer.username} · {online ? "Online" : "Offline"} · {conversation.unread_count} unread
        </p>
      </div>
      <div className="flex flex-wrap gap-2">
        {timeline.hasOlder && <Button variant="outline" onClick={() => {
          setOlderError(false)
          void timeline.loadOlder().catch(() => setOlderError(true))
        }}>Load older</Button>}
        {latest && <Button variant="outline" disabled={status !== "online"}
          onClick={() => sendRead(conversation.id, latest.id)}>Mark read through latest</Button>}
      </div>
      {olderError && <p role="alert">Could not load older messages.</p>}
      {timeline.isLoading && <p role="status">Loading messages…</p>}
      {timeline.isError && <Button onClick={() => void timeline.retry()}>Retry loading messages</Button>}
      <ol aria-label="Messages" className="grid max-h-96 gap-2 overflow-y-auto">
        {timeline.items.map((message) => (
          <li key={message.id} className="rounded-lg bg-card p-3 [overflow-wrap:anywhere]">
            <div className="text-xs text-muted-foreground">
              {message.sender_id === userId
                ? `You · ${persistedStatus(message, conversation.peer_last_read_message_id)}`
                : conversation.peer.display_name} · #{message.id}
            </div>
            <div className="whitespace-pre-wrap">{message.content}</div>
          </li>
        ))}
        {drafts.map((draft) => (
          <li key={draft.client_message_id} className="rounded-lg bg-card p-3 [overflow-wrap:anywhere]">
            <div className="text-xs text-muted-foreground">You · {draft.status}</div>
            <div className="whitespace-pre-wrap">{draft.content}</div>
            {draft.status === "failed" && (
              <div className="mt-2 flex flex-wrap items-center gap-2 text-sm">
                {draft.error}
                <Button variant="outline" disabled={status !== "online"}
                  onClick={() => retryMessage(draft.client_message_id)}>Retry</Button>
              </div>
            )}
          </li>
        ))}
      </ol>
      <p role="status" className="min-h-5 text-sm text-muted-foreground">
        {peerTyping ? `${conversation.peer.display_name} is typing…` : ""}
      </p>
      <form onSubmit={submit} className="grid gap-2">
        <label htmlFor="realtime-message">Message</label>
        <Textarea id="realtime-message" rows={3} maxLength={8000} value={content}
          onBlur={typing.stop} onChange={(event) => {
            setContent(event.target.value)
            if (event.target.value.trim()) typing.activity()
            else typing.stop()
          }} />
        <div className="flex items-center justify-between">
          <span className="text-sm text-muted-foreground">{[...content].length}/4000</span>
          <Button type="submit" disabled={!content.trim() || [...content].length > 4000}>Send</Button>
        </div>
      </form>
    </section>
  )
}

export function RealtimeDevPage() {
  const [search, setSearch] = useState("")
  const [query, setQuery] = useState("")
  const [selected, setSelected] = useState<string | null>(null)
  const status = useChatStore((state) => state.connection)
  const conversations = useConversations()
  const conversation = useConversation(selected)
  const results = useQuery({
    queryKey: ["realtime", "directory", query],
    enabled: query.length >= 2,
    queryFn: ({ signal }) => searchUsers(query, signal),
  })
  const open = useMutation({
    mutationFn: async (id: string) => {
      const version = useAuthStore.getState().version
      const item = await openConversation(id)
      return { item, version }
    },
    onSuccess: ({ item, version }) => {
      if (version !== useAuthStore.getState().version) return
      mergeConversation(item)
      setSelected(item.id)
    },
  })

  return (
    <main className="mx-auto grid max-w-5xl gap-5 p-4">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-semibold">Realtime development</h1>
        <p role="status">Connection {status}</p>
        <Link to="/chat" className="auth-link">Account</Link>
      </header>
      <div className="grid items-start gap-4 md:grid-cols-[15rem_minmax(0,1fr)]">
        <aside className="grid gap-3 rounded-xl border p-4">
          <form className="grid gap-2" onSubmit={(event) => {
            event.preventDefault()
            setQuery(search.trim())
          }}>
            <label htmlFor="realtime-search">Find a user</label>
            <Input id="realtime-search" value={search} maxLength={80} autoComplete="off"
              onChange={(event) => setSearch(event.target.value)} />
            <Button type="submit" disabled={search.trim().length < 2}>Search</Button>
          </form>
          {results.isError && <p role="alert">Could not search users.</p>}
          {results.data?.map((user) => (
            <Button key={user.id} variant="outline" disabled={open.isPending}
              onClick={() => open.mutate(user.id)} className="min-w-0 justify-start">
              <span className="truncate">Open @{user.username}</span>
            </Button>
          ))}
          {open.isError && <p role="alert">
            Could not open the conversation. Send or accept a request in <Link to="/contacts" className="auth-link">Contacts</Link>.
          </p>}
          <h2 className="font-semibold">Conversations</h2>
          {conversations.isError && <Button onClick={() => void conversations.refetch()}>Retry list</Button>}
          {conversations.data?.pages.flatMap((page) => page.items).map((item) => (
            <Button key={item.id} variant={selected === item.id ? "secondary" : "ghost"}
              aria-pressed={selected === item.id} onClick={() => setSelected(item.id)}
              className="min-w-0 justify-start">
              <span className="truncate">{item.peer.display_name} ({item.unread_count})</span>
            </Button>
          ))}
          {conversations.hasNextPage && <Button variant="outline"
            disabled={conversations.isFetchingNextPage}
            onClick={() => void conversations.fetchNextPage()}>Load more conversations</Button>}
        </aside>
        {conversation.data
          ? <ConversationPanel key={conversation.data.id} conversation={conversation.data} />
          : <p>{conversation.isError ? "Could not open this conversation." : "Select a conversation."}</p>}
      </div>
    </main>
  )
}
