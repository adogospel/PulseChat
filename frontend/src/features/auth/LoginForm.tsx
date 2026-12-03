import { zodResolver } from "@hookform/resolvers/zod"
import { ArrowRight, LoaderCircle } from "lucide-react"
import { useState } from "react"
import { useForm } from "react-hook-form"

import { Button } from "@/components/ui/button"
import { AuthField } from "@/features/auth/AuthField"
import { loginSchema, type LoginValues } from "@/features/auth/auth.schema"
import { authErrorMessage, login } from "@/services/auth.service"

export function LoginForm() {
  const [error, setError] = useState<string>()
  const { register, handleSubmit, formState: { errors, isSubmitting } } = useForm<LoginValues>({
    resolver: zodResolver(loginSchema),
    defaultValues: { identifier: "", password: "" },
  })

  async function submit(values: LoginValues) {
    setError(undefined)
    try {
      await login(values)
    } catch (failure) {
      setError(authErrorMessage(failure))
    }
  }

  return (
    <form noValidate onSubmit={handleSubmit(submit)} className="grid gap-5" aria-busy={isSubmitting}>
      <AuthField {...register("identifier")} id="identifier" label="Email or username"
        placeholder="you@example.com" autoComplete="username" autoCapitalize="none"
        spellCheck={false} error={errors.identifier?.message} />
      <AuthField {...register("password")} id="password" label="Password" type="password"
        placeholder="Enter your password" autoComplete="current-password"
        error={errors.password?.message} />
      {error && <p role="alert" className="rounded-lg border border-destructive/30 bg-danger-soft p-3 text-sm text-destructive">{error}</p>}
      <Button type="submit" disabled={isSubmitting} className="h-12 gap-2 rounded-xl bg-primary text-primary-foreground hover:bg-primary/90">
        {isSubmitting ? "Signing in…" : "Sign in"}
        {isSubmitting ? <LoaderCircle aria-hidden="true" className="motion-safe:animate-spin" /> : <ArrowRight aria-hidden="true" />}
      </Button>
    </form>
  )
}
