import { Suspense } from "react"
import { RouterProvider } from "react-router-dom"

import { Providers } from "@/app/providers"
import { router } from "@/app/router"
import { LoadingScreen } from "@/components/common/LoadingScreen"

export default function App() {
  return (
    <Providers>
      <Suspense fallback={<LoadingScreen />}>
        <RouterProvider router={router} />
      </Suspense>
    </Providers>
  )
}
