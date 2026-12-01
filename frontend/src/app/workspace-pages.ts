import { lazy } from "react"

export const ChatLayout = lazy(async () => ({ default: (await import("@/layouts/ChatLayout")).ChatLayout }))
export const ChatPage = lazy(async () => ({ default: (await import("@/pages/ChatPage")).ChatPage }))
export const ContactsPage = lazy(async () => ({ default: (await import("@/pages/ContactsPage")).ContactsPage }))
export const SettingsPage = lazy(async () => ({ default: (await import("@/pages/SettingsPage")).SettingsPage }))
