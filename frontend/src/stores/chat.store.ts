import { create } from "zustand"

import type { OptimisticMessage } from "@/types/message.types"

interface ChatState {
  connection: "offline" | "connecting" | "online"
  optimistic: Record<string, OptimisticMessage>
  setConnection: (connection: ChatState["connection"]) => void
  put: (message: OptimisticMessage) => void
  remove: (id: string) => void
  reset: () => void
}

export const useChatStore = create<ChatState>()((set) => ({
  connection: "offline",
  optimistic: {},
  setConnection: (connection) => set({ connection }),
  put: (message) => set(({ optimistic }) => ({
    optimistic: { ...optimistic, [message.client_message_id]: message },
  })),
  remove: (id) => set(({ optimistic }) => {
    const next = { ...optimistic }
    delete next[id]
    return { optimistic: next }
  }),
  reset: () => set({ connection: "offline", optimistic: {} }),
}))
