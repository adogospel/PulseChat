import { createBrowserRouter } from "react-router-dom"

import { LoginPage, RegisterPage } from "@/app/auth-pages"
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
  { element: <ProtectedRoute />, children: [{ path: "/chat", element: <ChatPage /> }] },
  { path: "*", element: <NotFoundPage /> },
])
