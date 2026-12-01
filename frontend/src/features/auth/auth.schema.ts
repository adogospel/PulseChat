import { z } from "zod"

const password = z.string()
  .min(8, "Use at least 8 characters.")
  .max(128, "Use at most 128 characters.")

export const loginSchema = z.object({
  identifier: z.string().trim().min(3, "Enter your email or username.").max(254),
  password,
})

const username = z.string().trim().min(3, "Use at least 3 characters.").max(30)
  .regex(/^[a-zA-Z0-9_.]+$/, "Use letters, numbers, periods or underscores.")

export const guestSchema = z.object({ username })

export const registerSchema = z.object({
  display_name: z.string().trim().min(2, "Enter at least 2 characters.").max(80),
  username,
  email: z.string().trim().max(254).pipe(z.email("Enter a valid email address.")),
  password,
  confirmation: z.string().min(1, "Confirm your password."),
}).refine((data) => data.password === data.confirmation, {
  path: ["confirmation"],
  message: "Passwords must match.",
})

export type LoginValues = z.infer<typeof loginSchema>
export type GuestValues = z.infer<typeof guestSchema>
export type RegisterValues = z.infer<typeof registerSchema>
