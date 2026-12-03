import QRCode from "qrcode"

export function renderPulseQr(url: string, canvas: HTMLCanvasElement) {
  const { modules } = QRCode.create(url, { errorCorrectionLevel: "Q" })
  const quietZone = 4
  const cell = Math.floor(1024 / (modules.size + 2 * quietZone))
  canvas.width = canvas.height = (modules.size + 2 * quietZone) * cell
  const context = canvas.getContext("2d")
  if (!context) throw new Error("Cannot draw the QR image")
  context.fillStyle = "#ffffff"
  context.fillRect(0, 0, canvas.width, canvas.height)
  context.fillStyle = "#0f3d42"
  for (let row = 0; row < modules.size; row++) {
    for (let col = 0; col < modules.size; col++) {
      if (!modules.get(row, col)) continue
      const x = (quietZone + col) * cell
      const y = (quietZone + row) * cell
      if (modules.isReserved(row, col) || typeof context.roundRect !== "function") {
        context.fillRect(x, y, cell, cell)
      } else {
        context.beginPath()
        context.roundRect(x, y, cell, cell, cell * 0.16)
        context.fill()
      }
    }
  }
  return canvas.toDataURL("image/png")
}
