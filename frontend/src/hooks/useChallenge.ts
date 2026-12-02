import { useQuery } from "@tanstack/react-query"

import { challengeConfig } from "@/services/safety.service"

export function useChallenge(enabled = true) {
  return useQuery({ queryKey: ["safety-challenge"], queryFn: challengeConfig, enabled, staleTime: 60_000 })
}
