import { type InternalAxiosRequestConfig } from "axios"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { queryClient } from "@/app/query-client"
import { mergeMessages, persistedStatus, type Timeline } from "@/features/messages/messages.queries"
import { api } from "@/services/api"
import { retryMessage, sendMessage, startRealtime, stopRealtime } from "@/services/websocket.service"
import { useAuthStore } from "@/stores/auth.store"
import { useChatStore } from "@/stores/chat.store"
import { usePresenceStore } from "@/stores/presence.store"
import type { Message } from "@/types/message.types"
import type { ClientEvent, ServerEvent } from "@/types/websocket.types"

const ME = "18897767-6e1c-4d6b-83cd-8f6dd91ec002"
const PEER = "61222406-3ee4-4666-a19b-7c9bd51078c0"
const CONVERSATION = "9c108da7-2463-4ca4-962a-af0f89b4b114"
const CACHE = ["realtime", "timeline", CONVERSATION]
const NOW = "2026-12-01T15:00:00Z"

function message(id: string, sender = PEER): Message {
  return {
    id, sender_id: sender, conversation_id: CONVERSATION, content: `message ${id}`,
    client_message_id: crypto.randomUUID(), created_at: NOW,
  }
}

class FakeSocket {
  static OPEN = 1
  static instances: FakeSocket[] = []
  readyState = FakeSocket.OPEN
  bufferedAmount = 0
  onclose?: () => void
  onmessage?: (event: { data: string }) => void
  sent: ClientEvent[] = []
  readonly url: string
  readonly protocols: string[]

  constructor(url: string, protocols: string[]) {
    this.url = url
    this.protocols = protocols
    FakeSocket.instances.push(this)
  }
  send(frame: string) {
    this.sent.push(JSON.parse(frame) as ClientEvent)
  }
  close() {
    this.readyState = 3
    this.onclose?.()
  }
  emit(frame: ServerEvent) {
    this.onmessage?.({ data: JSON.stringify(frame) })
  }
  ready() {
    this.emit({
      type: "connection.ready", request_id: null,
      payload: { heartbeat_interval_ms: 15_000, authenticated_until: NOW },
    })
  }
}

const originalAdapter = api.defaults.adapter
let lostHistory: Message[]
let ticketCount: number
let cursors: string[]

beforeEach(() => {
  vi.useFakeTimers()
  vi.stubGlobal("WebSocket", FakeSocket)
  FakeSocket.instances = []
  lostHistory = []
  ticketCount = 0
  cursors = []
  queryClient.clear()
  useAuthStore.getState().setSession({
    access_token: "test-access", token_type: "bearer",
    user: {
      id: ME, username: "alice", display_name: "Alice", email: "alice@example.com", pulse_id: "pc_0123456789abcdef01234567",
      created_at: NOW, updated_at: NOW, bio: null, avatar_url: null,
      is_active: true, last_seen_at: null,
    },
  }, true)
  api.defaults.adapter = vi.fn(async (config: InternalAxiosRequestConfig) => {
    const data = config.url === "/auth/ws-ticket"
      ? { ticket: `test-ticket-${++ticketCount}` }
      : { items: lostHistory, next_cursor: null }
    if (config.params?.after) cursors.push(config.params.after as string)
    return { config, status: 200, statusText: "", headers: {}, data }
  })
})
afterEach(() => {
  stopRealtime()
  api.defaults.adapter = originalAdapter
  queryClient.clear()
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

async function start() {
  startRealtime(ME, useAuthStore.getState().version)
  await vi.advanceTimersByTimeAsync(0)
  expect(FakeSocket.instances).toHaveLength(1)
  const first = FakeSocket.instances[0]
  first.ready()
  return first
}

describe("realtime client", () => {
  it("compares BIGINT strings and deduplicates persisted messages", () => {
    const old = message("9007199254740992")
    const latest = message("9007199254740993")
    expect(mergeMessages([latest], [old, latest])).toEqual([old, latest])
    expect(persistedStatus(old, latest.id)).toBe("read")
    expect(persistedStatus(latest, old.id)).toBe("sent")
  })

  it("retries the same client ID after an ack timeout and merges ack plus broadcast", async () => {
    const socket = await start()
    expect(socket.url).toMatch(/^ws:\/\//)
    expect(socket.url).not.toContain("ticket")
    expect(socket.protocols).toEqual(["pulsechat.v1", "ticket.test-ticket-1"])
    sendMessage(CONVERSATION, "Hello")
    const first = socket.sent.at(-1)
    if (first?.type !== "message.send") throw new Error("Expected send")
    const id = first.payload.client_message_id
    expect(useChatStore.getState().optimistic[id].status).toBe("pending")

    await vi.advanceTimersByTimeAsync(12_000)
    expect(useChatStore.getState().optimistic[id].status).toBe("failed")
    retryMessage(id)
    const second = socket.sent.at(-1)
    if (second?.type !== "message.send") throw new Error("Expected retry")
    expect(second.payload).toEqual(first.payload)
    expect(second.request_id).not.toEqual(first.request_id)
    const stored = { ...message("42", ME), ...second.payload }
    socket.emit({ type: "message.ack", request_id: second.request_id, payload: { message: stored } })
    socket.emit({ type: "message.new", request_id: null, payload: { message: stored } })
    expect(queryClient.getQueryData<Timeline>(CACHE)?.items).toEqual([stored])
    expect(useChatStore.getState().optimistic[id]).toBeUndefined()
  })

  it("uses a fresh ticket and catches up from the pre-loss cursor even with live events", async () => {
    const old = message("10")
    const missed = message("11")
    queryClient.setQueryData<Timeline>(CACHE, { items: [old], initialized: true, older: null })
    const first = await start()
    await vi.advanceTimersByTimeAsync(0)
    expect(cursors).toEqual(["10"])
    first.close()
    lostHistory = [missed]
    await vi.advanceTimersByTimeAsync(1000)
    const second = FakeSocket.instances[1]
    expect(second.protocols[1]).toBe("ticket.test-ticket-2")
    second.ready()
    const newer = message("12")
    second.emit({ type: "message.new", request_id: null, payload: { message: newer } })
    first.emit({ type: "message.new", request_id: null, payload: { message: message("99") } })
    await vi.advanceTimersByTimeAsync(0)
    expect(cursors).toEqual(["10", "10"])
    expect(queryClient.getQueryData<Timeline>(CACHE)?.items).toEqual([old, missed, newer])

    second.emit({ type: "typing.updated", request_id: null,
      payload: { conversation_id: CONVERSATION, user_id: PEER, is_typing: true } })
    expect(usePresenceStore.getState().typing[CONVERSATION]).toBe(true)
    await vi.advanceTimersByTimeAsync(15_000)
    expect(second.sent.some((frame) => frame.type === "ping")).toBe(true)
    stopRealtime()
    expect(usePresenceStore.getState().typing).toEqual({})
    expect(useChatStore.getState().connection).toBe("offline")
    await vi.advanceTimersByTimeAsync(60_000)
    expect(FakeSocket.instances).toHaveLength(2)
  })
})
