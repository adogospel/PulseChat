import { NavLink } from "react-router-dom"

import { navigation } from "@/constants/routes"
import { cn } from "@/lib/utils"

export function MobileNavigation({ unread }: { unread: number }) {
  return (
    <nav aria-label="Main navigation" className="chat-tabbar grid shrink-0 grid-cols-3 border-t border-white/[0.08] bg-[#111114] px-2 lg:hidden">
      {navigation.map(({ to, label, icon: Icon }) => (
        <NavLink key={to} to={to} className={({ isActive }) => cn(
          "grid min-h-14 justify-items-center content-center gap-1 rounded-lg text-[0.69rem] focus-visible:outline-2 focus-visible:outline-indigo-400",
          isActive ? "text-indigo-300" : "text-zinc-400",
        )}>
          <span className="relative">
            <Icon aria-hidden="true" className="size-[19px]" />
            {to === "/chat" && unread > 0 && <span aria-label={`${unread} unread`} className="absolute -top-1 -right-1.5 size-2.5 rounded-full border-2 border-[#111114] bg-indigo-400" />}
          </span>
          {label}
        </NavLink>
      ))}
    </nav>
  )
}
