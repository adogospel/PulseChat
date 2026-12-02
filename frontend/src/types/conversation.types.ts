import { z } from "zod"

import { messageIdSchema, messageSchema } from "@/types/message.types"
import { modeSchema } from "@/types/lifecycle.types"

export const directoryUserSchema = z.object({
  id: z.uuid(),
  username: z.string(),
  display_name: z.string(),
  avatar_url: z.string().nullable(),
})

export const conversationSchema = z.object({
  id: z.uuid(),
  created_at: z.string(),
  peer: directoryUserSchema.extend({
    online: z.boolean(),
    last_seen_at: z.string().nullable(),
  }),
  last_message: messageSchema.nullable(),
  can_message: z.boolean().optional(),
  state: z.enum(["active", "closed", "expired"]).optional(),
  retention_mode: modeSchema.optional(),
  expires_at: z.string().nullable().optional(),
  closed_at: z.string().nullable().optional(),
  server_time: z.string().optional(),
  sampled_at: z.number().optional(),
  archived: z.boolean().optional(),
  hidden_through: z.string().nullable().optional(),
  requests_muted: z.boolean().optional(),
  unread_count: z.number().int().nonnegative(),
  last_read_message_id: messageIdSchema.nullable(),
  peer_last_read_message_id: messageIdSchema.nullable(),
})

export type DirectoryUser = z.infer<typeof directoryUserSchema>
export type Conversation = z.infer<typeof conversationSchema>

export function remainingTime(chat: Conversation, now: number) {
  if (!chat.expires_at) return null
  const clock = chat.server_time && chat.sampled_at
    ? Date.parse(chat.server_time) + (now - chat.sampled_at)
    : now
  return Math.max(0, Date.parse(chat.expires_at) - clock)
}

export interface ConversationPage {
  items: Conversation[]
  next_cursor: string | null
}
