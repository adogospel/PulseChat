import { Download } from "lucide-react"
import { useState } from "react"

import { Button } from "@/components/ui/button"
import { useInstallPWA } from "@/hooks/useInstallPWA"

export function InstallPrompt() {
  const { installed, canInstall, manual, install } = useInstallPWA()
  const [showInstructions, setShowInstructions] = useState(false)
  const [failed, setFailed] = useState(false)
  if (installed || (!canInstall && !manual && !failed)) return null

  return (
    <section aria-labelledby="install-heading" className="grid gap-3 rounded-2xl border border-border bg-card p-4 sm:p-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 id="install-heading" className="text-sm font-semibold">Install PulseChat</h3>
          <p className="mt-1 text-xs text-muted-foreground">Open your conversations from its own app window.</p>
        </div>
        {canInstall
          ? <Button className="chat-secondary" onClick={() => void install().catch(() => setFailed(true))}><Download aria-hidden="true" /> Install</Button>
          : manual && <Button variant="outline" aria-expanded={showInstructions} onClick={() => setShowInstructions((value) => !value)}>
            {showInstructions ? "Hide instructions" : "Installation instructions"}
          </Button>}
      </div>
      {showInstructions && <p className="text-sm text-muted-foreground">
        {manual === "ios"
          ? <>Open PulseChat in Safari. Tap <strong>Share</strong>, then <strong>Add to Home Screen</strong> and choose <strong>Add</strong>.</>
          : <>In Safari, open <strong>File</strong>, then choose <strong>Add to Dock</strong>.</>}
      </p>}
      {failed && <p role="alert" className="text-sm text-muted-foreground">The browser couldn’t open its install dialog. Use the browser’s install menu if available.</p>}
    </section>
  )
}
