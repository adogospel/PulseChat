import { useQuery } from "@tanstack/react-query"
import { useState } from "react"

import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog"
import { SaveRecoveryKey } from "@/features/auth/SaveRecoveryKey"
import { PulseLinkDialog } from "@/features/conversations/PulseLinkDialog"
import { authErrorMessage, listDevices, regenerateRecoveryKey, revokeDevices, rotatePulseId } from "@/services/auth.service"
import { useAuthStore } from "@/stores/auth.store"
import type { PublicUser } from "@/types/user.types"

type Action = { kind: "pulse" | "recovery" | "others" } | { kind: "device"; id: string }

const decisions = {
  pulse: ["Renew PulseID", "The old PulseID stops working immediately. Your conversations and PulseLinks stay available."],
  recovery: ["Generate a recovery key", "Save the new key now. It replaces any previous key and only appears on this screen."],
  others: ["Sign out other devices", "This device stays signed in. Other devices lose access immediately."],
  device: ["Sign out this device", "This device loses access immediately. This action does not remove any messages."],
}

export function IdentitySettings({ user }: { user: PublicUser }) {
  const [action, setAction] = useState<Action>()
  const [key, setKey] = useState("")
  const [error, setError] = useState("")
  const [feedback, setFeedback] = useState("")
  const [pending, setPending] = useState(false)
  const [showDevices, setShowDevices] = useState(false)
  const [showSharing, setShowSharing] = useState(false)
  const devices = useQuery({
    queryKey: ["identity-sessions", user.id],
    enabled: showDevices,
    queryFn: ({ signal }) => listDevices(signal),
  })

  async function share(useShareSheet: boolean) {
    try {
      if (useShareSheet && navigator.share) {
        await navigator.share({ text: user.pulse_id })
      } else {
        await navigator.clipboard.writeText(user.pulse_id)
        setFeedback("PulseID copied.")
      }
    } catch {
      setFeedback("You can select and copy the PulseID above.")
    }
  }

  async function apply() {
    if (!action || pending) return
    setPending(true)
    setError("")
    const version = useAuthStore.getState().version
    try {
      if (action.kind === "pulse") {
        const updated = await rotatePulseId()
        if (useAuthStore.getState().version === version) useAuthStore.getState().setUser(updated)
      } else if (action.kind === "recovery") {
        const value = await regenerateRecoveryKey()
        if (useAuthStore.getState().version === version) setKey(value)
      } else {
        await revokeDevices(action.kind === "device" ? action.id : undefined)
        await devices.refetch()
      }
      setAction(undefined)
    } catch (failure) {
      setError(authErrorMessage(failure))
    } finally {
      setPending(false)
    }
  }

  function confirm(next: Action) {
    setError("")
    setAction(next)
  }

  const section = "grid gap-3 rounded-2xl border border-border bg-card p-4 sm:p-5"
  return (
    <>
      <section className={section} aria-labelledby="pulse-id-heading">
        <h3 id="pulse-id-heading" className="font-semibold">PulseID</h3>
        <p className="text-sm text-muted-foreground">Share this code so someone can find you in Contacts.</p>
        <code className="select-all break-all rounded-lg bg-muted p-2.5 text-sm text-brand">{user.pulse_id}</code>
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" onClick={() => void share(false)}>Copy PulseID</Button>
          {"share" in navigator && <Button variant="outline" onClick={() => void share(true)}>Share</Button>}
          <Button variant="outline" onClick={() => setShowSharing(true)}>PulseLink &amp; PulseQR</Button>
          <Button variant="ghost" onClick={() => confirm({ kind: "pulse" })}>Renew PulseID</Button>
        </div>
        {feedback && <p role="status" className="text-sm text-muted-foreground">{feedback}</p>}
        {showSharing && <PulseLinkDialog onClose={() => setShowSharing(false)} />}
      </section>
      {user.email === null && <section className={section} aria-labelledby="pulse-recovery-heading">
        <h3 id="pulse-recovery-heading" className="font-semibold">PulseRecovery</h3>
        <p className="text-sm text-muted-foreground">Use a recovery key to keep access when you change devices.</p>
        <Button variant="outline" className="justify-self-start" onClick={() => confirm({ kind: "recovery" })}>Generate key</Button>
      </section>}
      <section className={section} aria-labelledby="sessions-heading">
        <h3 id="sessions-heading" className="font-semibold">Active sessions</h3>
        <Button variant="outline" className="justify-self-start" aria-expanded={showDevices}
          onClick={() => setShowDevices(!showDevices)}>{showDevices ? "Hide devices" : "Manage devices"}</Button>
        {showDevices && <>
          {devices.isPending && <p role="status" className="text-sm text-muted-foreground">Loading sessions…</p>}
          {devices.isError && <Button variant="ghost" onClick={() => void devices.refetch()}>Retry loading sessions</Button>}
          {devices.data && <ul className="grid gap-2">
            {devices.data.map((device) => <li key={device.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-muted p-3">
              <div>
                <p className="text-sm font-medium">{device.current ? "This device" : device.device_name ?? "Other device"}</p>
                <p className="text-xs text-muted-foreground">Last refreshed {new Date(device.last_refreshed_at).toLocaleString()}</p>
              </div>
              {!device.current && <Button variant="outline" onClick={() => confirm({ kind: "device", id: device.id })}>Sign out</Button>}
            </li>)}
          </ul>}
          {devices.data?.some((device) => !device.current) && <Button variant="outline" className="justify-self-start"
            onClick={() => confirm({ kind: "others" })}>Sign out all other devices</Button>}
        </>}
      </section>
      <Dialog open={Boolean(action) || Boolean(key)} onOpenChange={(open) => {
        if (!open && !pending && !key) setAction(undefined)
      }}>
        <DialogContent showCloseButton={false}>
          <DialogTitle>{key ? "Save your new recovery key" : action && decisions[action.kind][0]}</DialogTitle>
          {key ? <SaveRecoveryKey recoveryKey={key} onDone={() => setKey("")} /> : action && <>
            <p className="text-sm text-muted-foreground">{decisions[action.kind][1]}</p>
            {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
            <div className="flex flex-wrap gap-2">
              <Button variant="outline" disabled={pending} onClick={() => setAction(undefined)}>Cancel</Button>
              <Button className="chat-primary" disabled={pending} onClick={() => void apply()}>{pending ? "Working…" : "Confirm"}</Button>
            </div>
          </>}
        </DialogContent>
      </Dialog>
    </>
  )
}
