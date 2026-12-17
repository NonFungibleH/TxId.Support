export const list = (names: string[]) => { const n = [...new Set(names)]; return n.length < 2 ? n.join("") : `${n.slice(0, -1).join(", ")} and ${n[n.length - 1]}` }

/** "1 January": when the month's lookups start again. In UTC, as they're counted. */
export const nextMonth = (now: Date) => new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1)).toLocaleDateString("en-GB", { day: "numeric", month: "long", timeZone: "UTC" })

/** No prices on the page: what a team needs comes first, and it is a conversation. */
export const paidPlans = (team: string) => `mailto:team@txid.support?subject=${encodeURIComponent(`Paid plans for ${team}`)}`

export const BUTTON = "bg-[var(--desk-accent)] text-[var(--desk-on-accent)] outline-none transition-colors hover:bg-[var(--desk-accent-hover)] focus-visible:ring-2 focus-visible:ring-[var(--desk-link)] focus-visible:ring-offset-2 focus-visible:ring-offset-background"
export const RING = "outline-none focus-visible:ring-2 focus-visible:ring-[var(--desk-link)]"
/** Addresses, hashes and codes. The face is set in app/desk/desk.css. */
export const MONO = "desk-mono"
