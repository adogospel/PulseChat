import { WifiOff } from "lucide-react"

import { Brand } from "@/components/common/Brand"
import { Button } from "@/components/ui/button"

export function OfflineScreen({ online, onRetry }: { online: boolean; onRetry: () => void }) {
  return (
    <main className="grid min-h-dvh place-items-center bg-[#09090b] px-6 py-10">
      <div className="grid w-full max-w-sm gap-5 rounded-3xl border border-white/10 bg-[#111114] p-7 sm:p-9">
        <Brand />
        <div className="grid size-12 place-items-center rounded-xl border border-indigo-400/25 bg-indigo-500/15 text-indigo-200">
          <WifiOff aria-hidden="true" className="size-5" />
        </div>
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">{online ? "Connection unavailable" : "You’re offline"}</h1>
          <p className="mt-2 text-sm leading-relaxed text-zinc-400">Reconnect to restore your session and open your messages.</p>
        </div>
        <Button className="chat-primary justify-self-start" onClick={onRetry}>Try again</Button>
      </div>
    </main>
  )
}
