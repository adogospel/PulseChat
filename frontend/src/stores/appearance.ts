import { useSyncExternalStore } from "react"

export type Appearance = "light" | "dark" | "system"
export type Language = "en" | "fr"

function read(key: string) {
  try { return window.localStorage.getItem(key) } catch { return null }
}

function write(key: string, value: string) {
  try { window.localStorage.setItem(key, value) } catch { /* The preference still applies in this tab. */ }
}

const storedAppearance = read("pulsechat-appearance")
const storedLanguage = read("pulsechat-language")
const system = typeof window === "undefined" ? undefined : window.matchMedia?.("(prefers-color-scheme: dark)")
const listeners = new Set<() => void>()
let appearance: Appearance = storedAppearance === "dark" || storedAppearance === "system" ? storedAppearance : "light"
let language: Language = storedLanguage === "fr" || storedLanguage === "en"
  ? storedLanguage
  : typeof navigator !== "undefined" && navigator.language.startsWith("fr") ? "fr" : "en"

function mode() {
  return appearance === "dark" || (appearance === "system" && system?.matches) ? "dark" : "light"
}

export function applyAppearance() {
  const resolved = mode()
  document.documentElement.classList.toggle("dark", resolved === "dark")
  document.querySelector('meta[name="theme-color"]')?.setAttribute("content", resolved === "dark" ? "#111a1b" : "#f7f8f6")
}

function update() {
  applyAppearance()
  for (const listener of listeners) listener()
}

system?.addEventListener?.("change", update)

function subscribe(listener: () => void) {
  listeners.add(listener)
  return () => { listeners.delete(listener) }
}

export function useAppearance() {
  return useSyncExternalStore(subscribe, () => appearance)
}

export function useColorMode() {
  return useSyncExternalStore(subscribe, mode)
}

export function useLanguage() {
  return useSyncExternalStore(subscribe, () => language)
}

export function setAppearance(value: Appearance) {
  appearance = value
  write("pulsechat-appearance", value)
  update()
}

export function setLanguage(value: Language) {
  language = value
  write("pulsechat-language", value)
  update()
}
