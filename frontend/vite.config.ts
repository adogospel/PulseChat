import { fileURLToPath, URL } from "node:url"

import tailwindcss from "@tailwindcss/vite"
import react from "@vitejs/plugin-react"
import { VitePWA } from "vite-plugin-pwa"
import { defineConfig } from "vitest/config"

export default defineConfig({
  plugins: [
    react(),
    tailwindcss(),
    VitePWA({
      registerType: "prompt",
      injectRegister: false,
      manifest: {
        id: "/",
        name: "PulseChat",
        short_name: "PulseChat",
        description: "Real-time instant messaging.",
        display: "standalone",
        start_url: "/chat",
        scope: "/",
        theme_color: "#09090B",
        background_color: "#09090B",
        icons: [
          { src: "/icons/pulsechat-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
          { src: "/icons/pulsechat-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
          { src: "/icons/pulsechat-maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
        ],
      },
      workbox: {
        importScripts: ["/pulse-push-sw.js"],
        cacheId: "pulsechat",
        cleanupOutdatedCaches: true,
        clientsClaim: true,
        skipWaiting: false,
        globPatterns: ["index.html", "assets/**/*.{js,css,woff2,svg,png}", "icons/*.png", "favicon.svg"],
        navigateFallback: "/index.html",
        navigateFallbackAllowlist: [/^\/(?:chat(?:\/[0-9a-f-]+)?|contacts|settings|login|register|p|invite)?(?:\?.*)?$/i],
        navigateFallbackDenylist: [/^\/(?:admin|api|ws|dev|docs|redoc|openapi\.json)(?:[/?]|$)/i],
        runtimeCaching: [{
          urlPattern: ({ sameOrigin, url }) => sameOrigin && /^\/(?:api|ws)(?:\/|$)/i.test(url.pathname),
          handler: "NetworkOnly",
        }],
      },
    }),
  ],
  resolve: {
    alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) },
  },
  server: {
    host: "0.0.0.0",
    port: 5173,
    proxy: {
      "/api": { target: "http://127.0.0.1:8000", changeOrigin: true },
      "/ws": { target: "ws://127.0.0.1:8000", ws: true },
    },
  },
  test: {
    environment: "jsdom",
    setupFiles: ["./src/tests/setup.ts"],
  },
})
