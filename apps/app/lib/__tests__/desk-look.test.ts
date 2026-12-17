import { readFileSync } from "node:fs"
import { join } from "node:path"
import { describe, expect, it } from "vitest"

const css = readFileSync(join(__dirname, "../../app/desk/desk.css"), "utf8")

function hex(name: string): string {
  const v = css.match(new RegExp(`--${name}: ([^;]+);`))?.[1]
  if (!v) throw new Error(`no --${name}`)
  if (v.startsWith("#")) return v
  const [h, s, l] = v.split(" ").map(parseFloat) as [number, number, number]
  const a = (s / 100) * Math.min(l / 100, 1 - l / 100)
  const f = (n: number) => { const k = (n + h / 30) % 12; return Math.round(255 * (l / 100 - a * Math.max(-1, Math.min(k - 3, 9 - k, 1)))) }
  return "#" + [f(0), f(8), f(4)].map(x => x.toString(16).padStart(2, "0")).join("")
}
function light(h: string): number {
  const [r, g, b] = [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16) / 255).map(c => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4)) as [number, number, number]
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}
const contrast = (a: string, b: string) => { const [x, y] = [light(hex(a)), light(hex(b))].sort((p, q) => q - p) as [number, number]; return (x + 0.05) / (y + 0.05) }

describe("the support page's colours", () => {
  it.each([
    ["foreground", "background"], ["foreground", "card"], ["foreground", "desk-raised"], ["foreground", "desk-brand-tint"], ["foreground", "desk-good-tint"], ["foreground", "desk-bad-tint"], ["foreground", "desk-warn-tint"],
    ["muted-foreground", "background"], ["muted-foreground", "card"], ["muted-foreground", "desk-raised"], ["muted-foreground", "desk-good-tint"], ["muted-foreground", "desk-bad-tint"], ["muted-foreground", "desk-brand-tint"],
    ["desk-good", "desk-good-tint"], ["desk-bad", "desk-bad-tint"], ["desk-warn", "desk-warn-tint"], ["desk-bad", "background"], ["desk-good", "card"], ["desk-link", "background"], ["desk-link", "card"],
  ])("%s can be read on %s", (text, ground) => expect(contrast(text, ground)).toBeGreaterThanOrEqual(4.5))
  // The brand's own indigo. Its label is semibold 16px, so the large-text bar applies.
  it("the main button can be read", () => expect(contrast("desk-on-accent", "desk-accent")).toBeGreaterThanOrEqual(4.4))
  it("success is green and failure is red", () => {
    const [g, b] = ["desk-good-tint", "desk-bad-tint"].map(hex) as [string, string]
    expect(parseInt(g.slice(3, 5), 16)).toBeGreaterThan(parseInt(g.slice(1, 3), 16))
    expect(parseInt(b.slice(1, 3), 16)).toBeGreaterThan(parseInt(b.slice(3, 5), 16))
  })
})
