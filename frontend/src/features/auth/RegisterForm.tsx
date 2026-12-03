import { zodResolver } from "@hookform/resolvers/zod"
import { ArrowRight, LoaderCircle } from "lucide-react"
import { useState } from "react"
import { useForm, useWatch } from "react-hook-form"
import { useLocation, useNavigate } from "react-router-dom"
import { toast } from "sonner"

import { Button } from "@/components/ui/button"
import { AuthField } from "@/features/auth/AuthField"
import { registerSchema, type RegisterValues } from "@/features/auth/auth.schema"
import { authErrorMessage, register as registerAccount } from "@/services/auth.service"

function PasswordStrength({ password }: { password: string }) {
  const groups = [/[a-z]/, /[A-Z]/, /\d/, /[^\p{L}\p{N}]/u]
  const variety = groups.filter((group) => group.test(password)).length
  const uniqueCharacters = new Set(password).size
  const strong = (password.length >= 14 && uniqueCharacters >= 8)
    || (password.length >= 10 && variety >= 3 && uniqueCharacters >= 6)
  const score = strong ? 3 : password.length >= 8 && uniqueCharacters >= 5 ? 2 : 1
  const strength = score === 3 ? "Strong" : score === 2 ? "Fair" : "Weak"
  return (
    <div id="password-strength" className="grid gap-1.5">
      <div className="grid grid-cols-3 gap-1.5" aria-hidden="true">
        {[1, 2, 3].map((part) => (
          <span key={part} className={`h-1 rounded-full ${part > score || !password ? "bg-muted" : score === 3 ? "bg-success" : "bg-primary"}`} />
        ))}
      </div>
      <p className="text-xs text-muted-foreground">{password ? `Strength: ${strength}` : "Use at least 8 characters."}</p>
    </div>
  )
}

export function RegisterForm() {
  const navigate = useNavigate()
  const location = useLocation()
  const [error, setError] = useState<string>()
  const { register, control, handleSubmit, formState: { errors, isSubmitting } } = useForm<RegisterValues>({
    mode: "onTouched",
    resolver: zodResolver(registerSchema),
    defaultValues: { display_name: "", username: "", email: "", password: "", confirmation: "" },
  })
  const password = useWatch({ control, name: "password" })

  async function submit({ display_name, username, email, password }: RegisterValues) {
    setError(undefined)
    try {
      await registerAccount({ display_name, username, email, password })
      toast.success("Account created. You can now sign in.")
      void navigate("/login", { replace: true, state: location.state })
    } catch (failure) {
      setError(authErrorMessage(failure))
    }
  }

  return (
    <form noValidate onSubmit={handleSubmit(submit)} className="grid gap-4" aria-busy={isSubmitting}>
      <div className="grid gap-4 sm:grid-cols-2">
        <AuthField {...register("display_name")} id="display-name" label="Display name"
          placeholder="Alex Rivera" autoComplete="nickname" error={errors.display_name?.message} />
        <AuthField {...register("username")} id="username" label="Username" autoComplete="username"
          placeholder="alex.rivera" autoCapitalize="none" spellCheck={false} error={errors.username?.message} />
      </div>
      <AuthField {...register("email")} id="email" label="Email" type="email"
        placeholder="you@example.com" autoComplete="email" error={errors.email?.message} />
      <div className="grid gap-2">
        <AuthField {...register("password")} id="password" label="Password" type="password"
          placeholder="Choose a password" autoComplete="new-password"
          aria-describedby="password-strength" error={errors.password?.message} />
        <PasswordStrength password={password} />
      </div>
      <AuthField {...register("confirmation")} id="confirmation" label="Confirm password" type="password"
        placeholder="Repeat your password" autoComplete="new-password" error={errors.confirmation?.message} />
      {error && <p role="alert" className="rounded-lg border border-destructive/30 bg-danger-soft p-3 text-sm text-destructive">{error}</p>}
      <Button type="submit" disabled={isSubmitting} className="h-12 gap-2 rounded-xl bg-primary text-primary-foreground hover:bg-primary/90">
        {isSubmitting ? "Creating account…" : "Create account"}
        {isSubmitting ? <LoaderCircle aria-hidden="true" className="motion-safe:animate-spin" /> : <ArrowRight aria-hidden="true" />}
      </Button>
    </form>
  )
}
