import { createBrowserRouter } from "react-router-dom"

import { LoginPage, RegisterPage } from "@/app/auth-pages"
import { LoadingScreen } from "@/components/common/LoadingScreen"
import { HomeRedirect, ProtectedRoute, SessionRoute } from "@/components/common/ProtectedRoute"
import { AuthLayout } from "@/layouts/AuthLayout"
import { ChatPage } from "@/pages/ChatPage"
import { NotFoundPage } from "@/pages/NotFoundPage"

export const router = createBrowserRouter([
  { path: "/", element: <HomeRedirect /> },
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
      { path: "/chat", element: <ChatPage /> },
      ...(import.meta.env.DEV ? [{
        path: "/dev/realtime",
        HydrateFallback: LoadingScreen,
        lazy: async () => ({ Component: (await import("@/pages/RealtimeDevPage")).RealtimeDevPage }),
      }] : []),
    ],
  },
  { path: "*", element: <NotFoundPage /> },
])
