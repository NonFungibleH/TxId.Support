/** One request to the desk's own route. Every failure comes back as words. */
export async function ask<T>(link: string, body: unknown): Promise<{ ok: true; data: T } | { ok: false; error: string }> {
  try {
    const res = await fetch(`/api/desk/${link}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) })
    const data = (await res.json().catch(() => null)) as (T & { error?: string }) | null
    if (!res.ok || !data) return { ok: false, error: data?.error ?? "That didn't work. Please try again." }
    return { ok: true, data }
  } catch {
    return { ok: false, error: "We couldn't reach TxID. Check your connection and try again." }
  }
}

/**
 * A queue with only so many on the go. Ten failures asked about at once would
 * be refused by the free nodes, and a refusal reads as "couldn't check".
 */
export function inTurns(most: number): <T>(job: () => Promise<T>) => Promise<T> {
  let going = 0
  const waiting: (() => void)[] = []
  return async job => {
    if (going >= most) await new Promise<void>(go => waiting.push(go))
    else going++
    try {
      return await job()
    } finally {
      const next = waiting.shift()
      if (next) next()
      else going--
    }
  }
}
