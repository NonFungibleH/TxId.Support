import type { DeskNetwork, DeskTx } from "./types"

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
