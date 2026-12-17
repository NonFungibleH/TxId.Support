import { BadgeCheck } from "lucide-react"

/** Which of the protocol's own contracts a transaction used. */
export function OurContract({ name }: { name: string }) {
  return (
    <span className="font-normal text-muted-foreground"> on {name} <BadgeCheck aria-label="On your contract list" className="inline size-3.5 -translate-y-px text-[var(--desk-good)]" /></span>
  )
}
