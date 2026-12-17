import { BUTTON } from "./words"

/** The day's lookups are used. Says when there are more, and how to get them sooner. */
export function LimitReached({ daily, name }: { daily: number; name: string }) {
  const mail = `mailto:team@txid.support?subject=${encodeURIComponent(`More lookups for ${name}`)}`
  return (
    <div className="mt-8 rounded-2xl first:mt-0 border border-[var(--desk-brand-line)] bg-[var(--desk-brand-tint)] p-5 sm:p-6">
      <h2 className="desk-display text-xl font-semibold">That&rsquo;s today&rsquo;s {daily} lookups used</h2>
      <p className="mt-2 max-w-xl text-muted-foreground">
        You get {daily} more at midnight UTC. If your team needs more than that, or you&rsquo;d like customers to get these answers on your own site, tell us and we&rsquo;ll set it up with you.
      </p>
      <a href={mail} className={`mt-4 inline-flex h-11 items-center rounded-xl px-5 font-semibold ${BUTTON}`}>Ask for more</a>
    </div>
  )
}
