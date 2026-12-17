/**
 * A desk in its protocol's own colours, from two of them: the page and the
 * button. Everything else is worked out, and every piece of text is moved until
 * it can be read, because a brand colour is chosen for a logo and not for type.
 *
 * Plain arithmetic, safe in the browser.
 */
type Rgb = [number, number, number]

export const HEX = /^#[0-9a-f]{6}$/
const WHITE: Rgb = [255, 255, 255]
const INK: Rgb = [13, 15, 20]
const DEFAULT = { background: "#0a0c12", accent: "#4f46e5" }

const rgb = (hex: string): Rgb => [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16)) as Rgb
const hex = (c: Rgb) => "#" + c.map(v => Math.round(v).toString(16).padStart(2, "0")).join("")
/** `share` of b into a. */
const mix = (a: Rgb, b: Rgb, share: number): Rgb => a.map((v, i) => v + (b[i]! - v) * share) as Rgb

function luminance(c: Rgb): number {
  const [r, g, b] = c.map(v => { const s = v / 255; return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4 }) as Rgb
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}

export function contrast(a: string, b: string): number {
  const [hi, lo] = [luminance(rgb(a)), luminance(rgb(b))].sort((x, y) => y - x) as [number, number]
  return (hi + 0.05) / (lo + 0.05)
}

/** `c`, moved toward `to` only as far as it takes to be read on every ground. */
function readable(c: Rgb, to: Rgb, grounds: Rgb[], ratio = 4.5): Rgb {
  for (let share = 0; share < 1; share += 0.05) {
    const m = mix(c, to, share)
    if (grounds.every(g => contrast(hex(m), hex(g)) >= ratio)) return m
  }
  return to
}

const hsl = (c: Rgb): string => {
  const [r, g, b] = c.map(v => v / 255) as Rgb
  const max = Math.max(r, g, b), min = Math.min(r, g, b), l = (max + min) / 2, d = max - min
  const s = d === 0 ? 0 : d / (1 - Math.abs(2 * l - 1))
  const h = d === 0 ? 0 : max === r ? ((g - b) / d + 6) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4
  return `${Math.round(h * 60)} ${(s * 100).toFixed(1)}% ${(l * 100).toFixed(1)}%`
}

export interface DeskTheme {
  dark: boolean
  background: string
  /** Overrides for the app's own colour tokens, plus the desk's. */
  vars: Record<string, string>
}

export function deskTheme(accent: string | null, background: string | null): DeskTheme {
  const page = rgb(background && HEX.test(background) ? background : DEFAULT.background)
  const brand = rgb(accent && HEX.test(accent) ? accent : DEFAULT.accent)
  // Whichever of the two reads better, not "is it dark": a mid blue takes white.
  const dark = contrast(hex(page), hex(WHITE)) >= contrast(hex(page), hex(INK))
  // Cards lift off a dark page. On a mid-tone one that costs legibility, so they sink.
  const deep = contrast(hex(page), hex(WHITE)) >= 9
  const text = dark ? (deep ? mix(WHITE, page, 0.04) : WHITE) : INK
  const card = dark ? mix(page, deep ? WHITE : INK, deep ? 0.045 : 0.22) : WHITE
  const grounds = [page, card]
  // White on a brand colour if it is legible at button size, else near-black.
  const onBrand = contrast(hex(brand), hex(WHITE)) >= 3.5 ? WHITE : contrast(hex(brand), hex(INK)) > contrast(hex(brand), hex(WHITE)) ? INK : WHITE
  const tone = (d: string, l: string) => hex(readable(rgb(dark ? d : l), text, grounds))
  // A button the colour of the page is an invisible button.
  const button = contrast(hex(brand), hex(page)) >= 1.35 ? brand : mix(brand, text, 0.25)
  return {
    dark,
    background: hex(page),
    vars: {
      "--background": hsl(page), "--foreground": hsl(text),
      "--card": hsl(card), "--card-foreground": hsl(text),
      "--muted": hsl(mix(page, text, 0.08)), "--muted-foreground": hsl(readable(mix(text, page, 0.4), text, grounds)),
      "--border": hsl(mix(page, text, 0.14)), "--input": hsl(mix(page, text, 0.24)),
      "--desk-accent": hex(button), "--desk-on-accent": hex(onBrand),
      "--desk-accent-hover": hex(mix(button, onBrand === WHITE ? INK : WHITE, 0.12)),
      "--desk-link": hex(readable(brand, text, grounds)),
      "--desk-tint": hex(mix(card, brand, dark ? 0.1 : 0.06)), "--desk-tint-border": hex(mix(card, brand, 0.32)),
      "--desk-bad": tone("#f87171", "#c81e1e"), "--desk-good": tone("#34d399", "#047857"), "--desk-warn": tone("#fbbf24", "#92400e"),
    },
  }
}
