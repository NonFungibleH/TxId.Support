import type { DeskAnswer, DeskNetwork, DeskTx } from "./types"

/** How many of a customer's transactions with the protocol the page leads with. */
export const LAST = 10

/**
 * Their last ten with this protocol, across its networks, and everything else
 * we read. The ten come from the protocol's contract list: without one there is
 * no telling, so it is simply their last ten. One with no date goes last, never
 * passed off as new.
 */
export function lastTen(networks: readonly DeskNetwork[], haveList: boolean): { ours: DeskTx[]; others: DeskTx[] } {
  const all = networks.flatMap(n => n.txs).sort((a, b) => (b.at ?? "").localeCompare(a.at ?? ""))
  const ours = (haveList ? all.filter(t => t.contractName) : all).slice(0, LAST)
  return { ours, others: all.filter(t => !ours.includes(t)) }
}

/** By transaction: what a closer look found. */
export type Told = Record<string, DeskAnswer>

/** A closer look can find that something marked a success was refused. From then on it is a failure everywhere. */
export const withTold = (networks: readonly DeskNetwork[], told: Told): DeskNetwork[] =>
  networks.map(n => ({ ...n, txs: n.txs.map(t => (!t.failed && told[t.hash]?.outcome === "failed" ? { ...t, failed: true, quiet: true as const } : t)) }))
