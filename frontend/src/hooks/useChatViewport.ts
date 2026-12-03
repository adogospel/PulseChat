import { useLayoutEffect, type RefObject } from "react"

const KEYBOARD_MIN_HEIGHT = 100
const FIELD_CLEARANCE = 12
const editableInput = 'textarea:not([readonly]), input:not([readonly]):is([type="text"], [type="search"], [type="email"], [type="password"], [type="tel"], [type="url"], [type="number"], :not([type])), [contenteditable="true"]'

export function useChatViewport(shell: RefObject<HTMLDivElement | null>) {
  useLayoutEffect(() => {
    const element = shell.current
    const viewport = window.visualViewport
    if (!element || !viewport) return

    const mobile = window.matchMedia("(width < 1024px)")
    const root = document.documentElement
    let width = window.innerWidth
    let fullHeight = Math.max(window.innerHeight, viewport.height)
    let keyboardOpen = false
    let frame = 0

    function reset() {
      element?.removeAttribute("data-keyboard-open")
      root.style.removeProperty("--chat-viewport-height")
      root.style.removeProperty("--chat-viewport-top")
    }

    function update() {
      if (!element || !viewport) return
      if (width !== window.innerWidth) {
        width = window.innerWidth
        fullHeight = Math.max(window.innerHeight, viewport.height)
        keyboardOpen = false
      }
      if (!mobile.matches || Math.abs(viewport.scale - 1) > 0.01) {
        reset()
        return
      }

      const height = viewport.height
      const focused = document.activeElement
      const editing = focused instanceof HTMLElement && element.contains(focused) && focused.matches(editableInput)
      const lostHeight = Math.max(fullHeight, window.innerHeight) - height
      keyboardOpen = (editing || keyboardOpen) && lostHeight >= KEYBOARD_MIN_HEIGHT
      if (!keyboardOpen && !editing) fullHeight = Math.max(window.innerHeight, height)

      root.style.setProperty("--chat-viewport-height", `${height}px`)
      root.style.setProperty("--chat-viewport-top", `${Math.max(0, viewport.offsetTop)}px`)
      element.toggleAttribute("data-keyboard-open", keyboardOpen)

      if (!keyboardOpen || !editing) return
      const panel = focused.closest<HTMLElement>("[data-keep-field-visible]")
      if (!panel) return
      const field = focused.getBoundingClientRect()
      const bounds = panel.getBoundingClientRect()
      if (field.bottom > bounds.bottom - FIELD_CLEARANCE) {
        panel.scrollTop += field.bottom - bounds.bottom + FIELD_CLEARANCE
      } else if (field.top < bounds.top + FIELD_CLEARANCE) {
        panel.scrollTop += field.top - bounds.top - FIELD_CLEARANCE
      }
    }

    function scheduleUpdate() {
      cancelAnimationFrame(frame)
      frame = requestAnimationFrame(update)
    }

    update()
    viewport.addEventListener("resize", scheduleUpdate)
    viewport.addEventListener("scroll", scheduleUpdate)
    window.addEventListener("resize", scheduleUpdate)
    element.addEventListener("focusin", scheduleUpdate)
    element.addEventListener("focusout", scheduleUpdate)
    return () => {
      cancelAnimationFrame(frame)
      viewport.removeEventListener("resize", scheduleUpdate)
      viewport.removeEventListener("scroll", scheduleUpdate)
      window.removeEventListener("resize", scheduleUpdate)
      element.removeEventListener("focusin", scheduleUpdate)
      element.removeEventListener("focusout", scheduleUpdate)
      reset()
    }
  }, [shell])
}
