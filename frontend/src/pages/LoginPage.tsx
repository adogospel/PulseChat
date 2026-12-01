import { useState } from "react"
import { Link } from "react-router-dom"

import { Button } from "@/components/ui/button"
import { GuestForm } from "@/features/auth/GuestForm"
import { LoginForm } from "@/features/auth/LoginForm"

export function LoginPage() {
  const [guest, setGuest] = useState(false)
  if (guest) return (
    <>
      <h1 className="mb-2 text-4xl leading-tight font-semibold tracking-tight">Join as a guest</h1>
      <p className="mb-7 text-sm text-muted-foreground">Choose a username to start chatting.</p>
      <GuestForm onBack={() => setGuest(false)} />
    </>
  )

  return (
    <>
      <h1 className="mb-2 text-4xl leading-tight font-semibold tracking-tight">Welcome back</h1>
      <p className="mb-7 text-sm text-muted-foreground">Sign in with your email or username.</p>
      <LoginForm />
      <Button type="button" variant="outline" className="mt-5 h-12 w-full rounded-xl"
        onClick={() => setGuest(true)}>Continue as guest</Button>
      <p className="mt-7 text-center text-sm text-muted-foreground">
        New to PulseChat?{" "}
        <Link className="auth-link" to="/register">Create an account</Link>
      </p>
    </>
  )
}
