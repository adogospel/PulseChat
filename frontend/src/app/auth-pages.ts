import { lazy } from "react"

export const LoginPage = lazy(async () => ({ default: (await import("@/pages/LoginPage")).LoginPage }))
export const RegisterPage = lazy(async () => ({ default: (await import("@/pages/RegisterPage")).RegisterPage }))
