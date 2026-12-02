import jsQR from "jsqr"
import QRCode from "qrcode"
import { describe, expect, it } from "vitest"

import { linkTarget, readSharedLink } from "@/features/contact-sharing/contact-link"

const origin = "https://pulsechat.example"
const code = "A".repeat(43)

describe("PulseLink and PulseQR", () => {
  it.each([["contact", "/p"], ["invite", "/invite"]] as const)(
    "round-trips a real %s QR code and normalizes its path alias",
    (kind, path) => {
      const target = linkTarget(kind, code)
      const url = origin + target.pathname + target.hash
      const matrix = QRCode.create(url).modules
      const margin = 4
      const unit = 8
      const size = (matrix.size + margin * 2) * unit
      const pixels = new Uint8ClampedArray(size * size * 4).fill(255)
      for (let row = 0; row < matrix.size; row++) {
        for (let column = 0; column < matrix.size; column++) {
          if (!matrix.get(row, column)) continue
          for (let y = 0; y < unit; y++) {
            for (let x = 0; x < unit; x++) {
              const offset = (((row + margin) * unit + y) * size + (column + margin) * unit + x) * 4
              pixels.fill(0, offset, offset + 3)
            }
          }
        }
      }
      const decoded = jsQR(pixels, size, size)
      expect(decoded?.data).toBe(url)
      expect(readSharedLink(decoded?.data ?? "", origin)).toEqual(target)
      expect(readSharedLink(origin + path + "/" + code, origin)).toEqual(target)
    },
  )

  it.each([
    "https://another.example/invite#" + code,
    "https://guest@pulsechat.example/p#" + code,
    "/login#" + code,
    "/p?tracking=1#" + code,
    "/invite/" + code + "#" + code,
    "javascript:alert(1)",
    "/invite#short",
  ])("rejects unsupported QR payload %s", (payload) => {
    expect(readSharedLink(payload, origin)).toBeNull()
  })
})
