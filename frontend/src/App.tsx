import { Suspense } from "react"
import { RouterProvider } from "react-router-dom"

import { Providers } from "@/app/providers"
import { router } from "@/app/router"
import { LoadingScreen } from "@/components/common/LoadingScreen"
import { UpdatePrompt } from "@/components/pwa/UpdatePrompt"
import { useInstallEvents } from "@/hooks/useInstallPWA"
import { useWebSocket } from "@/hooks/useWebSocket"

export default function App() {
  useWebSocket()
  useInstallEvents()
  return (
    <Providers>
      <Suspense fallback={<LoadingScreen />}>
        <RouterProvider router={router} />
      </Suspense>
      <UpdatePrompt />
    </Providers>
  )
}
