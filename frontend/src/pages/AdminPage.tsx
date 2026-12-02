import { QueryClient, QueryClientProvider, useQuery, useQueryClient } from "@tanstack/react-query"
import { ShieldCheck } from "lucide-react"
import { useState, type FormEvent } from "react"
import { Link } from "react-router-dom"

import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { StaffDashboard } from "@/features/staff/StaffDashboard"
import { StaffError, staffRequest, type Staff } from "@/services/staff.service"

const meKey = ["staff-session"] as const

export function AdminPage() {
  const [client] = useState(() => new QueryClient({
    defaultOptions: { queries: { retry: false, staleTime: 0, gcTime: 0 } },
  }))
  return <QueryClientProvider client={client}><AdminSession /></QueryClientProvider>
}

function AdminSession() {
  const client = useQueryClient()
  const me = useQuery({
    queryKey: meKey, queryFn: ({ signal }) => staffRequest<Staff>("/me", signal), refetchInterval: 30_000,
  })

  if (me.isPending) return <main className="p-6" role="status">Checking staff session…</main>
  if (me.isError && (!(me.error instanceof StaffError) || me.error.status !== 401)) {
    return <main className="grid justify-items-start gap-3 p-6">
      <h1 className="text-xl font-semibold">Staff sign-in temporarily unavailable</h1>
      <Button onClick={() => void me.refetch()}>Retry</Button>
    </main>
  }
  if (me.isError || !me.data) {
    return <StaffLogin onSignIn={(user) => client.setQueryData(meKey, user)} />
  }
  return <StaffDashboard key={me.data.id} user={me.data} onExit={async () => {
    try {
      await staffRequest<void>("/logout", undefined, "POST")
    } catch (failure) {
      if (!(failure instanceof StaffError) || failure.status !== 401) throw failure
    }
    await client.cancelQueries()
    client.removeQueries({ predicate: (query) => query.queryKey[0] !== meKey[0] })
    await me.refetch()
  }} />
}

function StaffLogin({ onSignIn }: { onSignIn: (user: Staff) => void }) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState("")

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (busy) return
    const form = new FormData(event.currentTarget)
    setBusy(true)
    setError("")
    try {
      onSignIn(await staffRequest<Staff>("/login", undefined, "POST", {
        username: form.get("username"), password: form.get("password"), code: form.get("code"),
      }))
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "Could not sign in.")
    } finally {
      setBusy(false)
    }
  }

  return <main className="grid min-h-dvh place-items-center bg-[#09090b] px-4 py-12">
    <section className="w-full max-w-md rounded-2xl border border-white/10 bg-[#111116] p-6 sm:p-8">
      <div className="mb-5 grid size-11 place-items-center rounded-xl bg-indigo-500/20 text-indigo-200">
        <ShieldCheck aria-hidden="true" className="size-5" />
      </div>
      <h1 className="mb-5 text-2xl font-semibold tracking-tight">PulseChat staff sign-in</h1>
      <form onSubmit={(event) => void submit(event)} className="grid gap-4">
        <label className="grid gap-2 text-sm">Username<Input name="username" autoComplete="username" minLength={3} maxLength={30} required /></label>
        <label className="grid gap-2 text-sm">Staff password<Input name="password" type="password" autoComplete="current-password" maxLength={128} required /></label>
        <label className="grid gap-2 text-sm">Authenticator code<Input name="code" inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{6}" maxLength={6} required /></label>
        {error && <p role="alert" className="text-sm text-rose-300">{error}</p>}
        <Button disabled={busy} type="submit">{busy ? "Signing in…" : "Sign in"}</Button>
      </form>
      <Link to="/login" className="mt-5 inline-block text-sm text-indigo-300 underline">Back to PulseChat</Link>
    </section>
  </main>
}
