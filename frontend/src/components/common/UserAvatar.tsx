export function UserAvatar({ name }: { name: string }) {
  const initials = name.trim().split(/\s+/u).slice(0, 2)
    .map((part) => Array.from(part)[0]).join("").toUpperCase()
  return (
    <span aria-hidden="true" className="grid size-14 shrink-0 place-items-center rounded-2xl bg-indigo-500/15 text-lg font-semibold text-indigo-200">
      {initials}
    </span>
  )
}
