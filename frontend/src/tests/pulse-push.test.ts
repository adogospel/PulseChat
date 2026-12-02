import { readFileSync } from "node:fs"
import { runInNewContext } from "node:vm"
import { describe, expect, it, vi } from "vitest"

const origin = "https://pulsechat.example"
const chat = "/chat/123e4567-e89b-12d3-a456-426614174000"
const tag = "A".repeat(32)
const source = readFileSync("public/pulse-push-sw.js", "utf8")

type WorkerEvent = {
  data?: { json: () => unknown }
  notification?: { data: unknown; close: () => void }
  waitUntil: (promise: Promise<unknown>) => void
}

function install(clients: object[] = []) {
  const listeners = new Map<string, (event: WorkerEvent) => void>()
  const notify = vi.fn(async () => {})
  const open = vi.fn(async () => {})
  runInNewContext(source, {
    URL,
    self: {
      navigator: { language: "fr-FR" },
      location: { origin },
      registration: { showNotification: notify },
      clients: { matchAll: async () => clients, openWindow: open },
      addEventListener: (name: string, handler: (event: WorkerEvent) => void) => listeners.set(name, handler),
    },
  })
  async function dispatch(name: string, event: Omit<WorkerEvent, "waitUntil">) {
    let task: Promise<unknown> | undefined
    listeners.get(name)?.({ ...event, waitUntil: (promise) => { task = promise } })
    await task
  }
  return { notify, open, dispatch }
}

describe("PulsePush worker", () => {
  it("shows localized and generic text without copying content from a Push payload", async () => {
    const worker = install()
    await worker.dispatch("push", { data: { json: () => ({ kind: "message", path: chat, tag, body: "Private message" }) } })
    expect(worker.notify).toHaveBeenCalledWith("PulseChat", {
      body: "Vous avez un nouveau message.", icon: "/icons/pulsechat-192.png",
      tag, data: { kind: "message", path: chat },
    })
  })

  it.each(["https://other.example/chat/123", "//other.example", "/admin", "/chat/../settings", chat + "?private=1"])(
    "rejects untrusted Push and click targets %s",
    async (path) => {
      const worker = install()
      const data = { kind: "message", path, tag }
      await worker.dispatch("push", { data: { json: () => data } })
      await worker.dispatch("notificationclick", { notification: { data, close: vi.fn() } })
      expect(worker.notify).not.toHaveBeenCalled()
      expect(worker.open).not.toHaveBeenCalled()
    },
  )

  it("reuses a workspace window and avoids navigating the staff console", async () => {
    const focus = vi.fn(async () => {})
    const navigate = vi.fn(async () => ({ focus }))
    const admin = vi.fn()
    const worker = install([
      { url: origin + "/admin", navigate: admin },
      { url: origin + "/contacts", navigate },
    ])
    await worker.dispatch("notificationclick", { notification: { data: { kind: "message", path: chat }, close: vi.fn() } })
    expect(navigate).toHaveBeenCalledWith(origin + chat)
    expect(focus).toHaveBeenCalledOnce()
    expect(admin).not.toHaveBeenCalled()
    expect(worker.open).not.toHaveBeenCalled()
  })
})
