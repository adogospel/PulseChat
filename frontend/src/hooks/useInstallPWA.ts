import { useEffect, useSyncExternalStore } from "react"

interface BrowserInstallEvent extends Event {
  prompt: () => Promise<unknown>
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>
}

interface InstallState {
  prompt: BrowserInstallEvent | null
  installed: boolean
}

let state: InstallState = { prompt: null, installed: false }
const listeners = new Set<() => void>()

function setState(value: InstallState) {
  state = value
  for (const listener of listeners) listener()
}

function subscribe(listener: () => void) {
  listeners.add(listener)
  return () => { listeners.delete(listener) }
}

function standalone() {
  return window.matchMedia("(display-mode: standalone)").matches
    || (navigator as Navigator & { standalone?: boolean }).standalone === true
}

export function useInstallEvents() {
  useEffect(() => {
    if (!import.meta.env.PROD || !window.isSecureContext) return
    const media = window.matchMedia("(display-mode: standalone)")
    function capture(event: Event) {
      if (standalone() || state.installed) return
      event.preventDefault()
      setState({ prompt: event as BrowserInstallEvent, installed: false })
    }
    function installed() {
      setState({ prompt: null, installed: true })
    }
    function modeChanged() {
      if (standalone()) installed()
    }
    modeChanged()
    window.addEventListener("beforeinstallprompt", capture)
    window.addEventListener("appinstalled", installed)
    media.addEventListener?.("change", modeChanged)
    return () => {
      window.removeEventListener("beforeinstallprompt", capture)
      window.removeEventListener("appinstalled", installed)
      media.removeEventListener?.("change", modeChanged)
    }
  }, [])
}

export function useInstallPWA() {
  const current = useSyncExternalStore(subscribe, () => state)
  const appleMobile = /iPhone|iPad|iPod/.test(navigator.userAgent)
    || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1)
  const desktopSafari = /Safari\//.test(navigator.userAgent) && !/Chrome|Chromium|Edg|Android/.test(navigator.userAgent)
  return {
    installed: current.installed,
    canInstall: current.prompt !== null,
    manual: import.meta.env.PROD && window.isSecureContext
      ? appleMobile ? "ios" : desktopSafari ? "mac" : null
      : null,
    async install() {
      const prompt = state.prompt
      if (!prompt) return
      setState({ ...state, prompt: null })
      await prompt.prompt()
      if ((await prompt.userChoice).outcome === "accepted") {
        setState({ prompt: null, installed: true })
      }
    },
  }
}
