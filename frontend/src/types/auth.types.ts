import type { PublicUser } from "@/types/user.types"

export interface LoginInput {
  identifier: string
  password: string
}

export interface RegisterInput {
  display_name: string
  username: string
  email: string
  password: string
}

export interface AuthSession {
  access_token: string
  token_type: "bearer"
  user: PublicUser
}
