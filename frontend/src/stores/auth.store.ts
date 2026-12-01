import { create } from "zustand"

import type { AuthSession } from "@/types/auth.types"
import type { PublicUser } from "@/types/user.types"

interface AuthState {
  status: "loading" | "authenticated" | "anonymous"
  accessToken: string | null
  user: PublicUser | null
  version: number
  setSession: (session: AuthSession, newIdentity?: boolean) => void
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
    user: session.user,
    version: state.version + Number(newIdentity),
  })),
  clearSession: () => set((state) => ({
    status: "anonymous",
    accessToken: null,
    user: null,
    version: state.version + 1,
  })),
}))
