import { Navigate, Outlet, useLocation } from "react-router-dom"

import { LoadingScreen } from "@/components/common/LoadingScreen"
import { useAuthStore } from "@/stores/auth.store"

export function SessionRoute({ authenticated }: { authenticated: boolean }) {
  const status = useAuthStore((state) => state.status)
  const location = useLocation()
  if (status === "loading") return <LoadingScreen />
  if ((status === "authenticated") !== authenticated) {
    const from = location.state?.from
    const target = from?.pathname === "/invite" && typeof from.hash === "string" && /^#[A-Za-z0-9_-]{43}$/.test(from.hash)
      ? { pathname: "/invite", hash: from.hash as string }
      : "/chat"
    return <Navigate replace to={authenticated ? "/login" : target} />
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
