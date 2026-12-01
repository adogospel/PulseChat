export function messageTextParts(text: string): { text: string; href?: string }[] {
  return text.split(/(https?:\/\/[^\s<>{}"']+)/gi).flatMap((part, index) => {
    if (index % 2 === 0) return [{ text: part }]
    const href = part.replace(/[.,!?;:)\]]+$/, "")
    try {
      const url = new URL(href)
      return [{ text: href, href: url.href }, { text: part.slice(href.length) }]
    } catch {
      return [{ text: part }]
    }
  })
}

export function shouldSendOnEnter(
  key: string, shift: boolean, composing: boolean, desktopKeyboard: boolean,
) {
  return key === "Enter" && !shift && !composing && desktopKeyboard
}

export function nextReadCursor(
  unread: readonly string[], seen: ReadonlySet<string>, missingEarlier: boolean,
) {
  if (missingEarlier) return null
  let cursor = null
  for (const id of unread) {
    if (!seen.has(id)) break
    cursor = id
  }
  return cursor
}
