import type { LucideIcon } from "lucide-react"
import type { ReactNode } from "react"

export function EmptyState({
  icon: Icon, title, description, action,
}: { icon: LucideIcon; title: string; description?: string; action?: ReactNode }) {
  return (
    <div className="mx-auto grid max-w-sm justify-items-center gap-3 px-5 py-9 text-center">
      <div className="grid size-11 place-items-center rounded-xl border border-border bg-brand-soft text-brand">
        <Icon className="size-5" aria-hidden="true" />
      </div>
      <div>
        <h2 className="text-base font-bold">{title}</h2>
        {description && <p className="mt-1 text-sm text-muted-foreground">{description}</p>}
      </div>
      {action}
    </div>
  )
}
