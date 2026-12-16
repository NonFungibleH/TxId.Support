import type { DeskNetwork, DeskTx } from "./types"

const DAY = 86_400_000

/**
 * People ask for help within hours of something going wrong, so the last day
 * leads and the rest waits. A transaction with no date counts as earlier: it
 * is still shown, but never as "in the last 24 hours".
 */
export function splitByDay(txs: readonly DeskTx[], now: number): { today: DeskTx[]; earlier: DeskTx[] } {
  const isToday = (t: DeskTx) => !!t.at && now - Date.parse(t.at) < DAY
  return { today: txs.filter(isToday), earlier: txs.filter(t => !isToday(t)) }
}

/**
 * Networks where the wallet sent so much today that the list stops before the
 * day does (one known to have gaps is said separately). "None failed" would be a claim about transactions nobody read.
 */
export const tooBusy = (networks: readonly DeskNetwork[], now: number): string[] =>
  networks.filter(n => n.status === "read" && !n.complete && !n.behind && !(n.since && now - Date.parse(n.since) >= DAY)).map(n => n.name)
