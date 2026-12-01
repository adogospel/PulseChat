import { Check, CheckCheck, CircleAlert, Clock3 } from "lucide-react"

import type { DeliveryStatus } from "@/types/message.types"

const statusPresentation = {
  pending: { icon: Clock3, label: "Pending", color: "text-indigo-200/80" },
  sent: { icon: Check, label: "Sent", color: "text-indigo-200" },
  read: { icon: CheckCheck, label: "Read", color: "text-emerald-300" },
  failed: { icon: CircleAlert, label: "Failed", color: "text-rose-300" },
}

export function MessageStatus({ status }: { status: DeliveryStatus }) {
  const { icon: Icon, label, color } = statusPresentation[status]
  return <span role="img" aria-label={label} title={label} className={color}>
    <Icon aria-hidden="true" className="size-3.5" />
  </span>
}
