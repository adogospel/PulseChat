import { create } from "zustand"

interface Presence {
  online: boolean
  last_seen_at: string | null
}

interface PresenceState {
  peers: Record<string, Presence>
  typing: Record<string, boolean>
  setPresence: (userId: string, presence: Presence) => void
  forgetPresence: (userId: string) => void
  setTyping: (conversationId: string, isTyping: boolean) => void
  reset: () => void
}

export const usePresenceStore = create<PresenceState>()((set) => ({
  peers: {},
  typing: {},
  setPresence: (userId, presence) => set(({ peers }) => ({
    peers: { ...peers, [userId]: presence },
  })),
  setTyping: (id, isTyping) => set(({ typing }) => ({
    typing: { ...typing, [id]: isTyping },
  })),
  forgetPresence: (userId) => set(({ peers }) => {
    const next = { ...peers }
    delete next[userId]
    return { peers: next }
  }),
  reset: () => set({ peers: {}, typing: {} }),
}))
