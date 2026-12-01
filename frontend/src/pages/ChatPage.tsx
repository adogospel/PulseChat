import { LogOut } from "lucide-react"
import { useState } from "react"

import { Brand } from "@/components/common/Brand"
import { UserAvatar } from "@/components/common/UserAvatar"
import { Button } from "@/components/ui/button"
import { useAuth } from "@/hooks/useAuth"
import { logout } from "@/services/auth.service"

export function ChatPage() {
  const { user } = useAuth()
  const [pending, setPending] = useState(false)
  const [failed, setFailed] = useState(false)
  if (!user) return null

  async function signOut() {
    setPending(true)
    setFailed(false)
    try {
      await logout()
    } catch {
      setFailed(true)
    } finally {
      setPending(false)
    }
  }

  return (
    <main className="mx-auto grid min-h-dvh w-full max-w-4xl content-start gap-14 px-6 py-7 sm:px-10">
      <header className="flex flex-wrap items-center justify-between gap-4">
        <Brand />
        <Button variant="outline" className="h-11 px-4" disabled={pending} onClick={() => void signOut()}>
          <LogOut aria-hidden="true" /> {pending ? "Signing out…" : "Sign out"}
        </Button>
      </header>
      <section className="grid gap-5 rounded-2xl border border-white/10 bg-card p-6 sm:p-8">
        <UserAvatar name={user.display_name} />
        <div className="min-w-0">
          <h1 className="text-3xl font-semibold tracking-tight [overflow-wrap:anywhere]">
            Welcome, {user.display_name}
          </h1>
          <p className="mt-2 text-muted-foreground">Your messaging space will open in a future phase.</p>
        </div>
        {failed && <p role="alert" className="text-sm text-red-300">Couldn't sign out. Please try again.</p>}
      </section>
    </main>
  )
}
