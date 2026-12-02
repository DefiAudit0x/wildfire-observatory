# Component contracts — wildfire-observatory UI (redesign, direction 01)

Status: live on branch `feat/ui-redesign` (Phases 1–7, 2026-12-01/02). This sheet
records what the redesigned UI promises so a later change can be checked
against it. It is a contract sheet, not a design essay.

## Tokens (`src/index.css`, `:root`)
- Page `#060a07`, elevated `#0b120c`, panel `#0e170f`; text `#d9e8d9`, muted
  `#7d9080`, border `#1d2b20`, control-border `#697d6c`.
- Phosphor `#33ff66` (action/success), amber `#ffb000` (caution/warning),
  danger `#ff453a` (fire/SOS). Focus ring is phosphor.
- Radii: sm 2px / md 4px / lg 6px. Mono stack for Latin/digits; Arabic uses
  the system sans stack (no bundled fonts — CSP blocks webfonts).
- Token VALUES do not change without the owner. A failing pairing is fixed
  by changing the pairing (text colour or tint level), never by inventing a
  token. The 4-level severity scale still uses 3 hues (moderate/high share
  amber) — the owner decides whether an orange token is added.

## Contrast rules (proven, do not regress)
- White text on solid `bg-danger` FAILS (3.41:1) — use `text-on-danger`
  (page colour) on solid danger (5.85:1).
- `bg-success` fails with EITHER text colour on a solid button — use
  `bg-emerald-700` + white text (5.48:1).
- Muted text on a tinted surface must stay ≥ 4.5:1 — on `bg-success/10` use
  `text-success`, not `text-muted` (4.31:1 before the Phase 6 fix).
- Delete-style buttons: `hover:bg-danger/10` + `hover:text-danger` (5.13:1);
  `hover:bg-danger/25` with danger text FAILS (4.41:1).

## Primitives (`src/components/ui/`)
Button, Input, Textarea, Select, Card, Dialog, Tabs, Tooltip, DropdownMenu,
Popover, Skeleton, Alert, Table, Badge, Toast (+ Sonner Toaster). All screens
are built on these. `Textarea`/`Select` are re-exports restyled in `Input`.
`Dialog` owns overlay / focus trap / scroll boundary — no screen may ship a
duplicated fixed overlay (the ReportForm camera Dialog was migrated to it in
Phase 4; the fullscreen tactical HUD was removed with it — restoring it needs
a proper fullscreen Dialog variant, owner decision).

## Rebuilt on primitives (Phases 1–6)
Shell + home (TabBar, HeaderBar, MainContent, SosFab, HomeHub,
TrappedSOSModal), map + radar (InteractiveMap shell only, StatisticsPanel,
WilayaList, EvacuationRadar), reporting + offline (ReportForm presentation
only — hooks under `src/hooks/reportForm/` untouched), teams + guides +
evacuation (TeamPanel, RosterBoard, SafetyGuides, SafeEvacuation), command +
admin (command/*, AdminPanel, admin/*). Leaflet rendering, the radar's data
honesty rules, and the map markers are FROZEN — presentation shells only.

## ToastStack — KEPT
Still live via `App.tsx` + `useToasts` + the Sonner facade. Sonner parity
was NOT proven, so no migration. Do not remove ToastStack without proving
parity first.

## Frozen (never change in a UI phase)
`server/`, `src/types.ts`, API paths/methods/fields/cookies, WebSocket
channels, Leaflet rendering, offline/mesh/session behavior, Arabic/French
wording, radar honesty (metric rings, live wind labelled a wind reference
NOT a fire model, sweep pauses honestly without live data, blip aging).

## Open decisions (owner's call — do not decide in a phase)
- Orange token for the 4-level severity scale (moderate/high share amber).
- Camera HUD: fullscreen Dialog variant vs leaving the HUD removed.
- Frozen Leaflet 🔥/🏠 markers + glow (map scope).
- sloplint re-run after treatment (owner must approve running the script).
- Legacy ephemeral-ID sunset version/date (from PR #216).
- AICopilot removal (needs a product decision; currently unmounted dead code).
- Sonner migration of the toast stream (needs proven parity).

## Gates per phase
lint → build → test:server (1215) → test:react (~1745/1748, known load
flakes only) → storybook:check (183/183) → E2E (16/20, same 4 pre-existing
failures) → screenshots of the NEW look → commit + live-browser push →
remote SHA verification.
