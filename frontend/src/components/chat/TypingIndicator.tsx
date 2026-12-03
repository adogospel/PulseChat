import { usePresenceStore } from "@/stores/presence.store"

export function TypingIndicator({ conversationId, name }: { conversationId: string; name: string }) {
  const typing = usePresenceStore((state) => state.typing[conversationId])
  return (
    <div role="status" className="flex min-h-6 items-center gap-2 px-1 text-xs text-muted-foreground">
      {typing && <>
        <span aria-hidden="true" className="flex shrink-0 items-center gap-1 text-brand">
          <span className="size-1 rounded-full bg-current motion-safe:animate-pulse" />
          <span className="size-1 rounded-full bg-current motion-safe:animate-pulse [animation-delay:150ms]" />
          <span className="size-1 rounded-full bg-current motion-safe:animate-pulse [animation-delay:300ms]" />
        </span>
        <span className="truncate">{name} is typing…</span>
      </>}
    </div>
  )
}
