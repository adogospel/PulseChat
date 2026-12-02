import { z } from "zod"

import { messageIdSchema, messageSchema } from "@/types/message.types"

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
  unread_count: z.number().int().nonnegative(),
  last_read_message_id: messageIdSchema.nullable(),
  peer_last_read_message_id: messageIdSchema.nullable(),
})

export type DirectoryUser = z.infer<typeof directoryUserSchema>
export type Conversation = z.infer<typeof conversationSchema>

export interface ConversationPage {
  items: Conversation[]
  next_cursor: string | null
}
