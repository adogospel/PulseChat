import { Camera, ImageUp } from "lucide-react"
import { useEffect, useRef, useState, type FormEvent } from "react"
import { useNavigate } from "react-router-dom"

import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { readSharedLink } from "@/features/contact-sharing/contact-link"

const supportedImages = ["image/png", "image/jpeg", "image/webp", "image/gif", "image/avif"]

function qrPixels(canvas: HTMLCanvasElement, source: CanvasImageSource, width: number, height: number, maxSide: number) {
  const scale = Math.min(1, maxSide / Math.max(width, height))
  canvas.width = Math.max(1, Math.round(width * scale))
  canvas.height = Math.max(1, Math.round(height * scale))
  const ctx = canvas.getContext("2d", { willReadFrequently: true })
  if (!ctx) throw new Error("Image decoding unavailable")
  ctx.drawImage(source, 0, 0, canvas.width, canvas.height)
  return ctx.getImageData(0, 0, canvas.width, canvas.height)
}

export function ScanLinkDialog({ onClose }: { onClose: () => void }) {
  const navigate = useNavigate()
  const [value, setValue] = useState("")
  const [camera, setCamera] = useState(false)
  const [uploading, setUploading] = useState(false)
  const [error, setError] = useState("")
  const [scanned, setScanned] = useState(false)
  const video = useRef<HTMLVideoElement>(null)
  const fileRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    if (!camera || !video.current) return
    const player = video.current
    let active = true
    let stream: MediaStream | undefined
    let interval: ReturnType<typeof setInterval> | undefined

    async function start() {
      try {
        const decoder = (await import("jsqr")).default
        if (!active) return
        const acquired = await navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: { ideal: "environment" } } })
        if (!active) {
          acquired.getTracks().forEach((track) => track.stop())
          return
        }
        stream = acquired
        player.srcObject = acquired
        await player.play()
        if (!active) return
        const canvas = document.createElement("canvas")
        interval = setInterval(() => {
          if (!player.videoWidth || !player.videoHeight) return
          try {
            const frame = qrPixels(canvas, player, player.videoWidth, player.videoHeight, 720)
            const decoded = decoder(frame.data, frame.width, frame.height, { inversionAttempts: "dontInvert" })
            if (!decoded) return
            const target = readSharedLink(decoded.data, window.location.origin)
            setCamera(false)
            if (target) {
              setValue(target.pathname + target.hash)
              setScanned(true)
            } else {
              setError("This QR code doesn't contain a PulseChat link for this site.")
            }
          } catch {
            setCamera(false)
            setError("Could not read the camera image.")
          }
        }, 250)
      } catch {
        if (active) {
          setCamera(false)
          setError("Couldn't open the camera. Check its permission, or upload an image.")
        }
      }
    }

    void start()
    return () => {
      active = false
      clearInterval(interval)
      stream?.getTracks().forEach((track) => track.stop())
      player.srcObject = null
    }
  }, [camera])

  async function upload(file: File) {
    setCamera(false)
    setError("")
    setScanned(false)
    if (!supportedImages.includes(file.type) || file.size > 10 * 1024 * 1024) {
      setError("Choose a PNG, JPEG, WebP, GIF or AVIF image under 10 MB.")
      return
    }
    setUploading(true)
    try {
      const [{ default: decoder }, dataUrl] = await Promise.all([
        import("jsqr"),
        new Promise<string>((resolve, reject) => {
          const reader = new FileReader()
          reader.onload = () => typeof reader.result === "string" ? resolve(reader.result) : reject()
          reader.onerror = () => reject()
          reader.readAsDataURL(file)
        }),
      ])
      const image = new Image()
      image.src = dataUrl
      await image.decode()
      const pixels = qrPixels(document.createElement("canvas"), image, image.naturalWidth, image.naturalHeight, 1600)
      const decoded = decoder(pixels.data, pixels.width, pixels.height)
      if (!decoded) {
        setError("No QR code found in this image.")
        return
      }
      const target = readSharedLink(decoded.data, window.location.origin)
      if (!target) {
        setError("This QR code doesn't contain a PulseChat link for this site.")
        return
      }
      setValue(target.pathname + target.hash)
      setScanned(true)
    } catch {
      setError("Could not read this image. Try another image or paste the link.")
    } finally {
      setUploading(false)
    }
  }

  function open(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const target = readSharedLink(value, window.location.origin)
    if (!target) {
      setError("Enter a valid PulseChat contact or invitation link for this site.")
      return
    }
    onClose()
    void navigate(target)
  }

  return <Dialog open onOpenChange={(isOpen) => { if (!isOpen) onClose() }}>
    <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-md">
      <DialogTitle>Open a link or scan PulseQR</DialogTitle>
      <DialogDescription>Scan a PulseChat QR code, choose its image or paste a link.</DialogDescription>
      <div className="flex flex-wrap gap-2">
        {typeof navigator.mediaDevices?.getUserMedia === "function" && <Button variant="outline" disabled={uploading} onClick={() => {
          setError("")
          setScanned(false)
          setCamera(!camera)
        }}><Camera aria-hidden="true" />{camera ? "Stop camera" : "Use camera"}</Button>}
        <Button variant="outline" disabled={uploading} onClick={() => fileRef.current?.click()}><ImageUp aria-hidden="true" />{uploading ? "Reading image…" : "Upload QR image"}</Button>
        <input aria-label="QR image" type="file" accept={supportedImages.join(",")} ref={fileRef} hidden onChange={(event) => {
          const file = event.currentTarget.files?.[0]
          event.currentTarget.value = ""
          if (file) void upload(file)
        }} />
      </div>
      {camera && <div className="grid gap-2">
        <div className="relative overflow-hidden rounded-xl bg-scrim">
          <video ref={video} aria-label="Camera scanner" muted playsInline className="aspect-video max-h-56 w-full object-contain" />
          <div aria-hidden="true" className="pointer-events-none absolute inset-y-[13%] left-1/2 aspect-square -translate-x-1/2 rounded-xl border-2 border-white" />
        </div>
        <p className="text-sm text-muted-foreground">Fit the entire QR code inside the frame and hold your phone steady.</p>
      </div>}
      <form className="grid gap-2" onSubmit={open}>
        <label htmlFor="scan-link" className="font-medium">PulseChat link</label>
        <Input id="scan-link" value={value} maxLength={2048} autoComplete="off" autoCapitalize="none" spellCheck={false} onChange={(event) => {
          setValue(event.target.value)
          setScanned(false)
          setError("")
        }} />
        {scanned && <p role="status" className="text-brand">PulseChat link detected.</p>}
        {error && <p role="alert" className="text-destructive">{error}</p>}
        <Button type="submit" disabled={!value.trim() || uploading}>Open link</Button>
      </form>
    </DialogContent>
  </Dialog>
}
