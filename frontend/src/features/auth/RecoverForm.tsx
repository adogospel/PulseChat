import { useState, type FormEvent } from "react"

import { Button } from "@/components/ui/button"
import { AuthField } from "@/features/auth/AuthField"
import { SaveRecoveryKey } from "@/features/auth/SaveRecoveryKey"
import { activateSession, authErrorMessage, recoverIdentity, type IdentitySession } from "@/services/auth.service"

export function RecoverForm({ onBack }: { onBack: () => void }) {
  const [key, setKey] = useState("")
  const [result, setResult] = useState<IdentitySession>()
  const [error, setError] = useState("")
  const [busy, setBusy] = useState(false)

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (busy) return
    setBusy(true)
    setError("")
    try {
      setResult(await recoverIdentity(key.trim()))
      setKey("")
    } catch (failure) {
      setError(authErrorMessage(failure))
    } finally {
      setBusy(false)
    }
  }

  if (result?.recovery_key) return <SaveRecoveryKey recoveryKey={result.recovery_key} onDone={() => activateSession(result)} />
  return (
    <form onSubmit={(event) => void submit(event)} className="grid gap-4">
      <AuthField id="pulse-recovery" label="PulseRecovery key" type="password" required
        value={key} onChange={(event) => setKey(event.target.value)} autoComplete="off"
        autoCapitalize="none" spellCheck={false} maxLength={60} error={error} />
      <p className="text-sm text-muted-foreground">Recovery signs out your other devices and replaces this key.</p>
      <Button type="submit" className="chat-primary" disabled={busy || !key.trim()}>{busy ? "Recovering…" : "Recover identity"}</Button>
      <Button type="button" variant="ghost" disabled={busy} onClick={onBack}>Back</Button>
    </form>
  )
}
