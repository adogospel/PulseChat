import { cn } from "@/lib/utils"

const colors = [
  "bg-brand-soft text-brand",
  "bg-success-soft text-success",
  "bg-copper-soft text-copper-text",
  "bg-warning-soft text-warning",
  "bg-info-soft text-info",
  "bg-danger-soft text-destructive",
]

export function UserAvatar({
  name, identity, online, className,
}: { name: string; identity?: string; online?: boolean; className?: string }) {
  const initials = name.trim().split(/\s+/u).slice(0, 2)
    .map((part) => Array.from(part)[0]).join("").toUpperCase()
  const index = Array.from(identity ?? name).reduce((sum, char) => sum + (char.codePointAt(0) ?? 0), 0)

  return (
    <span aria-hidden="true" className={cn(
      "relative grid size-11 shrink-0 place-items-center rounded-full text-[0.82rem] font-semibold tracking-tight",
      colors[index % colors.length], className,
    )}>
      {initials || "?"}
      {online && <span className="absolute -right-0.5 -bottom-0.5 size-3 rounded-full border-2 border-card bg-success" />}
    </span>
  )
}
