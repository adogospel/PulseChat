import { useState } from "react"

import { Button } from "@/components/ui/button"

export function SaveRecoveryKey({ recoveryKey, onDone }: { recoveryKey: string; onDone: () => void }) {
  const [feedback, setFeedback] = useState("")

  async function copy() {
    try {
      await navigator.clipboard.writeText(recoveryKey)
      setFeedback("Copied. Paste it somewhere private.")
    } catch {
      setFeedback("Select the key to copy it, or use Download.")
    }
  }

  function download() {
    const file = URL.createObjectURL(new Blob([recoveryKey + "\n"], { type: "text/plain" }))
    const link = document.createElement("a")
    link.href = file
    link.download = "pulsechat-recovery-key.txt"
    link.click()
    setTimeout(() => URL.revokeObjectURL(file), 1000)
    setFeedback("Keep the downloaded file somewhere private.")
  }

  return (
    <div className="grid gap-4">
      <p className="text-sm text-muted-foreground">Save this key somewhere private. It can restore your identity on another device. If you lose the key and all your sessions, you may lose access to your identity.</p>
      <textarea readOnly value={recoveryKey} rows={2} aria-label="Recovery key"
        autoComplete="off" spellCheck={false} onFocus={(event) => event.currentTarget.select()}
        className="w-full resize-none rounded-lg border border-border bg-muted p-3 font-mono text-sm [overflow-wrap:anywhere]" />
      <div className="flex flex-wrap gap-2">
        <Button variant="outline" onClick={() => void copy()}>Copy key</Button>
        <Button variant="outline" onClick={download}>Download key</Button>
      </div>
      {feedback && <p role="status" className="text-sm text-muted-foreground">{feedback}</p>}
      <Button className="chat-primary" onClick={onDone}>I’ve saved my key</Button>
    </div>
  )
}
