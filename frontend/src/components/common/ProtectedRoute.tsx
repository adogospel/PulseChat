import { Navigate, Outlet } from "react-router-dom"

import { LoadingScreen } from "@/components/common/LoadingScreen"
import { useAuthStore } from "@/stores/auth.store"

export function SessionRoute({ authenticated }: { authenticated: boolean }) {
  const status = useAuthStore((state) => state.status)
  if (status === "loading") return <LoadingScreen />
  if ((status === "authenticated") !== authenticated) {
    return <Navigate replace to={authenticated ? "/login" : "/chat"} />
  }
  return <Outlet />
}

export function ProtectedRoute() {
  return <SessionRoute authenticated />
}

export function HomeRedirect() {
  const status = useAuthStore((state) => state.status)
  if (status === "loading") return <LoadingScreen />
  return <Navigate replace to={status === "authenticated" ? "/chat" : "/login"} />
}
