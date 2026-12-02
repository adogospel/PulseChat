import { ArrowRight, Briefcase, Clock3, GraduationCap, Link2, MessageCircle, QrCode, Zap } from "lucide-react"
import { useState } from "react"
import { Link } from "react-router-dom"

import { InstallPrompt } from "@/components/pwa/InstallPrompt"
import { useAuthStore } from "@/stores/auth.store"

const copy = {
  en: {
    title: "Connect on your terms.",
    intro: "Chat without sharing your phone number or email. Pick a username, decide who can reach you, and give a conversation an end date when you need one.",
    start: "Choose a username", open: "Open PulseChat", demo: "See how it works",
    example: "See what your first chat can look like",
    steps: ["Choose a username", "Share a link or QR", "Start a conversation"],
    details: [
      "Use a public username. Save your recovery key to keep your identity when you switch devices.",
      "Share a reusable contact link, or create a private invitation that works once and expires.",
      "Review the request or invitation before you chat. Agree on a closing time if the conversation is temporary.",
    ],
    scenarios: [
      ["Study partners", "Coordinate a project without exchanging personal contact details."],
      ["Work and events", "Give a collaborator a link for a one-to-one follow-up."],
      ["One-off conversations", "Set a shared deadline when the chat only needs to last until the job is done."],
    ],
    privacy: "Privacy", terms: "Terms", support: "Support",
  },
  fr: {
    title: "Discutez à vos conditions.",
    intro: "Échangez sans donner votre numéro ni votre adresse e-mail. Choisissez un pseudo, décidez qui peut vous contacter et fixez une échéance lorsque la discussion est temporaire.",
    start: "Choisir un pseudo", open: "Ouvrir PulseChat", demo: "Voir comment ça marche",
    example: "Découvrez comment lancer une première discussion",
    steps: ["Choisir un pseudo", "Partager un lien ou un QR", "Ouvrir la conversation"],
    details: [
      "Choisissez un pseudo public. Gardez votre clé de récupération pour retrouver votre identité sur un autre appareil.",
      "Partagez un lien de contact réutilisable ou créez une invitation privée à usage unique avec une date d’expiration.",
      "Vérifiez la demande ou l’invitation avant de discuter. Convenez d’une échéance si l’échange est temporaire.",
    ],
    scenarios: [
      ["Études", "Coordonnez un projet sans échanger vos coordonnées personnelles."],
      ["Travail et événements", "Donnez à un contact un lien pour poursuivre un échange en tête-à-tête."],
      ["Échanges ponctuels", "Fixez une échéance commune quand la discussion peut se terminer une fois la tâche accomplie."],
    ],
    privacy: "Confidentialité", terms: "Conditions", support: "Assistance",
  },
}

const stepIcons = [Zap, QrCode, MessageCircle]
const scenarioIcons = [GraduationCap, Briefcase, Clock3]

export function LandingPage() {
  const [language, setLanguage] = useState<"en" | "fr">(() => navigator.language.startsWith("fr") ? "fr" : "en")
  const [step, setStep] = useState(0)
  const authenticated = useAuthStore((state) => state.status === "authenticated")
  const t = copy[language]
  const StepIcon = stepIcons[step]
  const entry = authenticated ? "/chat" : "/login"
  return <main lang={language} className="min-h-dvh bg-[#09090b] text-zinc-100">
    <header className="mx-auto flex max-w-6xl items-center justify-between px-5 py-5 sm:px-8">
      <Link to="/" className="flex items-center gap-2 text-lg font-semibold">
        <span aria-hidden="true" className="grid size-8 place-items-center rounded-lg bg-indigo-500/20 text-indigo-200"><MessageCircle size={18} /></span>
        PulseChat
      </Link>
      <div className="flex items-center gap-1 rounded-lg border border-white/10 p-1">
        {(["en", "fr"] as const).map((item) => <button key={item} type="button" aria-pressed={language === item}
          className="rounded-md px-2.5 py-2 text-xs font-semibold uppercase text-zinc-300 aria-pressed:bg-white/10 aria-pressed:text-white"
          aria-label={item === "en" ? "English" : "Français"} onClick={() => setLanguage(item)}>{item}</button>)}
      </div>
    </header>
    <section className="mx-auto grid max-w-6xl items-center gap-10 px-5 pt-12 pb-14 sm:px-8 lg:grid-cols-[1.05fr_0.95fr] lg:pt-24">
      <div>
        <h1 className="max-w-[13ch] text-5xl leading-[0.98] font-semibold tracking-[-0.065em] sm:text-7xl">{t.title}</h1>
        <p className="mt-5 max-w-[52ch] text-base leading-7 text-zinc-300 sm:text-lg">{t.intro}</p>
        <div className="mt-7 flex flex-wrap gap-3">
          <Link className="inline-flex min-h-11 items-center gap-2 rounded-lg bg-indigo-400 px-4 text-sm font-semibold text-zinc-950 hover:bg-indigo-300" to={entry}>
            {authenticated ? t.open : t.start}<ArrowRight size={17} aria-hidden="true" />
          </Link>
          <a href="#demo" className="inline-flex min-h-11 items-center rounded-lg border border-white/15 px-4 text-sm hover:bg-white/5">{t.demo}</a>
        </div>
      </div>
      <section id="demo" aria-labelledby="demo-title" className="scroll-mt-6 rounded-3xl border border-indigo-300/15 bg-[#13131c] p-5 shadow-2xl shadow-indigo-950/30 sm:p-7">
        <h2 id="demo-title" className="mb-4 text-lg font-semibold">{t.example}</h2>
        <div className="grid gap-2" role="group" aria-labelledby="demo-title">
          {t.steps.map((label, index) => {
            const Icon = stepIcons[index]
            return <button key={label} type="button" aria-pressed={step === index}
              className="flex min-h-11 items-center gap-3 rounded-xl border border-transparent px-3 text-left text-sm text-zinc-300 hover:bg-white/5 aria-pressed:border-indigo-400/20 aria-pressed:bg-indigo-500/15 aria-pressed:text-white"
              onClick={() => setStep(index)}><Icon size={17} aria-hidden="true" />{label}</button>
          })}
        </div>
        <div aria-live="polite" className="mt-4 flex min-h-24 gap-3 rounded-xl bg-black/25 p-4 text-sm leading-6 text-zinc-300">
          <StepIcon aria-hidden="true" className="mt-1 size-4 shrink-0 text-indigo-300" />{t.details[step]}
        </div>
        {step === 1 && authenticated && <Link to="/contacts" className="mt-4 inline-flex items-center gap-2 text-sm text-indigo-200 underline"><Link2 size={16} aria-hidden="true" />PulseLink &amp; PulseQR</Link>}
      </section>
    </section>
    <section className="mx-auto grid max-w-6xl gap-3 px-5 sm:grid-cols-3 sm:px-8" aria-label={language === "fr" ? "Cas d’usage" : "Use cases"}>
      {t.scenarios.map(([title, details], index) => {
        const Icon = scenarioIcons[index]
        return <article key={title} className="rounded-2xl border border-white/10 bg-[#111114] p-5">
          <Icon aria-hidden="true" className="mb-3 size-5 text-indigo-300" />
          <h2 className="font-semibold">{title}</h2>
          <p className="mt-1 text-sm leading-6 text-zinc-400">{details}</p>
        </article>
      })}
    </section>
    <div className="mx-auto mt-8 max-w-6xl px-5 sm:px-8"><InstallPrompt /></div>
    <footer className="mx-auto mt-10 flex max-w-6xl flex-wrap gap-5 border-t border-white/10 px-5 py-6 text-sm text-zinc-400 sm:px-8">
      <Link className="hover:underline" to="/privacy">{t.privacy}</Link>
      <Link className="hover:underline" to="/terms">{t.terms}</Link>
      <Link className="hover:underline" to="/support">{t.support}</Link>
    </footer>
  </main>
}
