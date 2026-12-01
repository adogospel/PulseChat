import { zodResolver } from "@hookform/resolvers/zod"
import { useState } from "react"
import { useForm } from "react-hook-form"

import { Button } from "@/components/ui/button"
import { AuthField } from "@/features/auth/AuthField"
import { guestSchema, type GuestValues } from "@/features/auth/auth.schema"
import { authErrorMessage, continueAsGuest } from "@/services/auth.service"

export function GuestForm({ onBack }: { onBack: () => void }) {
  const [error, setError] = useState<string>()
  const { register, handleSubmit, formState: { errors, isSubmitting } } = useForm<GuestValues>({
    resolver: zodResolver(guestSchema),
    defaultValues: { username: "" },
  })

  async function submit(values: GuestValues) {
    setError(undefined)
    try {
      await continueAsGuest(values.username)
    } catch (failure) {
      setError(authErrorMessage(failure))
    }
  }

  return (
    <form noValidate onSubmit={handleSubmit(submit)} className="grid gap-5" aria-busy={isSubmitting}>
      <AuthField {...register("username")} id="guest-username" label="Public username"
        placeholder="your_username" autoComplete="username" autoCapitalize="none"
        spellCheck={false} maxLength={30} error={errors.username?.message}
        aria-describedby="guest-username-help" />
      <p id="guest-username-help" className="text-sm text-muted-foreground">
        People can find you by this username. You can use this profile in this browser until
        the session expires. Signing out or clearing site data ends your access.
      </p>
      {error && <p role="alert" className="rounded-lg border border-red-400/25 bg-red-400/10 p-3 text-sm text-red-200">{error}</p>}
      <Button type="submit" disabled={isSubmitting} className="h-12 rounded-xl bg-indigo-600 text-white hover:bg-indigo-500">
        {isSubmitting ? "Creating guest profile…" : "Start chatting"}
      </Button>
      <Button type="button" variant="ghost" disabled={isSubmitting} onClick={onBack}>Back to sign in</Button>
    </form>
  )
}
