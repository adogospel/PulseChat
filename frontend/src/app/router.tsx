import { createBrowserRouter } from "react-router-dom"

import { LoginPage, RegisterPage } from "@/app/auth-pages"
import { ChatLayout, ChatPage, ContactsPage, SettingsPage } from "@/app/workspace-pages"
import { LoadingScreen } from "@/components/common/LoadingScreen"
import { ProtectedRoute, SessionRoute } from "@/components/common/ProtectedRoute"
import { AuthLayout } from "@/layouts/AuthLayout"
import { NotFoundPage } from "@/pages/NotFoundPage"

export const router = createBrowserRouter([
  {
    path: "/", HydrateFallback: LoadingScreen,
    lazy: async () => ({ Component: (await import("@/pages/LandingPage")).LandingPage }),
  },
  ...["/invite/:code?", "/p/:code?"].map((path) => ({
    path,
    caseSensitive: true,
    HydrateFallback: LoadingScreen,
    lazy: async () => ({ Component: (await import("@/pages/InvitePage")).InvitePage }),
  })),
  ...([["privacy", "privacy"], ["terms", "terms"], ["community", "community"], ["support", "contact"]] as const)
    .map(([path, policy]) => ({
      path: `/${path}`,
      HydrateFallback: LoadingScreen,
      lazy: async () => {
        const { PolicyPage } = await import("@/pages/PolicyPage")
        return { Component: () => <PolicyPage policy={policy} /> }
      },
    })),
  {
    path: "/admin",
    HydrateFallback: LoadingScreen,
    lazy: async () => ({ Component: (await import("@/pages/AdminPage")).AdminPage }),
  },
  {
    element: <SessionRoute authenticated={false} />,
    children: [{
      element: <AuthLayout />,
      children: [
        { path: "/login", element: <LoginPage /> },
        { path: "/register", element: <RegisterPage /> },
      ],
    }],
  },
  {
    element: <ProtectedRoute />,
    children: [
      {
        element: <ChatLayout />,
        children: [
          { path: "/chat", element: <ChatPage /> },
          { path: "/chat/:id", element: <ChatPage /> },
          { path: "/contacts", element: <ContactsPage /> },
          { path: "/settings", element: <SettingsPage /> },
        ],
      },
      ...(import.meta.env.DEV ? [{
        path: "/dev/realtime",
        HydrateFallback: LoadingScreen,
        lazy: async () => ({ Component: (await import("@/pages/RealtimeDevPage")).RealtimeDevPage }),
      }] : []),
    ],
  },
  { path: "*", element: <NotFoundPage /> },
])
