import { ArrowUp, Smile, X } from "lucide-react"
import { lazy, Suspense, useLayoutEffect, useRef, useState, type FormEvent, type KeyboardEvent } from "react"

import { TypingIndicator } from "@/components/chat/TypingIndicator"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogTitle, DialogTrigger } from "@/components/ui/dialog"
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip"
import { shouldSendOnEnter } from "@/features/messages/presentation"
import { useTyping } from "@/hooks/useTyping"
import { sendMessage } from "@/services/websocket.service"
import { useChatStore } from "@/stores/chat.store"

const EmojiPicker = lazy(() => import("@/components/chat/EmojiPicker"))

export function MessageInput({ conversationId, peerName, userId }: { conversationId: string; peerName: string; userId: string }) {
  const text = useChatStore((state) => state.composers[conversationId] ?? "")
  const reply = useChatStore((state) => state.replies[conversationId])
  const setText = (value: string) => useChatStore.getState().setComposer(conversationId, value)
  const field = useRef<HTMLTextAreaElement>(null)
  const composing = useRef(false)
  const selection = useRef<[number, number]>([0, 0])
  const [showEmoji, setShowEmoji] = useState(false)
  const focusComposer = useRef(false)
  const typing = useTyping(conversationId)
  const length = Array.from(text).length
  const invalid = length > 4000 || text.includes("\0")

  useLayoutEffect(() => {
    const textarea = field.current
    if (!textarea) return
    textarea.style.height = "0"
    textarea.style.height = `${Math.max(42, Math.min(144, textarea.scrollHeight))}px`
  }, [text])

  useLayoutEffect(() => {
    if (reply) field.current?.focus({ preventScroll: true })
  }, [reply])

  function apply(value: string) {
    setText(value)
    if (value.trim()) typing.activity()
    else typing.stop()
  }

  function send() {
    if (!text.trim() || invalid || composing.current) return
    sendMessage(conversationId, text, reply)
    useChatStore.getState().setReply(conversationId)
    setText("")
    selection.current = [0, 0]
    typing.stop()
  }

  function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    send()
  }

  function onKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    const isDesktop = window.matchMedia("(hover: hover) and (pointer: fine)").matches
    const imeActive = composing.current || event.nativeEvent.isComposing || event.keyCode === 229
    if (shouldSendOnEnter(event.key, event.shiftKey, imeActive, isDesktop)) {
      event.preventDefault()
      send()
    }
  }

  function insertEmoji(emoji: string) {
    const [from, to] = selection.current
    const position = from + emoji.length
    apply(text.slice(0, from) + emoji + text.slice(to))
    focusComposer.current = true
    setShowEmoji(false)
    requestAnimationFrame(() => {
      field.current?.focus()
      field.current?.setSelectionRange(position, position)
    })
  }

  return (
    <div className="chat-composer shrink-0 border-t border-white/[0.07] bg-[#0e0e11] px-3 pt-1.5 sm:px-6">
      <div className="mx-auto w-full max-w-[62rem]">
        <TypingIndicator conversationId={conversationId} name={peerName} />
        {reply && <div className="mb-1.5 flex items-center gap-2 rounded-lg border-l-2 border-indigo-400 bg-indigo-500/10 px-3 py-1">
          <div role="status" className="min-w-0 flex-1">
            <p className="text-xs font-semibold text-indigo-200">Replying to {reply.sender_id === userId ? "yourself" : peerName}</p>
            <p className="truncate text-xs text-zinc-200">{reply.content}</p>
          </div>
          <button type="button" aria-label="Cancel reply" onClick={() => useChatStore.getState().setReply(conversationId)}
            className="grid size-9 place-items-center rounded-md hover:bg-white/10"><X aria-hidden="true" className="size-4" /></button>
        </div>}
        <form onSubmit={onSubmit} className="flex min-w-0 items-end gap-1 rounded-2xl border border-white/10 bg-[#17171b] p-1.5 focus-within:border-indigo-400/45 sm:gap-2">
          <Dialog open={showEmoji} onOpenChange={(open) => { focusComposer.current = false; setShowEmoji(open) }}>
            <DialogTrigger render={<button type="button" aria-label="Add emoji" title="Add emoji"
              className="grid size-11 shrink-0 place-items-center rounded-lg text-zinc-400 transition-colors hover:bg-white/[0.06] hover:text-white focus-visible:outline-2 focus-visible:outline-indigo-400" />}>
              <Smile aria-hidden="true" className="size-[19px]" />
            </DialogTrigger>
            <DialogContent initialFocus={false}
              finalFocus={() => focusComposer.current && field.current ? field.current : true}
              className="w-full sm:max-w-md">
              <DialogTitle className="pr-8">Choose an emoji</DialogTitle>
              {showEmoji && <Suspense fallback={<p role="status">Loading emojis…</p>}>
                <EmojiPicker onSelect={insertEmoji} />
              </Suspense>}
            </DialogContent>
          </Dialog>
          <textarea ref={field} rows={1} aria-label="Message" placeholder="Write a message…" maxLength={8000}
            aria-invalid={invalid} aria-describedby={length > 3600 || invalid ? "composer-limit" : undefined}
            value={text} onChange={(event) => apply(event.target.value)} onKeyDown={onKeyDown}
            onBlur={typing.stop} onSelect={(event) => {
              selection.current = [event.currentTarget.selectionStart, event.currentTarget.selectionEnd]
            }}
            onCompositionStart={() => { composing.current = true }}
            onCompositionEnd={() => { composing.current = false }}
            className="chat-scroll min-h-[42px] min-w-0 flex-1 resize-none bg-transparent px-1.5 py-2.5 text-base leading-[1.4] outline-none placeholder:text-zinc-400 sm:text-sm" />
          <Tooltip>
            <TooltipTrigger render={<Button type="submit" aria-label="Send message" disabled={!text.trim() || invalid}
              className="size-11 shrink-0 rounded-xl bg-[#5145db] p-0 text-white hover:bg-[#5a50e5] disabled:bg-indigo-500/30" />}>
              <ArrowUp aria-hidden="true" className="size-5!" />
            </TooltipTrigger>
            <TooltipContent>Send message</TooltipContent>
          </Tooltip>
        </form>
        <div className="mt-1.5 flex justify-between px-1 text-[0.67rem] text-zinc-400">
          <span className="hidden [@media(hover:hover)_and_(pointer:fine)]:block">Enter to send · Shift+Enter for a new line</span>
          {(length > 3600 || invalid) && <span id="composer-limit" className={invalid ? "text-rose-300" : undefined}>
            {text.includes("\0") ? "The message contains an unsupported character." : `${length}/4000 characters`}
          </span>}
        </div>
      </div>
    </div>
  )
}
