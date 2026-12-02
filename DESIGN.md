# DESIGN.md — wildfire-observatory · direction 01: غرفة العمليات التكتيكية
# Proposed tokens derived from the approved direction description; exact mockup values were unavailable. Owner to confirm in screenshots.

## Identity
مرصد حرائق جزائري يعمل كغرفة عمليات تكتيكية: للمواطنين والفرق الميدانية والإدارة.
الشغل الأساسي: بلاغ حريق سريع تحت ضغط، ثم معرفة أين الحريق وأين أذهب، ثم SOS / أرقام الطوارئ الرسمية.

## Personality
هادئ، دقيق، عسكري — لا يصرخ. الخطر في المحتوى (الحريق نفسه، الأرقام الحية) لا في الزخرفة.
كل عنصر له سبب مكتوب (R-31): لو مفيش سبب في سطر واحد، العنصر يتشال.

## Proposed tokens — owner to confirm in screenshots

| Token | Value | Reason |
|---|---|---|
| `--color-page` | `#060a07` | Night field operation |
| `--color-elevated` | `#0b120c` | Panel lift without glow |
| `--color-panel` | `#0e170f` | Dark content surface |
| `--color-phosphor` | `#33ff66` | Primary phosphor signal |
| `--color-amber` | `#ffb000` | Caution signal |
| `--color-danger` | `#ff453a` | Fire / SOS only |
| `--color-text` | `#d9e8d9` | High contrast reading |
| `--color-muted` | `#7d9080` | Secondary readable text |
| `--color-border` | `#1d2b20` | Structural hairlines |
| `--color-focus` | `#33ff66` | Instant visible focus |
| Radius sm / md / lg | 2px / 4px / 6px | Squared tactical hierarchy |
| Latin / digits | "JetBrains Mono", ui-monospace, "SF Mono", Menlo, Consolas, monospace | Precise readouts; local faces only, no shipped font |
| Arabic | system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif | Readable system Arabic; no shipped font or webfont request |

Every colour uses a `:root` token. Phosphor and amber are signals; danger is functional fire/SOS. Labels use the body face, one step smaller, sentence case and untracked.

## Mood
ليل ميداني، تركيز، هدوء تحت ضغط. شاشة تعمل في الظلام وفي الميدان، تقرأ من بعيد.

## Dials (anti-slop Part 3)
- ENERGY 2 — حضور غرفة عمليات من غير صراخ.
- RHYTHM 2 — الرادار والخريطة والبلاغ تركيبات مختلفة، كل شاشة لها شكلها.
- MOTION 1 — ساكن إلا حيث للحركة معنى: كنس الرادار، وتغييرات الحالة الصادقة. لا نبض ولا قفز زخرفي.

## Signature
شاشة الرادار الفسفورية بحلقات المدى المترية وكنس المسح الحي — قلب الهوية، وكل شاشة تتكلم لغته.
الرادار يبقى رادارًا حقيقيًا: حلقات مترية، متجه رياح حي موسوم كمرجع رياح لا كنموذج حريق، الكنس يتوقف بصدق من غير بيانات حية، تلاشي النقاط بعد 30 دقيقة.

## What this direction is NOT
- ليس نسخة من منتج مشهور (R-30) ولا من الشكل الأحمر الداكن القديم الذي رفضه المالك.
- ليس "داكن لأنه تقني" (R-21): الداكن هنا له سبب حقيقي — عمل ميداني وليلي وغرفة عمليات.

## 5-line direction (unslop, for heavy-case treatment)
- Product: مرصد حرائق جزائري للمواطنين والفرق الميدانية.
- Use: الإبلاغ عن حريق في ثوانٍ تحت ضغط، ثم معرفة أين الحريق وأين أذهب.
- Character: غرفة عمليات تكتيكية — عسكري داكن، فسفوري أخضر/كهرماني، خط أحادي، قراءات دقيقة، لا زخرفة.
- Bright spot: الرادار التكتيكي الحقيقي — قلب الهوية.
- Signature: شاشة الرادار الفسفورية بحلقات المدى المترية وكنس المسح الحي + زر SOS كبير لا يغطي أي محتوى.

## Frozen (never changes in this redesign)
Server code, `src/types.ts` shapes, API paths/methods/fields/cookies, WebSocket channels, Leaflet rendering, offline/mesh/session behavior, Arabic/French wording (until parity proven), radar honesty rules.
