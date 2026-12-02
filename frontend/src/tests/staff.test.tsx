import { fireEvent, render, screen, waitFor } from "@testing-library/react"
import { MemoryRouter } from "react-router-dom"
import { afterEach, describe, expect, it, vi } from "vitest"

import { AdminPage } from "@/pages/AdminPage"

afterEach(() => vi.unstubAllGlobals())

describe("staff console", () => {
  it("keeps staff data behind dedicated sign-in", async () => {
    const fetcher = vi.fn(async (path: string) => {
      if (path.endsWith("/me")) return Response.json({ detail: "Staff sign-in required" }, { status: 401 })
      return Response.json({}, { status: 500 })
    })
    vi.stubGlobal("fetch", fetcher)
    render(<MemoryRouter><AdminPage /></MemoryRouter>)
    expect(await screen.findByRole("heading", { name: /staff sign-in/i })).toBeVisible()
    expect(fetcher).toHaveBeenCalledTimes(1)
    expect(screen.queryByRole("navigation", { name: "Administration" })).not.toBeInTheDocument()
  })

  it("submits a TOTP with separate credentials and exposes moderator modules", async () => {
    const fetcher = vi.fn(async (path: string) => {
      if (path.endsWith("/me")) return Response.json({}, { status: 401 })
      if (path.endsWith("/login")) return Response.json({ id: "staff-identity", username: "operator", role: "moderator" })
      return Response.json({ identities: 9, messages: 10, open_reports: 3 })
    })
    vi.stubGlobal("fetch", fetcher)
    render(<MemoryRouter><AdminPage /></MemoryRouter>)
    await screen.findByRole("heading", { name: /staff sign-in/i })
    fireEvent.change(screen.getByLabelText("Username"), { target: { value: "operator" } })
    fireEvent.change(screen.getByLabelText("Staff password"), { target: { value: "synthetic fixture" } })
    fireEvent.change(screen.getByLabelText("Authenticator code"), { target: { value: "654321" } })
    const form = screen.getByRole("button", { name: "Sign in" }).closest("form")
    expect(form).not.toBeNull()
    fireEvent.submit(form!)
    await waitFor(() => expect(fetcher).toHaveBeenCalledWith("/api/v1/admin/login", expect.objectContaining({
      method: "POST", credentials: "same-origin", cache: "no-store",
      body: JSON.stringify({ username: "operator", password: "synthetic fixture", code: "654321" }),
    })))
    expect(await screen.findByRole("button", { name: "Reports" })).toBeVisible()
    expect(screen.queryByRole("button", { name: "Audit logs" })).not.toBeInTheDocument()
  })
})
