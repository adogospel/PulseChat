import { z } from "zod"

export const modeSchema = z.enum(["permanent", "closing", "ephemeral"])
export const termsSchema = z.object({
  mode: modeSchema,
  seconds: z.number().int().nullable().optional(),
  until: z.string().nullable().optional(),
})
export type Terms = z.infer<typeof termsSchema>
export const permanent: Terms = { mode: "permanent" }
const durations: Record<number, string> = {
  900: "15 minutes", 3600: "1 hour", 86400: "24 hours", 604800: "7 days", 2592000: "30 days",
}

export function retentionLabel(terms: Terms) {
  if (terms.mode === "permanent") return "Permanent conversation"
  const duration = terms.until ? new Date(terms.until).toLocaleString()
    : durations[terms.seconds ?? 0] ?? "the selected deadline"
  return terms.mode === "ephemeral" ? `Messages are deleted for both participants after ${duration}.`
    : `Chat closes after ${duration}. Both participants keep their history.`
}

export function validTerms(terms: Terms) {
  return terms.mode === "permanent" || Boolean(terms.seconds || terms.until)
}
