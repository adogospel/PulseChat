import { Copy, Download, QrCode, Share2 } from "lucide-react"
import { useEffect, useState } from "react"

import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { queryClient } from "@/app/query-client"
import { pushSettingsKey, recordProductActivity, type PushSettings } from "@/services/push.service"

function recordShare() {
  if (queryClient.getQueryData<PushSettings>(pushSettingsKey)?.preferences.analytics) {
    void recordProductActivity("share").catch(() => {})
  }
}

export function ShareLink({ url, title }: { url: string; title: string }) {
  const [showQr, setShowQr] = useState(false)
  const [feedback, setFeedback] = useState("")

  async function copy() {
    try {
      await navigator.clipboard.writeText(url)
      setFeedback("Link copied.")
      recordShare()
    } catch {
      setFeedback("Select the link to copy it manually.")
    }
  }

  async function share() {
    if (navigator.share && (!navigator.canShare || navigator.canShare({ title, url }))) {
      try {
        await navigator.share({ title, url })
        recordShare()
        return
      } catch (error) {
        if (error instanceof Error && error.name === "AbortError") return
      }
    }
    await copy()
  }

  return <div className="grid gap-3">
    <Input aria-label={title + " URL"} readOnly value={url} onFocus={(event) => event.currentTarget.select()} />
    <div className="flex flex-wrap gap-2">
      <Button type="button" size="sm" variant="outline" onClick={() => void copy()}><Copy aria-hidden="true" />Copy link</Button>
      <Button type="button" size="sm" variant="outline" onClick={() => void share()}><Share2 aria-hidden="true" />Share</Button>
      <Button type="button" size="sm" variant="outline" aria-expanded={showQr} onClick={() => setShowQr(!showQr)}>
        <QrCode aria-hidden="true" />{showQr ? "Hide QR" : "Show PulseQR"}
      </Button>
    </div>
    {showQr && <LinkQr url={url} title={title} />}
    {feedback && <p role="status" className="text-sm text-brand">{feedback}</p>}
  </div>
}

function LinkQr({ url, title }: { url: string; title: string }) {
  const [qr, setQr] = useState<string>()
  const [failed, setFailed] = useState(false)
  useEffect(() => {
    let active = true
    void import("./render-qr").then(({ renderPulseQr }) => renderPulseQr(url, document.createElement("canvas")))
      .then((png) => { if (active) setQr(png) })
      .catch(() => { if (active) setFailed(true) })
    return () => { active = false }
  }, [url])

  if (failed) return <p role="alert">Could not generate the QR image. You can still share the link.</p>
  if (!qr) return <p role="status">Generating PulseQR…</p>
  return <div className="grid justify-items-center gap-3 rounded-2xl border border-bubble-line bg-brand-soft p-4">
    <img src={qr} width={224} height={224} alt={title + " QR code"} className="h-auto max-w-full rounded-xl border border-border" />
    <a href={qr} download="pulsechat-qr.png" className="chat-secondary">
      <Download size={16} aria-hidden="true" />Download PNG
    </a>
  </div>
}
