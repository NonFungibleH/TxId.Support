import { Check, Coins } from "lucide-react"
import { askFor, PAY, plansFor } from "@/lib/desk/plans"
import { BUTTON, RING } from "./words"

/** What else a team can have. Shown only once its page has been some use to it. */
export function Plans({ name, daily }: { name: string; daily: number }) {
  return (
    <section id="plans" className="mt-16 scroll-mt-6">
      <h2 className="desk-display text-2xl font-semibold">Get more from TxID</h2>
      <p className="mt-1.5 text-muted-foreground">Your page stays yours to use either way. Stop a plan whenever you like.</p>

      <ul className="mt-6 grid gap-4 sm:grid-cols-3">
        {plansFor(daily).map(p => {
          const lead = p.id === "public"
          return (
            <li key={p.id} className={`flex flex-col rounded-2xl border p-5 ${lead ? "border-[var(--desk-accent)] bg-[var(--desk-brand-tint)]" : "border-border bg-card"}`}>
              <h3 className="font-medium">{p.name}</h3>
              <p className="mt-2 flex items-baseline gap-1.5">
                <span className="desk-display text-3xl font-bold">{p.price ? `$${p.price}` : "Free"}</span>
                {p.price > 0 && <span className="text-sm text-muted-foreground">a month</span>}
              </p>
              <ul className="mt-4 flex-1 space-y-2 text-sm text-muted-foreground">
                {p.points.map(point => (
                  <li key={point} className="flex gap-2"><Check aria-hidden className="mt-0.5 size-4 shrink-0 text-[var(--desk-good)]" /> {point}</li>
                ))}
              </ul>
              {p.ask && (
                <a href={askFor(p.name, name)} className={`mt-5 inline-flex h-11 items-center justify-center rounded-xl px-3 text-center text-sm font-semibold ${lead ? BUTTON : `border border-input hover:bg-[var(--desk-raised)] ${RING}`}`}>{p.ask}</a>
              )}
            </li>
          )
        })}
      </ul>

      <div className="mt-4 flex gap-3.5 rounded-2xl border border-[var(--desk-brand-line)] bg-[var(--desk-brand-tint)] p-5">
        <Coins aria-hidden className="mt-0.5 size-6 shrink-0 text-[var(--desk-link)]" />
        <div>
          <h3 className="desk-display text-lg font-semibold">{PAY.title}</h3>
          <p className="mt-1 text-sm text-muted-foreground">{PAY.detail}</p>
        </div>
      </div>

      <p className="mt-5 text-sm text-muted-foreground">
        Want these answers inside your own app? <a href={askFor("TxID in our app", name)} className={`rounded font-medium text-[var(--desk-link)] underline-offset-4 hover:underline ${RING}`}>Talk to us</a>
      </p>
    </section>
  )
}
