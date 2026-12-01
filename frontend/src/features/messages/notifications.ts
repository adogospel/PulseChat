import type { Message } from "@/types/message.types"

const listeners = new Set<(message: Message) => void>()

export function publishIncomingMessage(message: Message) {
  for (const listener of listeners) listener(message)
}

export function subscribeIncomingMessage(listener: (message: Message) => void) {
  listeners.add(listener)
  return () => { listeners.delete(listener) }
}
