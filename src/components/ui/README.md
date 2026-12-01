# Foundation contracts

These are opt-in, source-owned primitives. Existing screens, ConfirmDialog,
ToastStack and useToasts are unchanged. Import components by their module path;
PrimitiveExamples is workshop/test-only. No API or shared domain type is imported.

## Direction and appearance

Set `dir="rtl" lang="ar"` or `dir="ltr" lang="fr"` on the application root.
Pass `dir` explicitly to portal-based Dialog, Tooltip, Popover and DropdownMenu
when the surrounding container differs from the document direction. Tabs accepts
Radix `dir`. Forms inherit direction and support explicit `dir` on their wrapper.
All new CSS uses logical padding, margins and insets. Symmetric Tailwind `px`/`py`
utilities compile to padding-inline/padding-block. There are no new font downloads.

Token definitions are in src/index.css. `page`, `panel`, `elevated`, `foreground`,
`muted`, `subtle`, `border`, `danger`, `danger-bright`, `danger-text`, `warning`,
`success`, `info`, `on-danger`, `on-semantic`, `focus` are Tailwind color names.
Use white on danger (#dc2626), dark on warning/success/info solid fills, and
light semantic text on dark surfaces. Bright red (#ef4444) is an accent rather
than a white-text background. `border-subtle` is decorative, not a control boundary.
Focus tokens are root CSS custom properties; all controls retain focus-visible.
The existing global prefers-reduced-motion rule applies to spinners and Skeleton.

## Public props

Wrappers retain the HTML/Radix props declared in their exported prop types. Text content and accessible labels are caller-owned.

| Module | Contract |
| --- | --- |
| Button | variant primary/danger/secondary/ghost/destructive; size sm/md/lg/icon; loading, loadingLabel, disabled, iconOnly, asChild, children. iconOnly requires aria-label; icon size also validates its label at runtime. Use asChild with an enabled interactive child; use the native button for loading/disabled actions. |
| Input / Textarea / Select | Required label; optional description, error, loading, wrapperClassName; native value/defaultValue/onChange/disabled/dir/ref. IDs and aria-describedby are generated; existing descriptions are merged. Select uses native options and keyboard behavior. |
| Card | variant page/elevated/status; native div props. CardTitle and CardDescription provide heading/body text. |
| Dialog | Radix open/defaultOpen/onOpenChange/modal; required title/description/closeLabel/children; optional trigger, dir, suppressEscape, onCancel, className. onCancel runs for a requested close, including close button/overlay/Escape. Radix traps focus, handles Escape and returns focus; a programmatic open without a trigger restores the previously focused element. Do not attach useModalA11y as a second trap. |
| Tabs | Radix Root props including dir, value/defaultValue/onValueChange/orientation; TabsList requires an accessible label, TabsTrigger requires value, TabsContent requires value. Arrow navigation follows direction. |
| Tooltip | content, children, dir, open/defaultOpen; child must have its own accessible name and forward its ref. TooltipProvider is also exported. |
| DropdownMenu | Radix Root props including dir; required trigger/label/children. Nonmodal by default, keeping the trigger and page accessible while roving menu focus handles keyboard navigation. DropdownMenuItem supports onSelect, disabled and keyboard selection. Label and Separator exports are available. |
| Popover | Radix Root props; required trigger/label/closeLabel/children; optional dir. Focus and Escape handled by Radix. |
| Skeleton | required label; native div props; status/aria-busy, hidden label text and reduced-motion-compatible animation. |
| Alert | required title; variant info/success/warning/danger; native div props. Danger announces alert; other variants are status regions. |
| Table | responsive scroll (default) or list; native table props; containerClassName. Compose TableCaption/Header/Body/Row/Head/Cell. Always supply a caption or aria-label. List mode requires data-label on EVERY cell and retains explicit table roles when CSS stacks rows. |
| Badge | variant severity/status/role/coverage (classification); tone danger/warning/success/info/neutral (color); native span props and caller-owned visible status wording. |
| Toast | Toaster wraps Sonner with dark tokens, 4-second duration, three visible messages and z-index 3000; accepts Sonner props including dir and containerAriaLabel. `toast` exposes Sonner's API for opt-in future screens. `ToastStackAdapter({toasts})` and `useToasts(autoDismissMs=4000)` are an exact compatibility facade over legacy exports. This intentionally retains the legacy renderer rather than approximating its live region/timers with Sonner. Do not mount two renderers for the same message stream. |

## Workshop and checks

`npm run storybook` starts the workshop. `npm run storybook:build` builds it.
Every primitive has Arabic RTL and French LTR stories. The toolbar changes direction
and document language. The a11y addon runs in the real browser, including contrast.
`npm run storybook:check` serves the static build on an ephemeral localhost port,
scans all 30 stories with Chromium/axe including contrast and open overlays, and
checks the mobile table. It needs an installed Playwright Chromium browser.
`tests/a11y/axe-primitives.test.tsx` scans each primitive with its overlays open in
both directions. It excludes contrast (jsdom has no layout) and landmark placement
(a component is not a whole page). Interaction tests cover dialog focus, Escape,
restoration, directional tabs, fields, loading buttons and toast contract parity.

Screen migrations, changes to wording, server/contracts, new charts and motion
libraries are outside this phase. Do not run a shadcn generator over these files
without reviewing its proposed replacement and preserving the local contracts.
