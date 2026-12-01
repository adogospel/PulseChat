import { create } from "zustand"

import type { MessageQuote, OptimisticMessage } from "@/types/message.types"

interface ChatState {
  connection: "offline" | "connecting" | "online"
  optimistic: Record<string, OptimisticMessage>
  composers: Record<string, string>
  replies: Record<string, MessageQuote>
  setConnection: (connection: ChatState["connection"]) => void
  put: (message: OptimisticMessage) => void
  remove: (id: string) => void
  setComposer: (conversationId: string, content: string) => void
  setReply: (conversationId: string, reply?: MessageQuote) => void
  reset: () => void
}

export const useChatStore = create<ChatState>()((set) => ({
  connection: "offline",
  optimistic: {},
  composers: {},
  replies: {},
  setConnection: (connection) => set({ connection }),
  put: (message) => set(({ optimistic }) => ({
    optimistic: { ...optimistic, [message.client_message_id]: message },
  })),
  remove: (id) => set(({ optimistic }) => {
    const next = { ...optimistic }
    delete next[id]
    return { optimistic: next }
  }),
  setComposer: (id, text) => set(({ composers }) => {
    const next = { ...composers }
    if (text) next[id] = text
    else delete next[id]
    return { composers: next }
  }),
  setReply: (id, reply) => set(({ replies }) => {
    const next = { ...replies }
    if (reply) next[id] = reply
    else delete next[id]
    return { replies: next }
  }),
  reset: () => set({ connection: "offline", optimistic: {}, composers: {}, replies: {} }),
}))

export function hasUnsentContent({ composers, optimistic }: Pick<ChatState, "composers" | "optimistic">) {
  return Object.keys(composers).length > 0 || Object.keys(optimistic).length > 0
}
