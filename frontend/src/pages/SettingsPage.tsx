import { Bell, LogOut, UserRound } from "lucide-react"
import { useState, type FormEvent } from "react"
import { toast } from "sonner"

import { UserAvatar } from "@/components/common/UserAvatar"
import { InstallPrompt } from "@/components/pwa/InstallPrompt"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Switch } from "@/components/ui/switch"
import { Textarea } from "@/components/ui/textarea"
import { DataRequests } from "@/features/profile/DataRequests"
import { IdentitySettings } from "@/features/profile/IdentitySettings"
import { PushSettingsPanel } from "@/features/profile/PushSettingsPanel"
import { PrivacyPanel } from "@/features/safety/PrivacyPanel"
import { logout } from "@/services/auth.service"
import { updateProfile } from "@/services/user.service"
import { useAuthStore } from "@/stores/auth.store"
import { notificationsEnabled, useUiStore } from "@/stores/ui.store"
import type { PublicUser } from "@/types/user.types"

function ProfileForm({ user }: { user: PublicUser }) {
  const [name, setName] = useState(user.display_name)
  const [bio, setBio] = useState(user.bio ?? "")
  const [saving, setSaving] = useState(false)
  const [signingOut, setSigningOut] = useState(false)
  const [error, setError] = useState("")
  const localPreference = useUiStore((state) => state.notifications[user.id])
  const enabled = localPreference ?? notificationsEnabled(user.id)
  const nameLength = Array.from(name.trim()).length
  const bioLength = Array.from(bio.trim()).length
  const dirty = name.trim() !== user.display_name || (bio.trim() || null) !== user.bio

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!dirty || nameLength < 2 || nameLength > 80 || bioLength > 160) return
    const version = useAuthStore.getState().version
    setSaving(true)
    setError("")
    try {
      const updated = await updateProfile({ display_name: name.trim(), bio: bio.trim() || null })
      if (version !== useAuthStore.getState().version) return
      useAuthStore.getState().setUser(updated)
      setName(updated.display_name)
      setBio(updated.bio ?? "")
      toast.success("Profile saved")
    } catch {
      setError("Couldn't save your profile. Check the fields and try again.")
    } finally {
      setSaving(false)
    }
  }

  async function signOut() {
    setSigningOut(true)
    try {
      await logout()
    } catch {
      toast.error("Couldn't sign out. Please try again.")
      setSigningOut(false)
    }
  }

  return (
    <div className="mx-auto grid w-full max-w-3xl gap-7 px-4 pt-6 pb-8 sm:px-8 sm:pt-10">
      <header className="flex items-center gap-3.5">
        <span aria-hidden="true" className="grid size-12 shrink-0 place-items-center rounded-2xl border border-indigo-400/20 bg-indigo-500/15 text-indigo-200">
          <UserRound className="size-5" />
        </span>
        <div className="min-w-0">
          <h2 id="settings-title" className="text-[1.8rem] leading-tight font-semibold tracking-[-0.045em]">Profile</h2>
          <p className="text-sm text-zinc-400">Manage your account and notifications.</p>
        </div>
      </header>
      <form onSubmit={(event) => void save(event)} className="grid gap-5 rounded-2xl border border-white/[0.085] bg-[#111114] p-4 sm:p-6">
        <div className="flex min-w-0 items-center gap-3 border-b border-white/[0.08] pb-4">
          <UserAvatar name={user.display_name} identity={user.id} className="size-14 text-base" />
          <div className="min-w-0">
            <h3 className="truncate font-semibold">{user.display_name}</h3>
            <p className="truncate text-xs text-zinc-400">@{user.username}</p>
          </div>
        </div>
        <dl className="grid gap-4 sm:grid-cols-2">
          <div className="min-w-0"><dt className="text-xs text-zinc-400">Username</dt><dd className="mt-1 text-sm [overflow-wrap:anywhere]">@{user.username}</dd></div>
          {user.email
            ? <div className="min-w-0"><dt className="text-xs text-zinc-400">Email</dt><dd className="mt-1 text-sm [overflow-wrap:anywhere]">{user.email}</dd></div>
            : <div><dt className="text-xs text-zinc-400">Account</dt><dd className="mt-1 text-sm">Pseudonymous identity</dd></div>}
        </dl>
        <div className="grid gap-2">
          <Label htmlFor="profile-name">Display name</Label>
          <Input id="profile-name" value={name} onChange={(event) => setName(event.target.value)}
            autoComplete="nickname" maxLength={160} className="h-11 rounded-xl border-white/10 bg-[#18181b]"
            aria-describedby={nameLength < 2 || nameLength > 80 ? "profile-name-limit" : undefined}
            aria-invalid={nameLength < 2 || nameLength > 80} />
          {(nameLength < 2 || nameLength > 80) && <p id="profile-name-limit" className="text-xs text-rose-300">Use between 2 and 80 characters.</p>}
        </div>
        <div className="grid gap-2">
          <Label htmlFor="profile-bio">Bio</Label>
          <Textarea id="profile-bio" value={bio} onChange={(event) => setBio(event.target.value)} rows={3}
            maxLength={320} aria-describedby="profile-bio-limit" aria-invalid={bioLength > 160}
            placeholder="A little about you" className="rounded-xl border-white/10 bg-[#18181b] text-base" />
          <p id="profile-bio-limit" className={bioLength > 160 ? "text-xs text-rose-300" : "text-xs text-zinc-400"}>{bioLength}/160 characters</p>
        </div>
        {error && <p role="alert" className="text-sm text-rose-300">{error}</p>}
        <Button type="submit" disabled={!dirty || saving || nameLength < 2 || nameLength > 80 || bioLength > 160}
          className="chat-primary justify-self-start">{saving ? "Saving…" : "Save changes"}</Button>
      </form>
      <section aria-labelledby="profile-notifications" className="flex items-center gap-3 rounded-2xl border border-white/[0.085] bg-[#111114] p-4 sm:p-5">
        <Bell aria-hidden="true" className="hidden size-5 shrink-0 text-zinc-400 sm:block" />
        <div className="min-w-0 flex-1">
          <h3 id="profile-notifications" className="text-sm font-semibold">In-app notifications</h3>
          <p id="profile-notification-description" className="mt-1 text-xs leading-relaxed text-zinc-400">Show an alert when a message arrives in another conversation.</p>
        </div>
        <Switch checked={enabled} aria-labelledby="profile-notifications" aria-describedby="profile-notification-description"
          onCheckedChange={(checked) => useUiStore.getState().setNotifications(user.id, checked)} />
      </section>
      <IdentitySettings user={user} />
      <PushSettingsPanel />
      <PrivacyPanel />
      <DataRequests key={user.id} />
      <InstallPrompt />
      {!user.email && <p className="text-sm text-zinc-400">Keep your PulseRecovery key before signing out.</p>}
      <Button variant="outline" disabled={signingOut} onClick={() => void signOut()}
        className="min-h-11 justify-self-start rounded-xl border-rose-400/25 px-4 text-rose-200 hover:bg-rose-500/15">
        <LogOut aria-hidden="true" /> {signingOut ? "Signing out…" : "Sign out"}
      </Button>
    </div>
  )
}

export function SettingsPage() {
  const user = useAuthStore((state) => state.user)
  if (!user) return null
  return <section aria-labelledby="settings-title" className="chat-scroll min-h-0 flex-1 overflow-y-auto">
    <ProfileForm key={user.id} user={user} />
  </section>
}
