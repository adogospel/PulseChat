import { CheckCheck, MessageCircle, Zap } from "lucide-react"
import { Link, Outlet } from "react-router-dom"

import { Brand } from "@/components/common/Brand"

export function AuthLayout() {
  return (
    <main className="mx-auto grid min-h-dvh max-w-[96rem] lg:grid-cols-[1fr_1.05fr] lg:p-5">
      <aside className="auth-brand hidden min-h-[calc(100dvh-2.5rem)] flex-col overflow-hidden rounded-3xl border border-white/10 p-10 lg:flex xl:p-14">
        <Brand />
        <div className="relative mx-auto my-auto grid w-full max-w-[29rem] gap-10 py-12">
          <div>
            <p className="max-w-md text-5xl leading-[1.03] font-semibold tracking-[-0.06em] xl:text-6xl">
              Every conversation <span className="text-indigo-300">matters.</span>
            </p>
          </div>
          <div className="auth-art relative aspect-[1.6] rounded-2xl border border-white/10" aria-hidden="true">
            <div className="auth-bubble absolute top-[17%] left-[9%] flex w-[58%] items-center gap-3 rounded-xl rounded-bl-sm px-4 py-3">
              <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-indigo-500/20 text-indigo-300">
                <MessageCircle size={16} />
              </span>
              <span className="grid w-full gap-2">
                <span className="h-1.5 w-full rounded bg-indigo-200/30" />
                <span className="h-1.5 w-2/3 rounded bg-indigo-200/15" />
              </span>
            </div>
            <div className="auth-bubble absolute top-[50%] right-[9%] flex w-[54%] items-center gap-3 rounded-xl rounded-br-sm px-4 py-3">
              <span className="grid w-full gap-2">
                <span className="h-1.5 w-full rounded bg-indigo-200/40" />
                <span className="h-1.5 w-2/3 rounded bg-indigo-200/15" />
              </span>
              <CheckCheck size={16} className="shrink-0 text-indigo-300" />
            </div>
            <Zap size={20} className="absolute bottom-[10%] left-[12%] text-indigo-300/70" />
          </div>
        </div>
      </aside>
      <section className="grid items-center px-6 py-9 sm:px-10 lg:px-12 lg:py-12">
        <div className="mx-auto w-full max-w-[26rem]">
          <div className="mb-9 lg:hidden">
            <Brand />
            <p className="mt-3 text-sm text-muted-foreground">Every conversation matters.</p>
          </div>
          <Outlet />
          <nav aria-label="Policies" className="mt-6 flex flex-wrap gap-3 text-sm text-indigo-300">
            <Link to="/privacy">Privacy</Link><Link to="/terms">Terms</Link><Link to="/community">Community guidelines</Link><Link to="/support">Contact</Link>
          </nav>
        </div>
      </section>
    </main>
  )
}
