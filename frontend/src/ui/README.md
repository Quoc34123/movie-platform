# Movie Platform UI

Use `src/ui/index.ts` as the public entry point for all new page controls. Retain feature CSS Modules for layout and use the shared tokens for visual values. Existing authentication fields and submit actions already consume these primitives; remaining legacy page controls can migrate incrementally without changing business behavior. No new runtime dependencies were added.

```tsx
import { Button, Dialog, Input, ErrorState } from '../../ui'

<Input label="Email" type="email" required error={emailError} />
<Button type="submit" loading={saving}>Save</Button>
<ErrorState onRetry={reload} />
```

## Tokens

`tokens.css` is the canonical source for colors, font sizes/weights/line heights, spacing, radii, shadows, animation durations/easing, control sizes and z-index layers. Use `var(--space-4)` rather than repeating pixel values. Layout spacing follows an 8px rhythm with 4px increments for compact controls. `tokens.ts` owns breakpoint thresholds and typed `mediaQueries` for matchMedia; CSS custom properties cannot be evaluated inside media queries. Prefer intrinsic grids/container sizing when possible. Reduced motion disables shared animations.

Motion uses CSS only: `--duration-fast` (180ms) for interaction, `--duration-normal` (300ms) and `--duration-slow` (400ms) for components, and `--duration-cinematic` (650ms) for hero artwork/copy. Prefer opacity/transform and the shared easing tokens. `motion.css` provides page content entry without remounting routes or video. Native dialog exit progressively enhances browsers supporting discrete display/overlay transitions; closing and focus restoration remain immediate. Home scroll reveal uses view timelines when supported and never makes content fully invisible. Reduced motion disables shimmer, decorative transforms and smooth scrolling. Do not introduce JS dismissal timers, forced per-frame layout reads or persistent `will-change` layers.

## Components

| Group | Exports |
| --- | --- |
| Actions | Button, IconButton |
| Forms | Input, Textarea, Select, Checkbox, RadioGroup, Switch |
| Information | Badge, Tooltip, Avatar |
| Navigation | Dropdown, Tabs, Accordion, Pagination |
| Overlays | Dialog, Drawer, ConfirmDialog |
| Feedback | Toast, ToastRegion, Skeleton, Spinner, ProgressBar, EmptyState, ErrorState |

Buttons default to `type="button"`; form submit actions must set `type="submit"`. Loading buttons expose aria-busy and prevent repeated actions. IconButton requires a label. Native input props, including React 19 refs, pass through field primitives. Error text is associated with the control through aria-describedby and aria-invalid. RadioGroup provides native radio keyboard behavior; use a unique name per group. Switch uses a native checkbox with switch semantics. Consumers own validation rules and asynchronous error state.

Dialog/Drawer are controlled by `open` and `onOpenChange`. Native modality makes background content inert; explicit Tab wrapping retains focus and closing restores the trigger. Escape and backdrop clicks close unless closeDisabled is true. Use `initialFocusRef` for deliberate focus placement. ConfirmDialog delegates asynchronous work to its caller; set loading until the operation settles, catch errors and render accessible error feedback. Browsers must support HTMLDialogElement.showModal (current Chrome/Edge/Firefox/Safari).

Dropdown is an action menu (not a form select): Arrow keys/Home/End move focus, printable keys jump to an initial, Enter selects, Escape restores trigger focus and Tab exits. Disabled actions cannot be selected. Tabs support controlled or uncontrolled selection and horizontal arrows/Home/End. Accordion uses native details/summary disclosure semantics. Tooltip requires a focusable child that forwards aria-describedby (Button/IconButton do); keep essential instructions visible rather than only in tooltips. Escape dismisses the tooltip while preserving focus.

Toast is controlled and persistent until dismissed; no timer can interrupt reading. Render a bounded list of Toast items inside ToastRegion and remove each through onDismiss. Error toasts are assertive alerts; other tones use polite status announcements. Avatar falls back to initials on image failure. Pagination uses numbered pages; retain existing cursor-based Load more behavior for APIs that do not expose totals. ProgressBar clamps invalid ranges.

## Development verification

Visit `/dev/design-system` on the Vite server. The showcase is lazy-loaded only under `import.meta.env.DEV`; Vite removes it from production output. It includes every primitive, disabled/loading/error examples and working interactions.

```powershell
npm.cmd --prefix frontend test -- src/ui/ui.test.tsx src/App.test.tsx
npm.cmd --prefix frontend run lint
npm.cmd --prefix frontend run build
cd frontend
node tests/design-system.mjs
```

Browser verification reuses the installed Playwright dependency and Edge. Set DESIGN_SYSTEM_URL to override the local development URL. It checks native modal focus/Escape/return, drawer, menu navigation, tooltip dismissal, toast dismissal, 768/390px overflow and reduced motion; screenshots are saved in `.artifacts/design-system`. This is targeted accessibility verification, not a complete screen-reader audit.
