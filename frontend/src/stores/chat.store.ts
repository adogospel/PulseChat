import { create } from "zustand"

import type { OptimisticMessage } from "@/types/message.types"

interface ChatState {
  connection: "offline" | "connecting" | "online"
  optimistic: Record<string, OptimisticMessage>
  composers: Record<string, string>
  setConnection: (connection: ChatState["connection"]) => void
  put: (message: OptimisticMessage) => void
  remove: (id: string) => void
  setComposer: (conversationId: string, content: string) => void
  reset: () => void
}

export const useChatStore = create<ChatState>()((set) => ({
  connection: "offline",
  optimistic: {},
  composers: {},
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
  reset: () => set({ connection: "offline", optimistic: {}, composers: {} }),
}))

export function hasUnsentContent({ composers, optimistic }: Pick<ChatState, "composers" | "optimistic">) {
  return Object.keys(composers).length > 0 || Object.keys(optimistic).length > 0
}
