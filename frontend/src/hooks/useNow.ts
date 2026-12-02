import { useEffect, useState } from "react"

export function useNow(refresh = 30_000) {
  const [now, setNow] = useState(Date.now)
  useEffect(() => {
    const interval = setInterval(() => setNow(Date.now()), refresh)
    return () => clearInterval(interval)
  }, [refresh])
  return now
}
