import { Check, CheckCheck, CircleAlert, Clock3 } from "lucide-react"

import type { DeliveryStatus } from "@/types/message.types"

const statusPresentation = {
  pending: { icon: Clock3, label: "Pending", color: "text-brand" },
  sent: { icon: Check, label: "Sent", color: "text-brand" },
  read: { icon: CheckCheck, label: "Read", color: "text-success" },
  failed: { icon: CircleAlert, label: "Failed", color: "text-destructive" },
}

export function MessageStatus({ status }: { status: DeliveryStatus }) {
  const { icon: Icon, label, color } = statusPresentation[status]
  return <span role="img" aria-label={label} title={label} className={color}>
    <Icon aria-hidden="true" className="size-3.5" />
  </span>
}
