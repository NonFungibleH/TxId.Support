"use client"

import { useEffect, useState } from "react"
import type { DeskPulse } from "@/lib/desk/types"
import { ask } from "./ask"
import { list } from "./words"

/** Every network we cover makes a new block within about 12 seconds. */
const STUCK = 180

/** Which networks this page reads, and whether they are up: "is it just them, or is the network down?" */
export function Pulse({ link, names }: { link: string; names: string[] }) {
  const [pulse, setPulse] = useState<DeskPulse[] | null>(null)
  useEffect(() => { void ask<{ pulse: DeskPulse[] }>(link, { pulse: true, opened: true }).then(r => { if (r.ok) setPulse(r.data.pulse) }) }, [link])

  const checks = `Checks ${names.length > 5 ? `${names.length} networks` : list(names)}`
  if (!pulse?.length) return <p>{checks}.</p>

  const stuck = pulse.filter(p => p.seconds !== null && p.seconds > STUCK)
  const silent = pulse.filter(p => p.seconds === null).map(p => p.name)
  const only = pulse.length === 1 ? pulse[0]!.seconds : null
  const fine = !stuck.length && !silent.length
  return (
    <p role="status" className="flex items-baseline gap-2">
      <span aria-hidden className={`size-2 shrink-0 self-center rounded-full ${fine ? "bg-[var(--desk-good)]" : stuck.length ? "bg-[var(--desk-warn)]" : "bg-muted-foreground"}`} />
      <span>
        {fine && only !== null ? `${names[0]} is up. Newest block ${only < 2 ? "just now" : `${only} seconds ago`}.` : fine ? `${checks}. ${pulse.length === 2 ? "Both" : "All"} are up.` : `${checks}.`}
        {stuck.map(p => ` ${p.name} looks stuck: no new block for ${Math.round(p.seconds! / 60)} minutes.`)}
        {silent.length > 0 && ` We couldn't check ${list(silent)} just now.`}
      </span>
    </p>
  )
}
