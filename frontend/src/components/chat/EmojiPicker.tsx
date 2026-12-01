import catalog from "@emoji-mart/data/sets/15/native.json"
import { useRef, useState } from "react"

import { Input } from "@/components/ui/input"

const labels: Record<string, string> = {
  people: "People", nature: "Nature", foods: "Food", activity: "Activity",
  places: "Travel", objects: "Objects", symbols: "Symbols", flags: "Flags",
}

export default function EmojiPicker({ onSelect }: { onSelect: (emoji: string) => void }) {
  const [category, setCategory] = useState(catalog.categories[0].id)
  const [search, setSearch] = useState("")
  const [tone, setTone] = useState(0)
  const results = useRef<HTMLDivElement>(null)
  const query = search.trim().toLowerCase()
  const terms = query.split(/\s+/)
  const emojis = query
    ? Object.values(catalog.emojis).filter((emoji) => query === emoji.skins[0]?.native
      || terms.every((term) =>
        [emoji.name, ...emoji.keywords].some((word) => word.toLowerCase().includes(term))))
    : (catalog.categories.find((group) => group.id === category)?.emojis ?? [])
      .map((id) => catalog.emojis[id])

  function resetScroll() {
    if (results.current) results.current.scrollTop = 0
  }

  return (
    <div className="grid min-h-0 gap-3">
      <div className="flex min-w-0 gap-2">
        <Input type="search" value={search} aria-label="Search emoji" placeholder="Search emoji"
          onChange={(event) => { setSearch(event.target.value); resetScroll() }} />
        <select value={tone} aria-label="Emoji skin tone"
          onChange={(event) => setTone(Number(event.target.value))}
          className="h-9 rounded-md border border-input bg-popover px-1.5 text-base">
          {["✋", "✋🏻", "✋🏼", "✋🏽", "✋🏾", "✋🏿"].map((emoji, index) =>
            <option key={emoji} value={index}>{emoji}</option>)}
        </select>
      </div>
      {!query && <div aria-label="Emoji categories" className="flex gap-1 overflow-x-auto pb-1">
        {catalog.categories.map((group) => <button type="button" key={group.id}
          aria-pressed={group.id === category}
          className="shrink-0 rounded-md px-2.5 py-2 text-xs hover:bg-white/10 aria-pressed:bg-indigo-500/25 aria-pressed:text-indigo-100"
          onClick={() => { setCategory(group.id); resetScroll() }}>
          {labels[group.id] ?? group.id}
        </button>)}
      </div>}
      <div ref={results} className="chat-scroll h-[min(38dvh,17rem)] overflow-y-auto overscroll-contain pr-1">
        {emojis.length === 0 && <p role="status" className="p-3 text-sm text-muted-foreground">No emoji found.</p>}
        <div className="grid grid-cols-6 gap-1 min-[380px]:grid-cols-8">
          {emojis.map((emoji) => {
            const skin = emoji.skins[tone] ?? emoji.skins[0]
            return <button key={emoji.id} type="button" aria-label={emoji.name} title={emoji.name}
              className="grid aspect-square min-w-0 place-items-center rounded-md text-xl hover:bg-white/10 focus-visible:outline-2 focus-visible:outline-indigo-400"
              onClick={() => onSelect(skin.native)}>{skin.native}</button>
          })}
        </div>
      </div>
    </div>
  )
}
