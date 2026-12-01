import { Link } from "react-router-dom"

import { RegisterForm } from "@/features/auth/RegisterForm"

export function RegisterPage() {
  return (
    <>
      <h1 className="mb-2 text-4xl leading-tight font-semibold tracking-tight">Create your account</h1>
      <p className="mb-7 text-sm text-muted-foreground">Choose how people will recognize you on PulseChat.</p>
      <RegisterForm />
      <p className="mt-7 text-center text-sm text-muted-foreground">
        Already have an account?{" "}
        <Link className="auth-link" to="/login">Sign in</Link>
      </p>
    </>
  )
}
