import { cn } from "@/lib/utils"

const colors = [
  "bg-indigo-500/20 text-indigo-200",
  "bg-emerald-500/15 text-emerald-200",
  "bg-violet-500/20 text-violet-200",
  "bg-amber-500/15 text-amber-200",
  "bg-sky-500/15 text-sky-200",
  "bg-rose-500/15 text-rose-200",
]

export function UserAvatar({
  name, identity, online, className,
}: { name: string; identity?: string; online?: boolean; className?: string }) {
  const initials = name.trim().split(/\s+/u).slice(0, 2)
    .map((part) => Array.from(part)[0]).join("").toUpperCase()
  const index = Array.from(identity ?? name).reduce((sum, char) => sum + (char.codePointAt(0) ?? 0), 0)

  return (
    <span aria-hidden="true" className={cn(
      "relative grid size-11 shrink-0 place-items-center rounded-[35%] text-[0.82rem] font-semibold tracking-tight",
      colors[index % colors.length], className,
    )}>
      {initials || "?"}
      {online && <span className="absolute -right-0.5 -bottom-0.5 size-3 rounded-full border-2 border-[#151518] bg-[#22c55e]" />}
    </span>
  )
}
