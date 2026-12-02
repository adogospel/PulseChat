import { Suspense, useEffect, useRef, useState } from "react"
import { Link, NavLink, Outlet, useLocation, useMatch, useNavigate } from "react-router-dom"
import { toast } from "sonner"

import { ConnectionBanner } from "@/components/common/ConnectionBanner"
import { Skeleton } from "@/components/ui/skeleton"
import { UserAvatar } from "@/components/common/UserAvatar"
import { MobileNavigation } from "@/components/layout/MobileNavigation"
import { Sidebar } from "@/components/layout/Sidebar"
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip"
import { navigation } from "@/constants/routes"
import { cachedConversation, useConversationDirectory } from "@/features/conversations/conversations.queries"
import { subscribeIncomingMessage } from "@/features/messages/notifications"
import { useProductActivity } from "@/hooks/useProductActivity"
import { cn } from "@/lib/utils"
import { useAuthStore } from "@/stores/auth.store"
import { notificationsEnabled } from "@/stores/ui.store"

export function ChatLayout() {
  const user = useAuthStore((state) => state.user)
  const userId = user?.id
  useProductActivity(userId)
  const [archiveOpen, setArchiveOpen] = useState(false)
  const directory = useConversationDirectory(archiveOpen)
  const { pathname } = useLocation()
  const activeConversation = useMatch("/chat/:id")?.params.id
  const navigate = useNavigate()
  const shell = useRef<HTMLDivElement>(null)
  const messagesHome = pathname === "/chat"
  const unread = archiveOpen ? 0 : directory.items.reduce((total, conversation) => total + conversation.unread_count, 0)

  useEffect(() => {
    const element = shell.current
    const viewport = window.visualViewport
    if (!element || !viewport) return
    function resize() {
      if (!element || !viewport) return
      if (window.innerWidth < 1024 && viewport.scale === 1) {
        element.style.setProperty("--chat-viewport", `${viewport.height}px`)
      } else {
        element.style.removeProperty("--chat-viewport")
      }
    }
    resize()
    viewport.addEventListener("resize", resize)
    window.addEventListener("resize", resize)
    return () => {
      viewport.removeEventListener("resize", resize)
      window.removeEventListener("resize", resize)
    }
  }, [])

  useEffect(() => {
    if (!userId) return
    return subscribeIncomingMessage((message) => {
      if ((message.conversation_id === activeConversation && document.visibilityState === "visible")
        || !notificationsEnabled(userId)) return
      const title = cachedConversation(message.conversation_id)?.peer.display_name ?? "New message"
      const path = `/chat/${message.conversation_id}`
      toast(title, {
        id: `conversation:${message.conversation_id}`,
        description: Array.from(message.content).slice(0, 100).join(""),
        action: { label: "Open", onClick: () => void navigate(path) },
      })
    })
  }, [activeConversation, navigate, userId])

  useEffect(() => {
    if (activeConversation) toast.dismiss(`conversation:${activeConversation}`)
  }, [activeConversation])

  useEffect(() => {
    return () => { toast.dismiss() }
  }, [userId])

  if (!user) return null

  return (
    <TooltipProvider delay={250}>
      <div ref={shell} className="chat-shell flex min-w-0 flex-col bg-[#09090b]">
        <div className="flex min-h-0 flex-1 flex-col lg:grid lg:grid-cols-[64px_310px_minmax(0,1fr)] xl:grid-cols-[72px_340px_minmax(0,1fr)]">
          <nav aria-label="Main navigation" className="hidden min-h-0 flex-col items-center gap-2 border-r border-white/[0.08] bg-[#0d0d10] px-2 pt-5 pb-4 lg:flex">
            <Link to="/chat" aria-label="PulseChat home" className="mb-6 rounded-xl focus-visible:outline-2 focus-visible:outline-offset-3 focus-visible:outline-indigo-400">
              <img src="/favicon.svg" alt="" width="39" height="39" />
            </Link>
            {navigation.map(({ to, label, icon: Icon }) => (
              <Tooltip key={to}>
                <TooltipTrigger render={<NavLink to={to} aria-label={label} className={({ isActive }) => cn(
                  "relative grid size-11 place-items-center rounded-xl transition-colors focus-visible:outline-2 focus-visible:outline-indigo-400",
                  isActive ? "bg-indigo-500/[0.16] text-indigo-200" : "text-zinc-400 hover:bg-white/[0.06] hover:text-white",
                )} />}>
                  <Icon aria-hidden="true" className="size-5" />
                  {to === "/chat" && unread > 0 && <span aria-hidden="true" className="absolute top-2 right-2 size-2 rounded-full border border-[#111114] bg-indigo-400" />}
                </TooltipTrigger>
                <TooltipContent side="right">{label}</TooltipContent>
              </Tooltip>
            ))}
            <div className="mt-auto">
              <Tooltip>
                <TooltipTrigger render={<Link to="/settings" aria-label="Account settings"
                  className="block rounded-xl focus-visible:outline-2 focus-visible:outline-offset-3 focus-visible:outline-indigo-400" />}>
                  <UserAvatar name={user.display_name} identity={user.id} className="size-9" />
                </TooltipTrigger>
                <TooltipContent side="right">{user.display_name}</TooltipContent>
              </Tooltip>
            </div>
          </nav>
          <div className={cn(
            "min-h-0 min-w-0 flex-1 flex-col lg:flex",
            messagesHome ? "flex" : "hidden",
          )}>
            <div className="lg:hidden"><ConnectionBanner /></div>
            <Sidebar conversations={directory.items} userId={user.id} loading={directory.isPending}
              archived={archiveOpen} onToggleArchive={() => setArchiveOpen((value) => !value)}
              incomplete={directory.hasNextPage} error={directory.isError} retry={directory.retry} className="flex-1" />
          </div>
          <main id="main-content" className={cn(
            "min-h-0 min-w-0 flex-1 flex-col lg:flex",
            messagesHome ? "hidden" : "flex",
          )}>
            <ConnectionBanner />
            <Suspense fallback={<div aria-label="Loading workspace" role="status" className="p-5">
              <Skeleton className="h-12 w-48 rounded-xl" />
            </div>}>
              <Outlet />
            </Suspense>
          </main>
        </div>
        {!activeConversation && <MobileNavigation unread={unread} />}
      </div>
    </TooltipProvider>
  )
}
