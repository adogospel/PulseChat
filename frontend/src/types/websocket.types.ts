import { z } from "zod"

import { conversationSchema } from "@/types/conversation.types"
import { messageIdSchema, messageSchema, type DraftMessage } from "@/types/message.types"

type ClientPayload =
  | { type: "message.send"; payload: DraftMessage }
  | { type: "message.read"; payload: { conversation_id: string; message_id: string } }
  | { type: "typing.start" | "typing.stop"; payload: { conversation_id: string } }
  | { type: "ping"; payload: Record<string, never> }

export type ClientEvent = ClientPayload & { request_id: string }
export const WS_PROTOCOL = "pulsechat.v1"

const requestId = z.uuid().nullable()
const messagePayload = z.object({ message: messageSchema })
const conversationId = z.uuid()
const userId = z.uuid()

export const serverEventSchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("connection.ready"), request_id: requestId,
    payload: z.object({ heartbeat_interval_ms: z.number().int().positive(), authenticated_until: z.string() }) }),
  z.object({ type: z.literal("message.ack"), request_id: requestId, payload: messagePayload }),
  z.object({ type: z.literal("message.new"), request_id: requestId, payload: messagePayload }),
  z.object({ type: z.literal("message.read"), request_id: requestId,
    payload: z.object({ conversation_id: conversationId, user_id: userId, message_id: messageIdSchema }) }),
  z.object({ type: z.literal("conversation.updated"), request_id: requestId,
    payload: z.object({ conversation: conversationSchema }) }),
  z.object({ type: z.literal("conversation.lifecycle"), request_id: requestId,
    payload: z.object({ conversation_id: conversationId, discard_history: z.boolean(), expired: z.boolean(), hidden_through: z.string().nullable() }) }),
  z.object({ type: z.literal("requests.updated"), request_id: requestId, payload: z.object({}) }),
  z.object({ type: z.literal("relationship.updated"), request_id: requestId, payload: z.object({ user_id: userId }) }),
  z.object({ type: z.literal("presence.updated"), request_id: requestId,
    payload: z.object({ user_id: userId, online: z.boolean(), last_seen_at: z.string().nullable() }) }),
  z.object({ type: z.literal("typing.updated"), request_id: requestId,
    payload: z.object({ conversation_id: conversationId, user_id: userId, is_typing: z.boolean() }) }),
  z.object({ type: z.literal("error"), request_id: requestId,
    payload: z.object({ code: z.string(), message: z.string(), retry_after: z.number().positive().optional(), challenge_required: z.boolean().optional() }) }),
  z.object({ type: z.literal("pong"), request_id: requestId, payload: z.object({}) }),
])

export type ServerEvent = z.infer<typeof serverEventSchema>
