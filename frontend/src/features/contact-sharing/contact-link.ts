export type LinkKind = "contact" | "invite"

export const isLinkCode = (code: string) => /^[A-Za-z0-9_-]{43}$/.test(code)

export function linkTarget(kind: LinkKind, code: string) {
  return { pathname: kind === "contact" ? "/p" : "/invite", hash: "#" + code }
}

export function readSharedLink(value: string, origin: string) {
  try {
    const url = new URL(value.trim(), origin)
    if (url.origin !== origin || url.username || url.password || url.search) return null
    const match = /^\/(p|invite)(?:\/([A-Za-z0-9_-]{43}))?$/.exec(url.pathname)
    if (!match || (match[2] && url.hash)) return null
    const code = match[2] ?? url.hash.slice(1)
    if (!isLinkCode(code)) return null
    return linkTarget(match[1] === "p" ? "contact" : "invite", code)
  } catch {
    return null
  }
}
