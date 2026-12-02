import { queryClient } from "@/app/query-client"
import { cachedConversation, refreshConversationQueries, refreshLifecycle, mergeConversation, scrubConversation, sweepConversationCache } from "@/features/conversations/conversations.queries"
import { addMessages, syncHistory, timelineWatermarks } from "@/features/messages/messages.queries"
import { publishIncomingMessage } from "@/features/messages/notifications"
import { api } from "@/services/api"
import { useAuthStore } from "@/stores/auth.store"
import { useChatStore } from "@/stores/chat.store"
import { usePresenceStore } from "@/stores/presence.store"
import type { DraftMessage, Message, OptimisticMessage } from "@/types/message.types"
import { WS_PROTOCOL, serverEventSchema, type ClientEvent } from "@/types/websocket.types"
import { remainingTime } from "@/types/conversation.types"

const MAX_BACKOFF_MS = 30_000
const ACK_TIMEOUT_MS = 12_000

interface PendingSend {
  requestId: string
  timeout: ReturnType<typeof setTimeout>
}

interface RealtimeRun {
  version: number
  userId: string
  reconnectAttempt: number
  reconnect?: ReturnType<typeof setTimeout>
  heartbeat?: ReturnType<typeof setInterval>
  expirySweep?: ReturnType<typeof setInterval>
  handshake?: ReturnType<typeof setTimeout>
  controller?: AbortController
  socket?: WebSocket
  ready: boolean
  lastReceived: number
  recovery: Map<string, string>
  pending: Map<string, PendingSend>
}

let active: RealtimeRun | undefined

function isCurrent(run: RealtimeRun) {
  return active === run && useAuthStore.getState().version === run.version
}

function send(run: RealtimeRun, message: ClientEvent): boolean {
  const socket = run.socket
  if (!run.ready || socket?.readyState !== WebSocket.OPEN || !isCurrent(run)) return false
  if (socket.bufferedAmount > 128 * 1024) {
    socket.close(4000, "Backpressure")
    return false
  }
  try {
    socket.send(JSON.stringify(message))
    return true
  } catch {
    return false
  }
}

function stopAttempt(run: RealtimeRun) {
  if (run.handshake !== undefined) clearTimeout(run.handshake)
  if (run.heartbeat !== undefined) clearInterval(run.heartbeat)
  run.handshake = undefined
  run.heartbeat = undefined
  run.controller?.abort()
  run.ready = false
}

function clearPending(run: RealtimeRun, id: string) {
  const pending = run.pending.get(id)
  if (pending) clearTimeout(pending.timeout)
  run.pending.delete(id)
}

function failPending(run: RealtimeRun, id: string, error: string) {
  clearPending(run, id)
  const draft = useChatStore.getState().optimistic[id]
  if (draft) useChatStore.getState().put({ ...draft, status: "failed", error })
}

function acceptMessages(run: RealtimeRun, messages: Message[]) {
  for (const message of messages) {
    if (message.sender_id !== run.userId) continue
    clearPending(run, message.client_message_id)
    useChatStore.getState().remove(message.client_message_id)
  }
}

function scheduleReconnect(run: RealtimeRun) {
  if (!isCurrent(run) || run.reconnect !== undefined || !navigator.onLine) return
  const ceiling = Math.min(MAX_BACKOFF_MS, 500 * 2 ** Math.min(run.reconnectAttempt++, 10))
  run.reconnect = setTimeout(() => {
    run.reconnect = undefined
    void connect(run)
  }, Math.floor(ceiling / 2 + Math.random() * ceiling / 2))
}

function disconnect(run: RealtimeRun, socket: WebSocket) {
  if (run.socket !== socket || !isCurrent(run)) return
  // Preserve earlier anchors if a previous catch-up did not finish.
  for (const [id, cursor] of timelineWatermarks()) {
    if (!run.recovery.has(id)) run.recovery.set(id, cursor)
  }
  stopAttempt(run)
  run.socket = undefined
  for (const id of run.pending.keys()) failPending(run, id, "Connection lost. Retry to confirm delivery.")
  useChatStore.getState().setConnection("offline")
  usePresenceStore.getState().reset()
  scheduleReconnect(run)
}

async function catchUp(run: RealtimeRun, socket: WebSocket, signal: AbortSignal) {
  try {
    await refreshConversationQueries()
    await queryClient.invalidateQueries({ queryKey: ["realtime", "retention-offer"] })
    if (signal.aborted || !isCurrent(run)) return
    for (const [id, cursor] of timelineWatermarks()) {
      if (!run.recovery.has(id)) run.recovery.set(id, cursor)
    }
    for (const [id, cursor] of run.recovery) {
      await syncHistory(id, cursor, signal, (messages) => acceptMessages(run, messages))
      if (signal.aborted || !isCurrent(run)) return
      run.recovery.delete(id)
    }
    await refreshConversationQueries()
    if (!signal.aborted && isCurrent(run)) run.reconnectAttempt = 0
  } catch {
    if (!signal.aborted && isCurrent(run)) socket.close(4000, "History synchronization failed")
  }
}

function handleFrame(run: RealtimeRun, socket: WebSocket, signal: AbortSignal, raw: unknown) {
  if (!isCurrent(run) || run.socket !== socket || typeof raw !== "string") return
  let json: unknown
  try {
    json = JSON.parse(raw)
  } catch {
    return
  }
  const parsed = serverEventSchema.safeParse(json)
  if (!parsed.success) return
  const frame = parsed.data
  run.lastReceived = Date.now()
  if (!run.ready && frame.type !== "connection.ready") return
  switch (frame.type) {
    case "connection.ready": {
      if (run.ready) return
      clearTimeout(run.handshake)
      run.ready = true
      useChatStore.getState().setConnection("online")
      void queryClient.invalidateQueries({ queryKey: ["safety", "requests"] })
      const interval = frame.payload.heartbeat_interval_ms
      run.heartbeat = setInterval(() => {
        if (Date.now() - run.lastReceived > interval * 2.5) {
          socket.close(4000, "Heartbeat timed out")
          return
        }
        send(run, { type: "ping", request_id: crypto.randomUUID(), payload: {} })
      }, interval)
      void catchUp(run, socket, signal)
      break
    }
    case "message.ack":
    case "message.new": {
      const message = frame.payload.message
      const added = addMessages(message.conversation_id, [message])
      acceptMessages(run, [message])
      if (added && frame.type === "message.new" && message.sender_id !== run.userId) {
        publishIncomingMessage(message)
      }
      break
    }
    case "conversation.updated":
      mergeConversation(frame.payload.conversation)
      break
    case "conversation.lifecycle": {
      const { conversation_id: id, discard_history, expired, hidden_through } = frame.payload
      if (discard_history) {
        for (const [draftId, draft] of Object.entries(useChatStore.getState().optimistic)) {
          if (draft.conversation_id === id) clearPending(run, draftId)
        }
        scrubConversation(id, expired, hidden_through ?? undefined)
        run.recovery.delete(id)
      }
      void refreshLifecycle(id).catch(() => void refreshConversationQueries())
      void queryClient.invalidateQueries({ queryKey: ["realtime", "retention-offer", id] })
      if (expired) void queryClient.invalidateQueries({ queryKey: ["safety", "requests"] })
      break
    }
    case "requests.updated":
      void queryClient.invalidateQueries({ queryKey: ["safety", "requests"] })
      break
    case "relationship.updated": {
      const peer = frame.payload.user_id
      const presence = usePresenceStore.getState()
      presence.setPresence(peer, { online: false, last_seen_at: null })
      const masked = usePresenceStore.getState().peers[peer]
      void refreshConversationQueries(true).then(() => {
        if (isCurrent(run) && usePresenceStore.getState().peers[peer] === masked) {
          usePresenceStore.getState().forgetPresence(peer)
        }
      }).catch(() => {
        // Keep presence hidden until a fresh server update.
      })
      void queryClient.invalidateQueries({ queryKey: ["realtime", "directory"] })
      break
    }
    case "presence.updated":
      usePresenceStore.getState().setPresence(frame.payload.user_id, frame.payload)
      break
    case "typing.updated":
      usePresenceStore.getState().setTyping(frame.payload.conversation_id, frame.payload.is_typing)
      break
    case "error":
      if (frame.payload.code === "message_cooldown" && frame.payload.retry_after) {
        const chat = useChatStore.getState()
        chat.setCooldownUntil(Date.now() + frame.payload.retry_after * 1000)
        chat.setChallengePending(frame.payload.challenge_required === true)
      }
      for (const [id, pending] of run.pending) {
        if (pending.requestId === frame.request_id) failPending(run, id, frame.payload.message)
      }
      break
    // Read receipts also arrive in the authoritative conversation snapshot.
    case "message.read":
    case "pong":
      break
  }
}

async function connect(run: RealtimeRun) {
  if (!isCurrent(run)) return
  if (!navigator.onLine) {
    useChatStore.getState().setConnection("offline")
    return
  }
  useChatStore.getState().setConnection("connecting")
  const controller = new AbortController()
  run.controller = controller
  try {
    const { data } = await api.post<{ ticket: string }>("/auth/ws-ticket", undefined, {
      signal: controller.signal,
    })
    if (!isCurrent(run) || controller.signal.aborted) return
    const url = new URL("/ws", window.location.href)
    url.protocol = url.protocol === "https:" ? "wss:" : "ws:"
    const socket = new WebSocket(url.toString(), [WS_PROTOCOL, `ticket.${data.ticket}`])
    run.socket = socket
    run.handshake = setTimeout(() => socket.close(4000, "Handshake timed out"), 10_000)
    socket.onmessage = ({ data: raw }) => handleFrame(run, socket, controller.signal, raw)
    socket.onclose = () => disconnect(run, socket)
  } catch {
    if (!isCurrent(run)) return
    stopAttempt(run)
    useChatStore.getState().setConnection("offline")
    scheduleReconnect(run)
  }
}

export function stopRealtime() {
  const run = active
  active = undefined
  if (run) {
    stopAttempt(run)
    clearTimeout(run.reconnect)
    clearInterval(run.expirySweep)
    for (const id of run.pending.keys()) clearPending(run, id)
    run.socket?.close()
  }
  useChatStore.getState().reset()
  usePresenceStore.getState().reset()
}

export function reconnectRealtime() {
  const run = active
  if (!run || run.socket || useChatStore.getState().connection === "connecting") return
  clearTimeout(run.reconnect)
  run.reconnect = undefined
  void connect(run)
}

export function startRealtime(userId: string, version: number) {
  stopRealtime()
  const run: RealtimeRun = {
    userId, version, reconnectAttempt: 0, ready: false, lastReceived: 0,
    recovery: new Map(), pending: new Map(),
  }
  active = run
  run.expirySweep = setInterval(sweepConversationCache, 1000)
  void connect(run)
}

function transmit(draft: OptimisticMessage) {
  const run = active
  const id = draft.client_message_id
  const chat = cachedConversation(draft.conversation_id)
  if (chat && (chat.can_message === false || remainingTime(chat, Date.now()) === 0)) return
  const payload: DraftMessage = {
    conversation_id: draft.conversation_id, content: draft.content, client_message_id: id,
    reply_to_id: draft.reply_to_id,
  }
  const requestId = crypto.randomUUID()
  useChatStore.getState().put({ ...draft, status: "pending", error: undefined })
  if (!run || !send(run, { type: "message.send", request_id: requestId, payload })) {
    useChatStore.getState().put({ ...draft, status: "failed", error: "Realtime connection unavailable." })
    return
  }
  clearPending(run, id)
  const timeout = setTimeout(() => {
    if (isCurrent(run)) failPending(run, id, "Confirmation timed out. Retry to confirm delivery.")
  }, ACK_TIMEOUT_MS)
  run.pending.set(id, { requestId, timeout })
}

export function sendMessage(conversationId: string, content: string, reply?: OptimisticMessage["reply"]) {
  if (!content.trim() || [...content].length > 4_000 || content.includes("\0")) return
  transmit({
    conversation_id: conversationId, content, client_message_id: crypto.randomUUID(),
    reply_to_id: reply?.id, reply,
    created_at: new Date().toISOString(), status: "pending",
  })
}

export function retryMessage(clientId: string) {
  const state = useChatStore.getState()
  if (state.cooldownUntil > Date.now() || state.challengePending) return
  const draft = state.optimistic[clientId]
  if (draft?.status === "failed") transmit(draft)
}

export function sendRead(conversationId: string, messageId: string) {
  return active ? send(active, {
    type: "message.read", request_id: crypto.randomUUID(),
    payload: { conversation_id: conversationId, message_id: messageId },
  }) : false
}

export function sendTyping(conversationId: string, isTyping: boolean) {
  return active ? send(active, {
    type: isTyping ? "typing.start" : "typing.stop", request_id: crypto.randomUUID(),
    payload: { conversation_id: conversationId },
  }) : false
}
