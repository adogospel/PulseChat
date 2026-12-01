import { QueryClient } from "@tanstack/react-query"

export const queryClient = new QueryClient()

export function clearPrivateCache() {
  queryClient.clear()
}
