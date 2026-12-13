# Shared design system

Implement the requested primitives in `frontend/src/ui`, retaining React 19, CSS Modules and Lucide. No existing headless UI library is installed; use native form controls, native dialog modality and explicit keyboard handling rather than adding dependencies. Centralize visual values in tokens.css and responsive thresholds in tokens.ts. Expose all primitives through one public barrel. Migrate shared authentication controls as proof of adoption. Add a lazy, development-only showcase at /dev/design-system. Verify form semantics, overlays, menus, tabs, notifications and responsive rendering with targeted tests, lint and TypeScript/build. Existing business services remain unchanged.

Modal dialogs use browser focus containment/inertness, Escape handling, focus return and scroll locking. Native inputs preserve platform keyboard semantics. Menus support arrows, Home/End, Escape and typeahead. Tabs implement roving tab stops. Toasts use live regions and dismiss controls. Showcase contains all primitives and their disabled/loading/error states.

## Delivered

- All 25 requested primitives exported through `frontend/src/ui/index.ts`; tokens in tokens.css/tokens.ts, API/adoption guide in ui/README.md.
- Development-only lazy showcase at `/dev/design-system`. Shared auth fields and submit controls migrated to the public UI entry point.
- Five focused UI tests plus eight existing App tests passed. Lint and TypeScript/production build passed. Browser checks on Edge passed at 1440, 768 and 390px with modal focus containment, Escape/return, drawer, menu, tooltip, toast and reduced motion. Desktop/mobile screenshots inspected in `.artifacts/design-system`.
- Browser test initially found Shift+Tab focus leaving a native modal; explicit Tab wrapping fixed it and the same test passed. Lint findings were fixed before final validation.
- No backend or dependency changes. Existing hls.js chunk-size warning remains; this task does not change video bundling. Legacy page controls beyond the shared auth forms retain their existing implementation and can migrate through the documented public API.
