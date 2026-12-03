import { Bell, ChevronRight, CircleHelp, LogOut, Monitor, Shield, UserRound } from "lucide-react"
import { useState, type FormEvent } from "react"
import { Link } from "react-router-dom"
import { toast } from "sonner"

import { UserAvatar } from "@/components/common/UserAvatar"
import { InstallPrompt } from "@/components/pwa/InstallPrompt"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog"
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
import { setAppearance, setLanguage, useAppearance, useLanguage, type Appearance } from "@/stores/appearance"
import { notificationsEnabled, useUiStore } from "@/stores/ui.store"
import type { PublicUser } from "@/types/user.types"

const sections = [
  { id: "identity", label: "My identity", icon: UserRound },
  { id: "privacy", label: "Privacy and security", icon: Shield },
  { id: "preferences", label: "Preferences", icon: Monitor },
  { id: "help", label: "Help", icon: CircleHelp },
] as const

function AppearanceSettings() {
  const appearance = useAppearance()
  const language = useLanguage()
  return <div className="grid divide-y divide-border rounded-2xl border bg-card px-4 sm:px-5">
    <div className="flex min-w-0 flex-wrap items-center justify-between gap-2 py-3">
      <label className="font-semibold" htmlFor="appearance-mode">Appearance</label>
      <select id="appearance-mode" className="min-h-11 rounded-lg border border-input bg-card px-3 text-base sm:text-sm"
        value={appearance} onChange={(event) => setAppearance(event.target.value as Appearance)}>
        <option value="light">Light</option><option value="dark">Dark</option><option value="system">Use device setting</option>
      </select>
    </div>
    <div className="flex min-w-0 flex-wrap items-center justify-between gap-2 py-3">
      <div>
        <label htmlFor="language-preference" className="block font-semibold">Welcome page language</label>
        <small id="language-preference-description" className="text-sm text-muted-foreground">Set the language for the public welcome page.</small>
      </div>
      <select id="language-preference" aria-describedby="language-preference-description" className="min-h-11 rounded-lg border border-input bg-card px-3 text-base sm:text-sm"
        value={language} onChange={(event) => setLanguage(event.target.value === "fr" ? "fr" : "en")}>
        <option value="en">English</option><option value="fr">Français</option>
      </select>
    </div>
  </div>
}

function ProfileForm({ user }: { user: PublicUser }) {
  const [name, setName] = useState(user.display_name)
  const [bio, setBio] = useState(user.bio ?? "")
  const [saving, setSaving] = useState(false)
  const [signingOut, setSigningOut] = useState(false)
  const [confirmSignOut, setConfirmSignOut] = useState(false)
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
        <span aria-hidden="true" className="grid size-12 shrink-0 place-items-center rounded-2xl border border-brand/30 bg-brand-soft text-brand">
          <UserRound className="size-5" />
        </span>
        <div className="min-w-0">
          <h2 id="settings-title" className="text-[1.8rem] leading-tight font-semibold tracking-[-0.045em]">Profile</h2>
          <p className="text-sm text-muted-foreground">Manage your account and notifications.</p>
        </div>
      </header>
      <nav aria-label="Profile sections" className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        {sections.map(({ id, label, icon: Icon }) => <a key={id} href={`#${id}`}
          className="flex min-h-11 items-center gap-2 rounded-xl border bg-card px-2.5 py-2 text-sm font-semibold hover:bg-brand-soft">
          <Icon aria-hidden="true" size={16} className="shrink-0 text-brand" />{label}
        </a>)}
      </nav>
      <section id="identity" aria-labelledby="identity-heading" className="grid scroll-mt-5 gap-3">
      <h2 id="identity-heading" className="text-lg font-bold">My identity</h2>
      <form onSubmit={(event) => void save(event)} className="grid gap-5 rounded-2xl border border-border bg-card p-4 sm:p-6">
        <div className="flex min-w-0 items-center gap-3 border-b border-border pb-4">
          <UserAvatar name={user.display_name} identity={user.id} className="size-14 text-base" />
          <div className="min-w-0">
            <h3 className="truncate font-semibold">{user.display_name}</h3>
            <p className="truncate text-xs text-muted-foreground">@{user.username}</p>
          </div>
        </div>
        <dl className="grid gap-4 sm:grid-cols-2">
          <div className="min-w-0"><dt className="text-xs text-muted-foreground">Username</dt><dd className="mt-1 text-sm [overflow-wrap:anywhere]">@{user.username}</dd></div>
          {user.email
            ? <div className="min-w-0"><dt className="text-xs text-muted-foreground">Email</dt><dd className="mt-1 text-sm [overflow-wrap:anywhere]">{user.email}</dd></div>
            : <div><dt className="text-xs text-muted-foreground">Account</dt><dd className="mt-1 text-sm">Pseudonymous identity</dd></div>}
        </dl>
        <div className="grid gap-2">
          <Label htmlFor="profile-name">Display name</Label>
          <Input id="profile-name" value={name} onChange={(event) => setName(event.target.value)}
            autoComplete="nickname" maxLength={160} className="h-11 rounded-xl border-border bg-card"
            aria-describedby={nameLength < 2 || nameLength > 80 ? "profile-name-limit" : undefined}
            aria-invalid={nameLength < 2 || nameLength > 80} />
          {(nameLength < 2 || nameLength > 80) && <p id="profile-name-limit" className="text-xs text-destructive">Use between 2 and 80 characters.</p>}
        </div>
        <div className="grid gap-2">
          <Label htmlFor="profile-bio">Bio</Label>
          <Textarea id="profile-bio" value={bio} onChange={(event) => setBio(event.target.value)} rows={3}
            maxLength={320} aria-describedby="profile-bio-limit" aria-invalid={bioLength > 160}
            placeholder="A little about you" className="rounded-xl border-border bg-card text-base" />
          <p id="profile-bio-limit" className={bioLength > 160 ? "text-xs text-destructive" : "text-xs text-muted-foreground"}>{bioLength}/160 characters</p>
        </div>
        {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
        <Button type="submit" disabled={!dirty || saving || nameLength < 2 || nameLength > 80 || bioLength > 160}
          className="chat-primary justify-self-start">{saving ? "Saving…" : "Save changes"}</Button>
      </form>
      <IdentitySettings user={user} />
      </section>
      <section id="privacy" aria-labelledby="privacy-settings-heading" className="grid scroll-mt-5 gap-3">
        <h2 id="privacy-settings-heading" className="text-lg font-bold">Privacy and security</h2>
        <PrivacyPanel />
        <DataRequests key={user.id} />
      </section>
      <section id="preferences" aria-labelledby="preferences-heading" className="grid scroll-mt-5 gap-3">
      <h2 id="preferences-heading" className="text-lg font-bold">Preferences</h2>
      <AppearanceSettings />
      <section aria-labelledby="profile-notifications" className="flex items-center gap-3 rounded-2xl border border-border bg-card p-4 sm:p-5">
        <Bell aria-hidden="true" className="hidden size-5 shrink-0 text-muted-foreground sm:block" />
        <div className="min-w-0 flex-1">
          <h3 id="profile-notifications" className="text-sm font-semibold">In-app notifications</h3>
          <p id="profile-notification-description" className="mt-1 text-xs leading-relaxed text-muted-foreground">Show an alert when a message arrives in another conversation.</p>
        </div>
        <Switch checked={enabled} aria-labelledby="profile-notifications" aria-describedby="profile-notification-description"
          onCheckedChange={(checked) => useUiStore.getState().setNotifications(user.id, checked)} />
      </section>
      <PushSettingsPanel />
      </section>
      <section id="help" aria-labelledby="help-heading" className="grid scroll-mt-5 gap-3">
      <h2 id="help-heading" className="text-lg font-bold">Help</h2>
      <Link to="/support" className="flex min-h-12 items-center justify-between gap-2 rounded-xl border bg-card px-4 py-2 text-sm font-semibold hover:bg-muted">
        Contact support <ChevronRight aria-hidden="true" size={17} />
      </Link>
      <InstallPrompt />
      </section>
      {!user.email && <p className="text-sm text-muted-foreground">Keep your PulseRecovery key before signing out.</p>}
      <Button variant="outline" disabled={signingOut} onClick={() => setConfirmSignOut(true)}
        className="min-h-11 justify-self-start rounded-xl border-destructive/30 px-4 text-destructive hover:bg-danger-soft">
        <LogOut aria-hidden="true" /> {signingOut ? "Signing out…" : "Sign out"}
      </Button>
      <Dialog open={confirmSignOut} onOpenChange={(open) => { if (!signingOut) setConfirmSignOut(open) }}>
        <DialogContent>
          <DialogTitle className="pr-10">Sign out of this device?</DialogTitle>
          <DialogDescription>{user.email ? "You can sign back in with your password." : "Keep your PulseRecovery key nearby. You’ll need it to recover this identity if you lose access to your active sessions."}</DialogDescription>
          <div className="flex flex-wrap justify-end gap-2">
            <Button variant="outline" disabled={signingOut} onClick={() => setConfirmSignOut(false)}>Stay signed in</Button>
            <Button variant="destructive" disabled={signingOut} onClick={() => void signOut()}>{signingOut ? "Signing out…" : "Sign out"}</Button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  )
}

export function SettingsPage() {
  const user = useAuthStore((state) => state.user)
  if (!user) return null
  return <section aria-labelledby="settings-title" data-keep-field-visible className="chat-scroll min-h-0 flex-1 overflow-y-auto">
    <ProfileForm key={user.id} user={user} />
  </section>
}
