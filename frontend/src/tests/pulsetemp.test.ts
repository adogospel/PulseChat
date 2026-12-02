import { afterEach, describe, expect, it, vi } from "vitest"

import { queryClient } from "@/app/query-client"
import { mergeConversation, scrubConversation, sweepConversationCache } from "@/features/conversations/conversations.queries"
import { addMessages } from "@/features/messages/messages.queries"
import { useChatStore } from "@/stores/chat.store"
import type { Conversation } from "@/types/conversation.types"
import type { Message } from "@/types/message.types"

const id = "23ed4123-af7a-4f93-a9d5-8000a10ef5ee"
const peer = "23ed4123-af7a-4f93-a9d5-8000a10ef5ef"
const stamp = "2026-12-02T14:00:00Z"
const old: Message = {
  id: "4", conversation_id: id, sender_id: peer, client_message_id: crypto.randomUUID(),
  content: "Old text", created_at: stamp, reply: null,
}
const chat: Conversation = {
  id, created_at: stamp, state: "active", retention_mode: "permanent",
  peer: { id: peer, username: "guest", display_name: "Guest", avatar_url: null, online: false, last_seen_at: null },
  last_message: old, unread_count: 1, last_read_message_id: null, peer_last_read_message_id: null,
}
const cached = () => queryClient.getQueryData<{ items: Message[] }>(["realtime", "timeline", id])?.items

afterEach(() => {
  queryClient.clear()
  useChatStore.getState().reset()
  vi.useRealTimers()
})

describe("PulseTemp cache boundaries", () => {
  it("removes expired messages and drafts and ignores a delayed WebSocket payload", () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date("2026-12-02T13:59:59Z"))
    mergeConversation({ ...chat, retention_mode: "ephemeral", expires_at: stamp })
    expect(addMessages(id, [old])).toBe(true)
    useChatStore.getState().setComposer(id, "Draft")
    vi.advanceTimersByTime(1000)
    sweepConversationCache()
    expect(cached()).toEqual([])
    expect(useChatStore.getState().composers[id]).toBeUndefined()
    expect(addMessages(id, [old])).toBe(false)
    expect(queryClient.getQueryData<Conversation>(["realtime", "conversation", id])?.last_message).toBeNull()
    scrubConversation(id, true)
    mergeConversation(chat)
    expect(addMessages(id, [old])).toBe(false)
    expect(queryClient.getQueryData<Conversation>(["realtime", "conversation", id])?.state).toBe("expired")
  })

  it("filters a cleared history watermark from delayed messages and later quotes", () => {
    mergeConversation(chat)
    expect(addMessages(id, [old])).toBe(true)
    scrubConversation(id, false, old.id)
    expect(addMessages(id, [old])).toBe(false)
    const next = { ...old, id: "5", content: "New text", reply: { id: old.id, sender_id: peer, content: old.content } }
    expect(addMessages(id, [next])).toBe(true)
    expect(cached()).toEqual([{ ...next, reply: null }])
  })
})
