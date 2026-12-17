import { BUTTON, nextMonth, paidPlans } from "./words"

/** The month's lookups are used. Says when there are more, and how to get them sooner. */
export function LimitReached({ monthly, name }: { monthly: number; name: string }) {
  return (
    <div className="mt-8 rounded-2xl first:mt-0 border border-[var(--desk-brand-line)] bg-[var(--desk-brand-tint)] p-5 sm:p-6">
      <h2 className="desk-display text-xl font-semibold">That&rsquo;s this month&rsquo;s {monthly} lookups used</h2>
      <p className="mt-2 max-w-xl text-muted-foreground">
        You get {monthly} more on {nextMonth(new Date())}. If you need more before then, or you&rsquo;d like customers to check for themselves, we have paid plans. Tell us what you need and we&rsquo;ll set it up with you.
      </p>
      <a href={paidPlans(name)} className={`mt-4 inline-flex h-11 items-center rounded-xl px-5 font-semibold ${BUTTON}`}>Ask about paid plans</a>
    </div>
  )
}
