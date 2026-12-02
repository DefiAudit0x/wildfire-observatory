# .unslop-anything/chart.md — standing chart for wildfire-observatory (direction 01, live)

Source: unslop-anything skill (erkamyaman/unslop-anything, MIT). This chart is the project's standing context for the skill's review/treat workflow. Written by Muse from the repo + the redesign program plan; placed in the repo on the redesign branch in Phase 1 and finalised in Phase 7.

## Platforms / stack
- Web app (React 19 + Vite, TypeScript strict, Tailwind). Arabic-first, RTL, with French toggle. No URL routing — tabs via `activeTab`.
- Ships to phone browsers and desktop. Emergency / public-safety app, not a marketing site.
- Server: Node (Express-style, `server/`), Firestore-backed; server code is FROZEN for the redesign.

## Top tasks (what people come to do)
1. Report a wildfire (بلاغ حريق) — fast, under stress, possibly bad connectivity.
2. Check the map + evacuation radar + live stats (where is the fire, where do I go).
3. Send an SOS / call emergency contacts.
4. Field teams: check in, see assignments. Admins: manage staff, safe zones, audit log.

## Brand decisions (Ask first — do NOT change without the owner)
- The visual identity itself is under redesign by owner decision (2026-12-01): the old dark-red look is rejected; the owner CHOSE direction **01 غرفة العمليات التكتيكية** on 2026-12-01 ~20:39 CET (after Muse's recommendation). Its tokens are the design input — DESIGN.md at the repo root (proposed token table derived from the approved direction; the owner reviews values in the phase screenshots and can correct any of them). Dials: ENERGY 2 / RHYTHM 2 / MOTION 1.
- Radar must stay a REAL radar: metric range rings, live wind vector labelled a wind reference NOT a fire model, sweep pauses honestly without live data, blip aging past 30 min. Never dumb it down.
- Arabic/French wording stays as-is until parity is proven.

## Accepted exceptions
- None yet. (Dark theme is NOT an exception — it is the thing being redesigned.)
- Map tiles render dark in sandbox screenshots (external tiles can't load there); they load normally on the live site. Not a UI defect.

## Off limits
- Server code, `src/types.ts` shapes, API paths/methods/fields/cookies, WebSocket channels, Leaflet rendering, offline/mesh/session behavior.
- Never move/remove/redefine a frequently used control, gesture, or URL without asking.
- Never invent or polish data, metrics, or stats. Numbers in mockups are illustrative only.

## Visits
- Visits: on. First visit = the redesign review 2026-12-01 (unslop review 15/24, Hallmark audit Floor 9/16 FAIL, anti-slop audit Gate FAIL — reports in `~/workspace/wildfire-ui-redesign/`). Treatment = the 7-phase redesign on branch `feat/ui-redesign`, direction 01.
