/* global self */
(() => {
  const messages = {
    message: ["You have a new message.", "Vous avez un nouveau message."],
    request: ["You have a conversation request.", "Vous avez une demande de conversation."],
    accepted: ["A conversation request was accepted.", "Une demande de conversation a été acceptée."],
    expiry: ["A conversation is ending soon.", "Une conversation arrive bientôt à échéance."],
    security: ["Review recent activity in your profile.", "Consultez l’activité récente dans votre profil."],
  }
  const chat = /^\/chat\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/

  function destination(kind, path) {
    if (typeof path !== "string") return null
    if (kind === "request" && path === "/contacts") return path
    if (kind === "security" && path === "/settings") return path
    if (["message", "accepted", "expiry"].includes(kind) && chat.test(path)) return path
    return null
  }

  self.addEventListener("push", (event) => {
    let data
    try {
      data = event.data?.json()
    } catch {
      return
    }
    if (!data || !Object.hasOwn(messages, data.kind)) return
    const path = destination(data.kind, data.path)
    if (!path || typeof data.tag !== "string" || !/^[A-Za-z0-9_-]{32}$/.test(data.tag)) return
    const french = self.navigator.language.toLowerCase().startsWith("fr")
    event.waitUntil(self.registration.showNotification("PulseChat", {
      body: messages[data.kind][french ? 1 : 0],
      icon: "/icons/pulsechat-192.png",
      tag: data.tag,
      data: { kind: data.kind, path },
    }))
  })

  self.addEventListener("notificationclick", (event) => {
    event.notification.close()
    const data = event.notification.data
    const path = data && destination(data.kind, data.path)
    if (!path) return
    event.waitUntil((async () => {
      const target = new URL(path, self.location.origin).href
      const windows = await self.clients.matchAll({ type: "window", includeUncontrolled: true })
      const workspace = windows.filter((client) => {
        const url = new URL(client.url)
        return url.origin === self.location.origin
          && (chat.test(url.pathname) || ["/chat", "/settings", "/contacts"].includes(url.pathname))
      })
      const exact = workspace.find((client) => client.url === target)
      if (exact) {
        await exact.focus()
        return
      }
      if (workspace[0]) {
        const moved = await workspace[0].navigate(target).catch(() => null)
        if (moved) {
          await moved.focus()
          return
        }
      }
      await self.clients.openWindow(target)
    })())
  })
})()
