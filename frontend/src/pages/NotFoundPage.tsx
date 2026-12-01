import { Link } from "react-router-dom"

import { Brand } from "@/components/common/Brand"

export function NotFoundPage() {
  return (
    <main className="mx-auto grid min-h-dvh max-w-lg content-center gap-5 px-6">
      <Brand />
      <h1 className="text-4xl font-semibold tracking-tight">Page not found</h1>
      <Link to="/" className="auth-link w-fit">Back to PulseChat</Link>
    </main>
  )
}
