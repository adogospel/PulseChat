import { create } from "zustand"

import type { AuthSession } from "@/types/auth.types"
import type { PublicUser } from "@/types/user.types"

interface AuthState {
  status: "loading" | "authenticated" | "anonymous"
  accessToken: string | null
  user: PublicUser | null
  version: number
  setSession: (session: AuthSession, newIdentity?: boolean) => void
  setUser: (user: PublicUser) => void
  clearSession: () => void
}

export const useAuthStore = create<AuthState>()((set) => ({
  status: "loading",
  accessToken: null,
  user: null,
  version: 0,
  setSession: (session, newIdentity = false) => set((state) => ({
    status: "authenticated",
    accessToken: session.access_token,
    user: !newIdentity && state.user?.id === session.user.id
      && Date.parse(state.user.updated_at) > Date.parse(session.user.updated_at) ? state.user : session.user,
    version: state.version + Number(newIdentity),
  })),
  setUser: (user) => set((state) => state.user?.id === user.id ? { user } : state),
  clearSession: () => set((state) => ({
    status: "anonymous",
    accessToken: null,
    user: null,
    version: state.version + 1,
  })),
}))
