import type { LucideIcon } from "lucide-react"
import type { ReactNode } from "react"

export function EmptyState({
  icon: Icon, title, description, action,
}: { icon: LucideIcon; title: string; description?: string; action?: ReactNode }) {
  return (
    <div className="mx-auto grid max-w-sm justify-items-center gap-3 px-5 py-9 text-center">
      <div className="grid size-11 place-items-center rounded-xl border border-white/10 bg-white/[0.035] text-zinc-400">
        <Icon className="size-5" aria-hidden="true" />
      </div>
      <div>
        <h2 className="text-sm font-semibold">{title}</h2>
        {description && <p className="mt-1 text-sm text-zinc-400">{description}</p>}
      </div>
      {action}
    </div>
  )
}
