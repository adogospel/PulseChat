import { useState } from "react"

import { Input } from "@/components/ui/input"
import { modeSchema, permanent, retentionLabel, type Terms } from "@/types/lifecycle.types"

const choices = [
  [900, "15 minutes"], [3600, "1 hour"], [86400, "24 hours"], [604800, "7 days"], [2592000, "30 days"],
] as const
const field = "w-full rounded-md border border-input bg-popover p-2"

export function RetentionPicker({ value, onChange }: { value: Terms; onChange: (value: Terms) => void }) {
  const [custom, setCustom] = useState(false)
  return <fieldset className="grid gap-2 rounded-lg border border-white/10 p-3 text-sm">
    <legend className="px-1 font-medium">Conversation retention</legend>
    <label className="grid gap-1">Mode
      <select className={field} value={value.mode} onChange={(event) => {
        const mode = modeSchema.parse(event.target.value)
        setCustom(false)
        onChange(mode === "permanent" ? permanent : { mode, seconds: 3600 })
      }}>
        <option value="permanent">Permanent</option>
        <option value="closing">Close and keep history</option>
        <option value="ephemeral">PulseTemp · delete messages for both</option>
      </select>
    </label>
    {value.mode !== "permanent" && <>
      <label className="grid gap-1">Duration
        <select className={field} value={custom ? "custom" : value.seconds ?? 3600}
          onChange={(event) => {
            const manual = event.target.value === "custom"
            setCustom(manual)
            onChange({ mode: value.mode, seconds: manual ? null : Number(event.target.value) })
          }}>
          {choices.map(([seconds, name]) => <option key={seconds} value={seconds}>{name}</option>)}
          <option value="custom">Custom date</option>
        </select>
      </label>
      {custom && <label className="grid gap-1">Deadline in your time zone
        <Input type="datetime-local" required onChange={(event) => {
          const time = event.target.valueAsNumber
          const local = new Date(event.target.value)
          onChange({ mode: value.mode, until: Number.isFinite(time) && Number.isFinite(local.getTime()) ? local.toISOString() : null })
        }} />
      </label>}
    </>}
    <p className="text-zinc-300">{retentionLabel(value)}</p>
    {value.mode === "ephemeral" && <p className="text-xs text-zinc-400">Screenshots, external copies, reported evidence and temporary backups may remain.</p>}
  </fieldset>
}
