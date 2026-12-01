import { LoaderCircle } from "lucide-react"

export function LoadingScreen() {
  return (
    <main className="grid min-h-dvh place-items-center p-6">
      <p role="status" className="flex items-center gap-3 text-sm text-muted-foreground">
        <LoaderCircle aria-hidden="true" className="size-5 text-primary motion-safe:animate-spin" />
        Checking your session…
      </p>
    </main>
  )
}
