import { act, render, screen, waitFor } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { AxiosError, type AxiosResponse, type InternalAxiosRequestConfig } from "axios"
import { StrictMode } from "react"
import { MemoryRouter, Route, Routes } from "react-router-dom"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { Providers } from "@/app/providers"
import { queryClient } from "@/app/query-client"
import { ProtectedRoute } from "@/components/common/ProtectedRoute"
import { LoginForm } from "@/features/auth/LoginForm"
import { RegisterForm } from "@/features/auth/RegisterForm"
import { LoginPage } from "@/pages/LoginPage"
import { SettingsPage } from "@/pages/SettingsPage"
import { api, authApi } from "@/services/api"
import { useAuthStore } from "@/stores/auth.store"
import type { AuthSession } from "@/types/auth.types"

const session: AuthSession = {
  access_token: "test-access",
  token_type: "bearer",
  user: {
    id: "test-id", username: "pulse.user", email: "test@example.com", pulse_id: "pc_0123456789abcdef01234567",
    display_name: "Pulse User", is_active: true, bio: null, avatar_url: null,
    last_seen_at: null, created_at: "2026-01-01", updated_at: "2026-01-01",
  },
}

const authAdapter = authApi.defaults.adapter
const privateAdapter = api.defaults.adapter

function response(config: InternalAxiosRequestConfig, status: number, data?: unknown): AxiosResponse {
  return { config, status, statusText: "", headers: {}, data }
}

function unauthorized(config: InternalAxiosRequestConfig, detail = "Invalid credentials"): never {
  throw new AxiosError("Unauthorized", "ERR_BAD_REQUEST", config, undefined,
    response(config, 401, { detail }))
}

function renderProtected() {
  return render(
    <StrictMode>
      <Providers>
        <MemoryRouter initialEntries={["/settings"]}>
          <Routes>
            <Route element={<ProtectedRoute />}>
              <Route path="/settings" element={<SettingsPage />} />
            </Route>
            <Route path="/login" element={<h1>Sign in page</h1>} />
          </Routes>
        </MemoryRouter>
      </Providers>
    </StrictMode>,
  )
}

beforeEach(() => {
  useAuthStore.getState().clearSession()
  queryClient.clear()
})

afterEach(() => {
  vi.restoreAllMocks()
  authApi.defaults.adapter = authAdapter
  api.defaults.adapter = privateAdapter
})

describe("authentication forms", () => {
  it("creates a guest session using only the public username", async () => {
    const guest = { ...session, recovery_key: "pr_test", user: { ...session.user, email: null } }
    const adapter = vi.fn(async (config: InternalAxiosRequestConfig) => config.url === "/safety/challenge"
      ? response(config, 200, { required: false, site_key: null })
      : response(config, 201, guest))
    authApi.defaults.adapter = adapter
    render(<Providers><MemoryRouter><LoginPage /></MemoryRouter></Providers>)
    const user = userEvent.setup()

    await user.type(screen.getByLabelText("Public username"), "pulse.user")
    await waitFor(() => expect(screen.getByRole("button", { name: "Start chatting" })).toBeEnabled())
    await user.click(screen.getByRole("button", { name: "Start chatting" }))
    expect(await screen.findByRole("textbox", { name: "Recovery key" })).toHaveValue("pr_test")
    expect(useAuthStore.getState().status).toBe("anonymous")
    await user.click(screen.getByRole("button", { name: "I’ve saved my key" }))

    await waitFor(() => expect(useAuthStore.getState().user).toEqual(guest.user))
    const request = adapter.mock.calls.find(([config]) => config.url === "/auth/guest")![0]
    expect(request.url).toBe("/auth/guest")
    expect(JSON.parse(request.data)).toEqual({ username: "pulse.user" })
  })

  it("validates the sign-in fields before issuing a request", async () => {
    const adapter = vi.fn()
    authApi.defaults.adapter = adapter
    render(<LoginForm />)
    await userEvent.click(screen.getByRole("button", { name: "Sign in" }))
    expect(await screen.findByText("Enter your email or username.")).toBeVisible()
    expect(screen.getByText("Use at least 8 characters.")).toBeVisible()
    expect(adapter).not.toHaveBeenCalled()
  })

  it("displays backend errors without refreshing the login request", async () => {
    const adapter = vi.fn(async (config: InternalAxiosRequestConfig) => unauthorized(config))
    authApi.defaults.adapter = adapter
    render(<LoginForm />)
    const user = userEvent.setup()
    await user.type(screen.getByLabelText("Email or username"), "pulse.user")
    await user.type(screen.getByLabelText("Password"), "test password")
    await user.click(screen.getByRole("button", { name: "Sign in" }))
    expect(await screen.findByRole("alert")).toHaveTextContent("Invalid credentials")
    expect(adapter).toHaveBeenCalledTimes(1)
  })

  it("validates registration, including password confirmation", async () => {
    const adapter = vi.fn()
    authApi.defaults.adapter = adapter
    render(<MemoryRouter><RegisterForm /></MemoryRouter>)
    const user = userEvent.setup()
    await user.type(screen.getByLabelText("Display name"), "Test User")
    await user.type(screen.getByLabelText(/^Username$/), "pulse.user")
    await user.type(screen.getByLabelText(/^Email$/), "invalid")
    await user.type(screen.getByLabelText(/^Password$/), "test password")
    await user.type(screen.getByLabelText(/^Confirm password$/), "different")
    await user.click(screen.getByRole("button", { name: "Create account" }))
    expect(await screen.findByText("Enter a valid email address.")).toBeVisible()
    expect(screen.getByText("Passwords must match.")).toBeVisible()
    expect(adapter).not.toHaveBeenCalled()
  })
})

describe("protected session", () => {
  it("keeps the offline shell private and restores the session when the network returns", async () => {
    useAuthStore.setState({ status: "loading" })
    const network = vi.spyOn(navigator, "onLine", "get").mockReturnValue(false)
    const adapter = vi.fn(async (config: InternalAxiosRequestConfig) => response(config, 200, session))
    authApi.defaults.adapter = adapter
    renderProtected()

    expect(screen.getByRole("heading", { name: "You’re offline" })).toBeVisible()
    expect(screen.queryByText("Pulse User")).not.toBeInTheDocument()
    expect(adapter).not.toHaveBeenCalled()

    network.mockReturnValue(true)
    act(() => { window.dispatchEvent(new Event("online")) })
    expect(await screen.findByRole("heading", { name: "Pulse User" })).toBeVisible()
    expect(adapter).toHaveBeenCalledTimes(1)
  })

  it("preserves the current session on transient refresh transport failures", async () => {
    useAuthStore.getState().setSession(session)
    authApi.defaults.adapter = vi.fn(async () => { throw new AxiosError("Offline", "ERR_NETWORK") })
    api.defaults.adapter = vi.fn(async (config: InternalAxiosRequestConfig) => unauthorized(config))
    await expect(api.get("/auth/me")).rejects.toThrow("Offline")
    expect(useAuthStore.getState().status).toBe("authenticated")
  })

  it("waits for initial refresh and redirects on failure", async () => {
    useAuthStore.setState({ status: "loading" })
    const adapter = vi.fn(async (config: InternalAxiosRequestConfig) => unauthorized(config))
    authApi.defaults.adapter = adapter
    renderProtected()
    expect(screen.getByRole("status")).toHaveTextContent("Checking your session")
    expect(await screen.findByRole("heading", { name: "Sign in page" })).toBeVisible()
    expect(adapter).toHaveBeenCalledTimes(1)
    expect(useAuthStore.getState().accessToken).toBeNull()
  })

  it("restores a session, then clears tokens and query data after logout", async () => {
    useAuthStore.setState({ status: "loading" })
    const adapter = vi.fn(async (config: InternalAxiosRequestConfig) =>
      config.url === "/auth/refresh" ? response(config, 200, session) : response(config, 204))
    authApi.defaults.adapter = adapter
    renderProtected()
    expect(await screen.findByRole("heading", { name: "Pulse User" })).toBeVisible()
    queryClient.setQueryData(["private"], { data: true })
    await userEvent.click(screen.getByRole("button", { name: "Sign out" }))
    await userEvent.click(await screen.findByRole("button", { name: "Sign out" }))
    expect(await screen.findByRole("heading", { name: "Sign in page" })).toBeVisible()
    expect(useAuthStore.getState().accessToken).toBeNull()
    expect(queryClient.getQueryData(["private"])).toBeUndefined()
    expect(adapter.mock.calls.map(([config]) => config.url)).toEqual(["/auth/refresh", "/auth/logout"])
  })

  it("shares refresh and retries each private request once", async () => {
    useAuthStore.getState().setSession(session)
    const renewed = { ...session, access_token: "new-test-access" }
    const adapter = vi.fn(async (config: InternalAxiosRequestConfig) => response(config, 200, renewed))
    const authenticated = vi.fn(async (config: InternalAxiosRequestConfig) => {
      if (config.headers.get("Authorization") !== "Bearer new-test-access") unauthorized(config)
      return response(config, 200, session.user)
    })
    authApi.defaults.adapter = adapter
    api.defaults.adapter = authenticated
    await Promise.all([api.get("/auth/me"), api.get("/auth/me")])
    expect(adapter).toHaveBeenCalledTimes(1)
    expect(authenticated).toHaveBeenCalledTimes(4)
  })

  it("clears private data when refresh fails without retrying the private call", async () => {
    useAuthStore.getState().setSession(session)
    queryClient.setQueryData(["private"], true)
    const adapter = vi.fn(async (config: InternalAxiosRequestConfig) => unauthorized(config))
    authApi.defaults.adapter = adapter
    api.defaults.adapter = adapter
    await expect(api.get("/auth/me")).rejects.toThrow("Unauthorized")
    await waitFor(() => expect(useAuthStore.getState().status).toBe("anonymous"))
    expect(queryClient.getQueryData(["private"])).toBeUndefined()
    expect(adapter.mock.calls.map(([config]) => config.url)).toEqual(["/auth/me", "/auth/refresh"])
  })

  it("does not refresh twice if the retried private request is still unauthorized", async () => {
    useAuthStore.getState().setSession(session)
    const refresh = vi.fn(async (config: InternalAxiosRequestConfig) => response(config, 200, session))
    const request = vi.fn(async (config: InternalAxiosRequestConfig) => unauthorized(config))
    authApi.defaults.adapter = refresh
    api.defaults.adapter = request
    await expect(api.get("/auth/me")).rejects.toThrow("Unauthorized")
    expect(refresh).toHaveBeenCalledTimes(1)
    expect(request).toHaveBeenCalledTimes(2)
  })
})
