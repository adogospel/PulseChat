const time = new Intl.DateTimeFormat(undefined, { hour: "numeric", minute: "2-digit" })
const date = new Intl.DateTimeFormat(undefined, { month: "short", day: "numeric", year: "numeric" })
const relative = new Intl.RelativeTimeFormat(undefined, { numeric: "auto" })

export function relativeTime(value: string | null, now: number, short = false) {
  if (!value) return "Offline"
  const elapsed = Math.max(0, Math.floor((now - Date.parse(value)) / 1000))
  if (elapsed < 60) return short ? "now" : "just now"
  if (elapsed < 3600) return short ? `${Math.floor(elapsed / 60)}m` : relative.format(-Math.floor(elapsed / 60), "minute")
  if (elapsed < 86400) return short ? `${Math.floor(elapsed / 3600)}h` : relative.format(-Math.floor(elapsed / 3600), "hour")
  if (short && elapsed < 7 * 86400) return `${Math.floor(elapsed / 86400)}d`
  return date.format(new Date(value))
}

export function messageTime(value: string) {
  return time.format(new Date(value))
}

export function messageDay(value: string) {
  const day = new Date(value)
  const today = new Date()
  if (day.toDateString() === today.toDateString()) return "Today"
  today.setDate(today.getDate() - 1)
  if (day.toDateString() === today.toDateString()) return "Yesterday"
  return date.format(day)
}
