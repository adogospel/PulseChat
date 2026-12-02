import { useState } from "react"
import { Link, useLocation } from "react-router-dom"

import { Button } from "@/components/ui/button"
import { GuestForm } from "@/features/auth/GuestForm"
import { LoginForm } from "@/features/auth/LoginForm"
import { RecoverForm } from "@/features/auth/RecoverForm"

export function LoginPage() {
  const location = useLocation()
  const [mode, setMode] = useState<"identity" | "password" | "recover">(
    location.state?.recover === true ? "recover" : "identity",
  )
  if (mode === "recover") return (
    <>
      <h1 className="mb-4 text-4xl font-semibold tracking-tight">Recover your identity</h1>
      <RecoverForm onBack={() => setMode("identity")} />
    </>
  )
  if (mode === "password") return (
    <>
      <h1 className="mb-2 text-4xl leading-tight font-semibold tracking-tight">Welcome back</h1>
      <p className="mb-7 text-sm text-muted-foreground">Sign in with your email or username.</p>
      <LoginForm />
      <div className="mt-4 flex flex-wrap items-center justify-between gap-2 text-sm">
        <Button variant="ghost" onClick={() => setMode("identity")}>Back</Button>
        <Link className="auth-link" to="/register" state={location.state}>Create a password account</Link>
      </div>
    </>
  )

  return (
    <>
      <h1 className="mb-2 text-4xl leading-tight font-semibold tracking-tight">Choose your username</h1>
      <p className="mb-7 text-sm text-muted-foreground">Use a public username to start chatting.</p>
      <GuestForm onRecover={() => setMode("recover")} onPassword={() => setMode("password")} />
    </>
  )
}
