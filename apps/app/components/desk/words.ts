export const list = (names: string[]) => { const n = [...new Set(names)]; return n.length < 2 ? n.join("") : `${n.slice(0, -1).join(", ")} and ${n[n.length - 1]}` }

export const BUTTON = "bg-[var(--desk-accent)] text-[var(--desk-on-accent)] outline-none transition-colors hover:bg-[var(--desk-accent-hover)] focus-visible:ring-2 focus-visible:ring-[var(--desk-link)] focus-visible:ring-offset-2 focus-visible:ring-offset-background"
export const RING = "outline-none focus-visible:ring-2 focus-visible:ring-[var(--desk-link)]"
/** Fixed width, so 0 and O or l and I can't be confused. (`font-mono` names a font this app never loads.) */
export const MONO = "[font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace]"
