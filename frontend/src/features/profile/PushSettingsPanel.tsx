import { useQuery, useQueryClient } from "@tanstack/react-query"
import { BellRing } from "lucide-react"
import { useState } from "react"

import { Button } from "@/components/ui/button"
import { Switch } from "@/components/ui/switch"
import { useInstallPWA } from "@/hooks/useInstallPWA"
import {
  disablePush, enablePush, pushSettings, pushSettingsKey, pushSupported,
  setPushPreferences, type PushPreferences, type PushSettings,
} from "@/services/push.service"
import { useAuthStore } from "@/stores/auth.store"

const types = [
  ["messages", "New messages"],
  ["requests", "Conversation requests and acceptances"],
  ["expiry", "Conversations ending soon"],
  ["security", "Security alerts"],
] as const

export function PushSettingsPanel() {
  const client = useQueryClient()
  const settings = useQuery({
    queryKey: pushSettingsKey, queryFn: ({ signal }) => pushSettings(signal), staleTime: 60_000,
  })
  const { installed, manual } = useInstallPWA()
  const supported = pushSupported()
  const needsHomeScreen = manual === "ios" && !installed
  const [permission, setPermission] = useState(() => supported ? Notification.permission : "default")
  const [busy, setBusy] = useState(false)
  const [feedback, setFeedback] = useState("")
  const [error, setError] = useState("")
  const data = settings.data

  async function toggle() {
    if (!data || busy) return
    const version = useAuthStore.getState().version
    setError("")
    setFeedback("")
    setBusy(true)
    try {
      if (data.subscribed) {
        await disablePush()
        setFeedback("Push notifications are off on this device.")
      } else if (data.public_key && supported && !needsHomeScreen) {
        const result = Notification.permission === "default"
          ? await Notification.requestPermission()
          : Notification.permission
        setPermission(result)
        if (result !== "granted" || version !== useAuthStore.getState().version) return
        await enablePush(data.public_key)
        setFeedback("Push notifications are on for this device.")
      }
    } catch {
      setError("Could not update this device. Check its browser settings and try again.")
    } finally {
      setBusy(false)
      if (version === useAuthStore.getState().version) void client.invalidateQueries({ queryKey: pushSettingsKey })
    }
  }

  async function change(key: keyof PushPreferences, checked: boolean) {
    if (!data || busy) return
    const version = useAuthStore.getState().version
    setBusy(true)
    setError("")
    try {
      const preferences = await setPushPreferences({ ...data.preferences, [key]: checked })
      if (version === useAuthStore.getState().version) {
        client.setQueryData<PushSettings>(pushSettingsKey, { ...data, preferences })
      }
    } catch {
      setError("Could not save your notification and privacy preferences.")
    } finally {
      setBusy(false)
    }
  }

  const canEnable = supported && !needsHomeScreen && permission !== "denied" && Boolean(data?.public_key)
  return <section aria-labelledby="pulse-push-title" className="grid gap-4 rounded-2xl border border-border bg-card p-4 sm:p-5">
    <div className="flex gap-3">
      <BellRing aria-hidden="true" className="size-5 shrink-0 text-brand" />
      <div>
        <h3 id="pulse-push-title" className="font-semibold">PulsePush</h3>
        <p className="mt-1 text-sm text-muted-foreground">Get alerts on this device even when PulseChat is closed, where supported. Alerts do not include names or message text.</p>
      </div>
    </div>
    {settings.isPending && <p role="status" className="text-sm text-muted-foreground">Loading preferences…</p>}
    {settings.isError && <Button variant="outline" className="justify-self-start" onClick={() => void settings.refetch()}>Retry loading preferences</Button>}
    {needsHomeScreen ? <p className="text-sm text-muted-foreground">In Safari, choose Share, then Add to Home Screen. Open PulseChat from its icon to enable notifications.</p>
      : !supported ? <p className="text-sm text-muted-foreground">Web Push is unavailable in this browser or connection.</p>
      : permission === "denied" ? <p className="text-sm text-muted-foreground">Notifications are blocked. You can change this in your browser or device settings.</p>
      : data && !data.public_key && <p className="text-sm text-muted-foreground">Web Push is unavailable on this server.</p>}
    {data && <>
      <Button variant="outline" className="min-h-10 justify-self-start" disabled={busy || (!data.subscribed && !canEnable)} onClick={() => void toggle()}>
        {data.subscribed ? "Disable on this device" : "Enable on this device"}
      </Button>
      <fieldset className="grid gap-3 border-t border-border pt-3">
        <legend className="pr-2 text-sm text-muted-foreground">Alerts across your devices</legend>
        {types.map(([key, label]) => <label key={key} className="flex min-h-9 items-center justify-between gap-4 text-sm">
          {label}
          <Switch aria-label={label} checked={data.preferences[key]} disabled={busy} onCheckedChange={(checked) => void change(key, checked)} />
        </label>)}
      </fieldset>
      <label className="flex items-center justify-between gap-4 border-t border-border pt-3 text-sm">
        <span>Contribute to adoption statistics<span className="mt-1 block text-xs text-muted-foreground">Your activity contributes to aggregate counts. You can remove it by switching this off.</span></span>
        <Switch aria-label="Contribute to adoption statistics" checked={data.preferences.analytics} disabled={busy} onCheckedChange={(checked) => void change("analytics", checked)} />
      </label>
    </>}
    {feedback && <p role="status" className="text-sm text-brand">{feedback}</p>}
    {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
  </section>
}
