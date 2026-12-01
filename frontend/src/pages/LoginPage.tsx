import { Link } from "react-router-dom"

import { LoginForm } from "@/features/auth/LoginForm"

export function LoginPage() {
  return (
    <>
      <h1 className="mb-2 text-4xl leading-tight font-semibold tracking-tight">Welcome back</h1>
      <p className="mb-7 text-sm text-muted-foreground">Sign in with your email or username.</p>
      <LoginForm />
      <p className="mt-7 text-center text-sm text-muted-foreground">
        New to PulseChat?{" "}
        <Link className="auth-link" to="/register">Create an account</Link>
      </p>
    </>
  )
}
