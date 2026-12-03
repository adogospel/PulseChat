import { fireEvent, render, screen } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { beforeEach, expect, it } from "vitest"

import { MessageBubble } from "@/components/chat/MessageBubble"
import { MessageInput } from "@/components/chat/MessageInput"
import { TooltipProvider } from "@/components/ui/tooltip"
import { useChatStore } from "@/stores/chat.store"

const message = {
  id: "1", conversation_id: "room", sender_id: "peer", client_message_id: "sent",
  content: "Original 🎉", created_at: "2026-12-01T09:00:00Z",
}

beforeEach(() => { useChatStore.getState().reset() })

it("recognizes a horizontal touch reply while ignoring a vertical gesture", () => {
  render(<ul><MessageBubble message={message} own={false} startsGroup={false}
    peerName="Peer" peerId="peer" canRetry /></ul>)
  const bubble = screen.getByRole("listitem")
  const pointer = { pointerType: "touch", pointerId: 1, isPrimary: true }
  fireEvent.pointerDown(bubble, { ...pointer, clientX: 10, clientY: 10 })
  fireEvent.pointerMove(bubble, { ...pointer, clientX: 22, clientY: 100 })
  fireEvent.pointerUp(bubble, { ...pointer, clientX: 85, clientY: 103 })
  expect(useChatStore.getState().replies.room).toBeUndefined()
  fireEvent.pointerDown(bubble, { ...pointer, clientX: 10, clientY: 10 })
  fireEvent.pointerMove(bubble, { ...pointer, clientX: 85, clientY: 15 })
  fireEvent.pointerUp(bubble, { ...pointer, clientX: 85, clientY: 15 })
  expect(useChatStore.getState().replies.room).toEqual({ id: "1", sender_id: "peer", content: message.content })
})

it("searches the emoji catalog and inserts a chosen emoji into a reply", async () => {
  const user = userEvent.setup()
  render(<TooltipProvider>
    <ul><MessageBubble message={message} own={false} startsGroup={false}
      peerName="Peer" peerId="peer" canRetry /></ul>
    <MessageInput conversationId="room" peerName="Peer" userId="me" />
  </TooltipProvider>)
  await user.click(screen.getByRole("button", { name: "Message actions" }))
  await user.click(await screen.findByRole("menuitem", { name: "Reply to message" }))
  expect(screen.getByText("Replying to Peer")).toBeVisible()
  await user.click(screen.getByRole("button", { name: "Add emoji" }))
  const search = await screen.findByRole("searchbox", { name: "Search emoji" }, { timeout: 5000 })
  await user.type(search, "rocket")
  await user.click(screen.getByRole("button", { name: /^rocket$/i }))
  expect(screen.getByRole("textbox", { name: "Message" })).toHaveValue("🚀")
  await user.click(screen.getByRole("button", { name: "Cancel reply" }))
  expect(screen.queryByText("Replying to Peer")).not.toBeInTheDocument()
})
