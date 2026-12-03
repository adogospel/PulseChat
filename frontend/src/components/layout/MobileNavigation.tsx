import { NavLink } from "react-router-dom"

import { navigation } from "@/constants/routes"
import { cn } from "@/lib/utils"

export function MobileNavigation({ unread }: { unread: number }) {
  return (
    <nav aria-label="Main navigation" className="chat-tabbar grid shrink-0 grid-cols-3 border-t border-border bg-card px-2 lg:hidden">
      {navigation.map(({ to, label, icon: Icon }) => (
        <NavLink key={to} to={to} className={({ isActive }) => cn(
          "group grid min-h-15 justify-items-center content-center gap-0.5 rounded-lg text-xs font-semibold focus-visible:outline-2 focus-visible:outline-ring",
          isActive ? "text-brand" : "text-muted-foreground",
        )}>
          <span className="relative grid h-7 w-12 place-items-center rounded-full group-aria-[current=page]:bg-brand-soft">
            <Icon aria-hidden="true" className="size-[19px]" />
            {to === "/chat" && unread > 0 && <span aria-label={`${unread} unread`} className="absolute -top-1 -right-1.5 size-2.5 rounded-full border-2 border-card bg-primary" />}
          </span>
          {label}
        </NavLink>
      ))}
    </nav>
  )
}
