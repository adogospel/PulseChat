import { KeyRound, MessageSquare, QrCode } from "lucide-react"
import { Link, Outlet } from "react-router-dom"

import { Brand } from "@/components/common/Brand"

export function AuthLayout() {
  const steps = [
    { icon: MessageSquare, title: "Start with a username", detail: "Choose how people will recognize you in PulseChat." },
    { icon: QrCode, title: "Share when you’re ready", detail: "Send a contact link or QR to someone you want to talk to." },
    { icon: KeyRound, title: "Keep your identity", detail: "Save your recovery key to sign in from another device." },
  ]
  return (
    <main className="mx-auto grid min-h-dvh max-w-[90rem] lg:grid-cols-[1fr_1.05fr] lg:p-5">
      <aside className="hidden flex-col rounded-3xl border border-border bg-brand-soft p-10 lg:flex xl:p-14">
        <Link to="/" className="self-start rounded-lg"><Brand /></Link>
        <div className="mx-auto my-auto grid w-full max-w-[29rem] gap-8 py-10">
          <p className="max-w-[12ch] font-heading text-5xl leading-[1.04] font-bold tracking-[-0.055em] text-brand xl:text-6xl">Connect on your terms.</p>
          <ul className="grid divide-y divide-border">
            {steps.map(({ icon: Icon, title, detail }) => <li key={title} className="flex items-start gap-4 py-4">
              <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-card text-brand"><Icon size={18} aria-hidden="true" /></span>
              <div>
                <p className="font-heading font-bold">{title}</p>
                <p className="mt-1 text-sm leading-5 text-muted-foreground">{detail}</p>
              </div>
            </li>)}
          </ul>
        </div>
      </aside>
      <section className="grid items-center px-6 py-9 sm:px-10 lg:px-12 lg:py-12">
        <div className="mx-auto w-full max-w-[26rem]">
          <div className="mb-9 lg:hidden">
            <Link to="/" className="inline-flex rounded-lg"><Brand /></Link>
          </div>
          <Outlet />
          <nav aria-label="Policies" className="mt-6 flex flex-wrap gap-3 text-sm text-brand">
            <Link to="/privacy">Privacy</Link><Link to="/terms">Terms</Link><Link to="/community">Community guidelines</Link><Link to="/support">Contact</Link>
          </nav>
        </div>
      </section>
    </main>
  )
}
