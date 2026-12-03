# PulseChat design system

## Color and type

The source of truth is `frontend/src/index.css`. Use Tailwind semantic utilities in components. The supported appearances are Light, Dark and Use device setting. Light is the default. The browser stores the preference on the current device.

| Role | Light | Dark |
| --- | --- | --- |
| Background / surface | `#F7F8F6` / `#FFFFFF` | `#111A1B` / `#1A2729` |
| Text / secondary text | `#1C292E` / `#52656B` | `#E9F1EF` / `#ADBFBE` |
| Primary / on primary | `#155E63` / `#FFFFFF` | `#93D3C7` / `#132B2B` |
| Brand text / soft | `#0F3D42` / `#E5F1EE` | `#A9E2D6` / `#223B39` |
| Border / input outline | `#DDE5E3` / `#718783` | `#354749` / `#718B89` |
| Copper / copper text | `#B77945` / `#80502B` | `#DC9A65` / `#EDB98E` |

Use `text-success`, `text-warning` and `text-destructive` on their corresponding soft surfaces. Include a text label or icon for status. Use `ring` for the keyboard focus indicator. Manrope Variable is for branding, headings and navigation. DM Sans Variable is for content and controls. The fonts are self-hosted WOFF2 with system fallbacks.

## Components and interaction

- Use the shared shadcn/Base UI controls for keyboard behavior and accessible names. Primary actions have a filled button, secondary actions have an outline or quiet style, and destructive actions use explicit wording.
- Use compact, labeled bottom destinations on mobile. Open secondary actions in menus. Dialogs anchor to the bottom on mobile and center at the small breakpoint and above. Use the desktop rail and conversation pane starting at 1024 px. Account for safe areas and Visual Viewport changes in chat.
- Use separate received and sent message surfaces, readable time and delivery labels, and a stable per-sender client message key through acknowledgment. Drafts live in the current tab. Respect reduced motion and keep the message timeline scroll anchor.
- Use the original petrol mark on app icons. The maskable artwork fits within the central safe zone. PulseQR uses deep petrol on white with four quiet modules, Q error correction and intact finder and timing patterns. Rounded data modules keep their centers solid. The PNG is approximately 1024 px wide at an integer module scale.
- The public welcome page supports French and English. The selected language and appearance are device-local preferences. Existing application forms and the administration interface use English.

## Review

Review the landing, timeline and settings at 320, 375, 390, 768, 1024 and 1440 CSS pixels. Include a short focused composer viewport, a long URL, and light and dark contrast. Review keyboard focus and reduced motion on dialogs and menus. Keep the PWA manifest identity and icon URLs stable for installed apps. An updated icon can appear after the browser refreshes the installed app's metadata.

Local Playwright captures from this change are under `tmp/ui-review/`. They use isolated test identities.
