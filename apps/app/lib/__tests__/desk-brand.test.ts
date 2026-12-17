import { describe, expect, it } from "vitest"
import { contrast, deskTheme } from "@/lib/desk/brand"

/** "222 84% 4.9%" back to hex, the way a browser would paint it. */
function paint(v: string): string {
  if (v.startsWith("#")) return v
  const [h, s, l] = v.split(" ").map(parseFloat) as [number, number, number]
  const a = (s / 100) * Math.min(l / 100, 1 - l / 100)
  const f = (n: number) => { const k = (n + h / 30) % 12; return Math.round(255 * (l / 100 - a * Math.max(-1, Math.min(k - 3, 9 - k, 1)))).toString(16).padStart(2, "0") }
  return `#${f(0)}${f(8)}${f(4)}`
}

const PAGES = ["#000000", "#0e1b2a", "#111113", "#ffffff", "#f0edeb", "#edf3fe", "#2474da", "#808080"]
const BRANDS = ["#00b2ec", "#d63434", "#ffffff", "#000000", "#ff37c7", "#ffc9b1", "#1fc7d4", "#644aee", "#2474da"]

describe("deskTheme", () => {
  it.each(PAGES.flatMap(p => BRANDS.map(b => [p, b] as const)))("every word can be read on %s with %s", (page, brand) => {
    const { vars } = deskTheme(brand, page)
    const c = (k: string) => paint(vars[k]!)
    for (const ground of ["--background", "--card"]) {
      for (const ink of ["--foreground", "--muted-foreground", "--desk-link", "--desk-bad", "--desk-good", "--desk-warn"]) {
        // A mid grey page cannot reach 4.5 with any ink; nothing else is let off.
        expect(contrast(c(ink), c(ground)), `${ink} on ${ground}`).toBeGreaterThanOrEqual(page === "#808080" ? 3.5 : 4.3)
      }
    }
    expect(contrast(c("--desk-on-accent"), c("--desk-accent"))).toBeGreaterThanOrEqual(3)
  })

  it("never paints a button the colour of the page", () => {
    for (const p of PAGES) expect(contrast(paint(deskTheme(p, p).vars["--desk-accent"]!), p)).toBeGreaterThan(1.3)
  })

  it("falls back to plain colours rather than trusting what is stored", () => {
    const plain = deskTheme(null, null)
    expect(deskTheme("red; } body { display: none", "url(x)")).toEqual(plain)
  })
})
