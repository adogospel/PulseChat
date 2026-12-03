import { zodResolver } from "@hookform/resolvers/zod"
import { useState } from "react"
import { useForm } from "react-hook-form"

import { Button } from "@/components/ui/button"
import { Turnstile } from "@/components/common/Turnstile"
import { useChallenge } from "@/hooks/useChallenge"
import { AuthField } from "@/features/auth/AuthField"
import { SaveRecoveryKey } from "@/features/auth/SaveRecoveryKey"
import { guestSchema, type GuestValues } from "@/features/auth/auth.schema"
import { activateSession, authErrorMessage, continueAsGuest, type IdentitySession } from "@/services/auth.service"

export function GuestForm({ onRecover, onPassword }: { onRecover: () => void; onPassword: () => void }) {
  const [error, setError] = useState<string>()
  const [session, setSession] = useState<IdentitySession>()
  const challenge = useChallenge(!session)
  const [token, setToken] = useState<string>()
  const [revision, setRevision] = useState(0)
  const ready = challenge.data?.required === false || Boolean(token)
  const { register, handleSubmit, formState: { errors, isSubmitting } } = useForm<GuestValues>({
    resolver: zodResolver(guestSchema),
    defaultValues: { username: "" },
  })

  async function submit(values: GuestValues) {
    if (!ready) return
    setError(undefined)
    try {
      const identity = await continueAsGuest(values.username, token)
      if (identity.recovery_key) setSession(identity)
      else activateSession(identity)
    } catch (failure) {
      setError(authErrorMessage(failure))
      setToken(undefined)
      setRevision((value) => value + 1)
    }
  }

  if (session?.recovery_key) return <SaveRecoveryKey recoveryKey={session.recovery_key} onDone={() => activateSession(session)} />

  return (
    <form noValidate onSubmit={handleSubmit(submit)} className="grid gap-5" aria-busy={isSubmitting}>
      <AuthField {...register("username")} id="guest-username" label="Public username"
        placeholder="your_username" autoComplete="username" autoCapitalize="none"
        spellCheck={false} maxLength={30} error={errors.username?.message}
        aria-describedby="guest-username-help" />
      <p id="guest-username-help" className="text-sm text-muted-foreground">
        People can find you by this username. Save your PulseRecovery key after joining.
      </p>
      {error && <p role="alert" className="rounded-lg border border-destructive/30 bg-danger-soft p-3 text-sm text-destructive">{error}</p>}
      {(challenge.isError || (challenge.data?.required && !challenge.data.site_key)) &&
        <p role="alert" className="text-sm text-destructive">Human verification unavailable.</p>}
      {challenge.data?.required && challenge.data.site_key &&
        <Turnstile key={revision} siteKey={challenge.data.site_key} action="identity" onToken={setToken} />}
      <Button type="submit" disabled={isSubmitting || !ready} className="h-12 rounded-xl bg-primary text-primary-foreground hover:bg-primary/90">
        {isSubmitting ? "Creating your identity…" : "Start chatting"}
      </Button>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Button type="button" variant="ghost" disabled={isSubmitting} onClick={onRecover}>Recover identity</Button>
        <Button type="button" variant="ghost" disabled={isSubmitting} onClick={onPassword}>Sign in with password</Button>
      </div>
    </form>
  )
}
