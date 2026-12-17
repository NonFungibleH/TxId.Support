/**
 * How the support pages are being used, worked out from counts alone. Pure, and
 * shared by the figures at the top of /admin/desks and the ones for each page.
 */
export interface UsageRow {
  desk: string
  /** "2026-12-17", in UTC. */
  day: string
  kind: string
  outcome: string
  result: string | null
  chain: string | null
  code: string | null
  slow: boolean | null
  n: number
}

export interface Ranked { key: string; label: string; n: number }
export interface Names { chains: Record<string, string>; reasons: Record<string, string> }

export interface Usage {
  lookups: number
  opened: number
  copied: number
  /** Our own example tried, and lookups wanted after the month's were used up. */
  examples: number
  limited: number
  /** Lookups that got an answer. "Nothing had failed" is one; a silent network isn't. */
  answered: number
  /** Out of the answers we timed, how many came within five seconds. */
  quick: number
  timed: number
  days: { day: string; n: number }[]
  looked: Ranked[]
  found: Ranked[]
  reasons: Ranked[]
  networks: Ranked[]
}

const LOOKUPS = new Set(["wallet", "transaction", "contract"])
const LOOKED: Record<string, string> = { wallet: "A customer's wallet", transaction: "One transaction", contract: "Is this address ours?" }
const FOUND: Record<string, string> = {
  failed: "It failed, and why", refused: "Refused, but shown as successful", worked: "It had worked", waiting: "Still waiting", missing: "Transaction not found",
  silent: "Couldn't check", other_network: "It was on another network", clean: "Nothing had failed", ours: "Yes, that address is ours", unlisted: "Address not on the list",
}

/** Shorter names for the reasons seen most. The rest use the registry's own. */
export const REASONS: Record<string, string> = {
  "TXID-2001": "Not enough for the network fee", "TXID-2003": "Ran out of gas", "TXID-2005": "Not enough of the token", "TXID-4001": "App not approved for that amount",
  "TXID-4002": "The token refused the transfer", "TXID-4003": "Wallet not allowed to do that", "TXID-5001": "Price moved too far (slippage)", "TXID-5002": "Amount too small",
  "TXID-5003": "Not enough in the pool", "TXID-5004": "Took too long (deadline)", "TXID-5005": "Paused by the protocol", "TXID-5008": "Against the protocol's rules",
  "TXID-5009": "Something changed just before", "TXID-5010": "A limit was reached", "TXID-5012": "Not enough collateral", "TXID-9001": "The contract gave no reason",
  "TXID-9002": "A reason we can't name yet",
}

const DAY = 86_400_000
export const dayBefore = (today: string, n: number) => new Date(Date.parse(`${today}T00:00:00Z`) - n * DAY).toISOString().slice(0, 10)

/** Rows for a network: the ones that say so, and the older ones that can only have been it. */
export function onNetwork(rows: UsageRow[], chain: string | null, chainsOf: (desk: string) => string[]): UsageRow[] {
  if (!chain) return rows
  return rows.filter(r => r.chain === chain || (r.chain === null && chainsOf(r.desk).length === 1 && chainsOf(r.desk)[0] === chain))
}

export function summarise(rows: UsageRow[], period: number, today: string, names: Names): Usage {
  const from = dayBefore(today, period - 1)
  const within = rows.filter(r => r.day >= from && r.day <= today)
  const lookups = within.filter(r => LOOKUPS.has(r.kind))
  const sum = (rs: UsageRow[]) => rs.reduce((s, r) => s + r.n, 0)
  const rank = (rs: UsageRow[], keyOf: (r: UsageRow) => string | null, label: (k: string) => string): Ranked[] => {
    const by = new Map<string, number>()
    for (const r of rs) { const k = keyOf(r); if (k) by.set(k, (by.get(k) ?? 0) + r.n) }
    return [...by].map(([key, n]) => ({ key, label: label(key), n })).sort((a, b) => b.n - a.n || a.label.localeCompare(b.label))
  }
  const perDay = new Map<string, number>()
  for (const r of lookups) perDay.set(r.day, (perDay.get(r.day) ?? 0) + r.n)
  const timed = lookups.filter(r => r.slow !== null)
  return {
    lookups: sum(lookups), opened: sum(within.filter(r => r.kind === "opened")), copied: sum(within.filter(r => r.kind === "reply_copied")),
    examples: sum(within.filter(r => r.kind === "example")), limited: sum(within.filter(r => r.kind === "limited")),
    answered: sum(lookups.filter(r => r.outcome !== "unanswered")), quick: sum(timed.filter(r => !r.slow)), timed: sum(timed),
    days: Array.from({ length: period }, (_, i) => dayBefore(today, period - 1 - i)).map(day => ({ day, n: perDay.get(day) ?? 0 })),
    looked: rank(lookups, r => r.kind, k => LOOKED[k] ?? k), found: rank(lookups, r => r.result, k => FOUND[k] ?? k),
    // A failure in a wallet is explained when it is opened, so those count here too.
    reasons: rank(within.filter(r => r.kind === "transaction" || r.kind === "detail"), r => r.code, k => names.reasons[k] ?? k),
    networks: rank(lookups, r => r.chain, k => names.chains[k] ?? k),
  }
}

export type UsedFilter = "all" | "used" | "week" | "limited" | "opened" | "unopened"
export type Sort = "name" | "used" | "recent" | "newest"
export interface Filters { text: string; chain: string | null; used: UsedFilter; stage: string | null; sort: Sort }

interface Listed { id: string; name: string; chains: string[]; stage: string; contracts: readonly unknown[]; lookupsAll: number; lookups7d: number; openedAll: number; limitedAll: number; lastUsedAt: string | null; createdAt: string }

/** `openedAll` is only counted from when the database was updated, so any use at all also means opened. */
export const wasOpened = (d: Pick<Listed, "openedAll" | "lookupsAll">) => d.openedAll > 0 || d.lookupsAll > 0

/** Not a stage of its own: it goes as soon as the page has a contract list. */
export const NOT_READY = "not_ready"
/**
 * Where a team is. A page with no contract list can't say whether an address is
 * theirs, so nobody should be sent it yet. Once they have been, that is what shows.
 */
export const statusOf = (d: Pick<Listed, "stage" | "contracts">) => (d.stage === "ready" && d.contracts.length === 0 ? NOT_READY : d.stage)

export function pick<T extends Listed>(desks: T[], f: Filters, chainName: (id: string) => string): T[] {
  const q = f.text.trim().toLowerCase()
  const keep = desks.filter(d =>
    (!q || d.name.toLowerCase().includes(q) || d.chains.some(c => chainName(c).toLowerCase().includes(q))) &&
    (!f.chain || d.chains.includes(f.chain)) && (!f.stage || statusOf(d) === f.stage) &&
    (f.used === "all" || (f.used === "used" ? d.lookupsAll > 0 : f.used === "week" ? d.lookups7d > 0 : f.used === "limited" ? d.limitedAll > 0 : f.used === "opened" ? wasOpened(d) && d.lookupsAll === 0 : !wasOpened(d))))
  const by: Record<Sort, (a: T, b: T) => number> = {
    name: () => 0, used: (a, b) => b.lookupsAll - a.lookupsAll || b.openedAll - a.openedAll,
    recent: (a, b) => (b.lastUsedAt ?? "").localeCompare(a.lastUsedAt ?? ""), newest: (a, b) => b.createdAt.localeCompare(a.createdAt),
  }
  return keep.sort((a, b) => by[f.sort](a, b) || a.name.localeCompare(b.name, "en", { sensitivity: "base" }))
}
