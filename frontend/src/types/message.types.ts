import { z } from "zod"

export const messageIdSchema = z.string().regex(/^[1-9][0-9]{0,18}$/)
export const messageQuoteSchema = z.object({
  id: messageIdSchema,
  sender_id: z.uuid(),
  content: z.string(),
})
export type MessageQuote = z.infer<typeof messageQuoteSchema>

export const messageSchema = z.object({
  id: messageIdSchema,
  conversation_id: z.uuid(),
  sender_id: z.uuid(),
  client_message_id: z.uuid(),
  content: z.string(),
  created_at: z.string(),
  reply: messageQuoteSchema.nullish(),
})

export type Message = z.infer<typeof messageSchema>
export type DeliveryStatus = "pending" | "failed" | "sent" | "read"

export interface MessagePage {
  items: Message[]
  next_cursor: string | null
}

export interface DraftMessage {
  conversation_id: string
  client_message_id: string
  content: string
  reply_to_id?: string
}

export interface OptimisticMessage extends DraftMessage {
  reply?: MessageQuote
  status: "pending" | "failed"
  created_at: string
  error?: string
}
