import { describe, expect, it } from "vitest"

import { sortConversations } from "@/features/conversations/conversations.queries"
import { messageTextParts, nextReadCursor, shouldSendOnEnter } from "@/features/messages/presentation"
import { notificationsEnabled, useUiStore } from "@/stores/ui.store"
import { hasUnsentContent, useChatStore } from "@/stores/chat.store"
import type { Conversation } from "@/types/conversation.types"

function conversation(id: string, activity: string, messageId: string): Conversation {
  return {
    id, created_at: "2026-11-01T08:00:00Z",
    peer: { id: "peer", username: "peer", display_name: "Peer", avatar_url: null, online: false, last_seen_at: null },
    last_message: {
      id: messageId, conversation_id: id, sender_id: "peer", client_message_id: "draft",
      content: "hi", created_at: activity,
    },
    unread_count: 1, last_read_message_id: null, peer_last_read_message_id: null,
  }
}

describe("messaging UI", () => {
  it("blocks release reload while a conversation draft or unconfirmed send exists", () => {
    const chat = useChatStore.getState()
    chat.reset()
    expect(hasUnsentContent(useChatStore.getState())).toBe(false)
    chat.setComposer("conversation-a", "Unsent")
    expect(hasUnsentContent(useChatStore.getState())).toBe(true)
    chat.setComposer("conversation-a", "")
    chat.put({
      conversation_id: "conversation-a", client_message_id: "pending-a", content: "Unconfirmed",
      status: "failed", created_at: "2026-12-01T00:00:00Z",
    })
    expect(hasUnsentContent(useChatStore.getState())).toBe(true)
    chat.reset()
  })

  it("deduplicates pages and immediately ranks a recent conversation from outside the loaded page", () => {
    const a = conversation("a", "2026-12-01T13:00:00Z", "9007199254740992")
    const b = conversation("b", "2026-12-01T14:00:00Z", "9007199254740993")
    const updated = conversation("a", "2026-12-01T15:00:00Z", "9007199254740994")
    expect(sortConversations([{ items: [a], next_cursor: "a" }], [b, updated]))
      .toEqual([updated, b])
  })

  it("will advance a read cursor only through the continuous viewed prefix", () => {
    const unread = ["999", "1001", "9007199254740993"]
    expect(nextReadCursor(unread, new Set([unread[2]]), false)).toBeNull()
    expect(nextReadCursor(unread, new Set([unread[0], unread[2]]), false)).toBe(unread[0])
    expect(nextReadCursor(unread, new Set(unread), true)).toBeNull()
    expect(nextReadCursor(unread, new Set(unread), false)).toBe(unread[2])
  })

  it("keeps mobile Enter, Shift+Enter and IME confirmation as native text input", () => {
    expect(shouldSendOnEnter("Enter", false, false, true)).toBe(true)
    expect(shouldSendOnEnter("Enter", true, false, true)).toBe(false)
    expect(shouldSendOnEnter("Enter", false, true, true)).toBe(false)
    expect(shouldSendOnEnter("Enter", false, false, false)).toBe(false)
  })

  it("linkifies HTTP links and preserves line breaks and trailing punctuation", () => {
    const text = "Line one\n(https://example.com/path). javascript:alert(1)"
    const tokens = messageTextParts(text)
    expect(tokens.map((part) => part.text).join("")).toBe(text)
    expect(tokens.map((part) => part.href).filter(Boolean)).toEqual(["https://example.com/path"])
  })

  it("stores notifications per account and keeps the default for other accounts", () => {
    const key = "pulsechat:in-app-notifications:viewer-a"
    useUiStore.getState().setNotifications("viewer-a", false)
    expect(localStorage.getItem(key)).toBe("false")
    expect(notificationsEnabled("viewer-a")).toBe(false)
    expect(notificationsEnabled("viewer-b")).toBe(true)
    localStorage.removeItem(key)
    useUiStore.setState({ notifications: {} })
  })
})
