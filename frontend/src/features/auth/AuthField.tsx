import { Eye, EyeOff } from "lucide-react"
import { useState, type ComponentProps } from "react"

import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"

type AuthFieldProps = ComponentProps<"input"> & {
  id: string
  label: string
  error?: string
}

export function AuthField({ id, label, error, type, ...input }: AuthFieldProps) {
  const [visible, setVisible] = useState(false)
  const describedBy = [input["aria-describedby"], error ? `${id}-error` : null]
    .filter(Boolean).join(" ")
  const isPassword = type === "password"

  return (
    <div className="grid gap-2">
      <Label htmlFor={id} className="font-medium">{label}</Label>
      <div className="relative">
        <Input
          {...input}
          id={id}
          type={isPassword && visible ? "text" : type}
          aria-invalid={Boolean(error)}
          aria-describedby={describedBy || undefined}
          className={`h-12 rounded-xl px-3.5 placeholder:text-muted-foreground ${isPassword ? "pr-14" : ""}`}
        />
        {isPassword && (
          <button
            type="button"
            aria-label={visible ? `Hide ${label.toLowerCase()}` : `Show ${label.toLowerCase()}`}
            onClick={() => setVisible((value) => !value)}
            className="absolute inset-y-0 right-0 grid w-12 place-items-center rounded-r-xl text-muted-foreground hover:text-foreground focus-visible:outline-2 focus-visible:outline-primary"
          >
            {visible ? <EyeOff size={17} aria-hidden="true" /> : <Eye size={17} aria-hidden="true" />}
          </button>
        )}
      </div>
      {error && <p id={`${id}-error`} role="alert" className="text-sm text-destructive">{error}</p>}
    </div>
  )
}
