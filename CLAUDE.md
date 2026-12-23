# Atlas
Offline desktop travel atlas.
Spec: docs/SPEC.md. Plan: docs/PLAN.md. Decisions: docs/DECISIONS.md.

## Hard rules
- IMPORTANT: no network at runtime. Never add a URL, CDN, remote font,
  or HTTP client to app code. data-build/ is the only place that downloads.
- "Visited" is derived from visits and overrides. Never store a visited flag.
- src/core imports nothing from data, map, ui, features or @tauri-apps.
- The user database changes only through a new file in migrations/.
  Never edit a migration that is already committed.
- UI strings go through t(). No string literals in components.
- MapLibre is v6 (ESM only). Check current docs before using an API from memory.

## Commands
- npm run check       typecheck, vitest, cargo test (atlas-core)
- npm run dev:web     build UI + atlas-devserver on http://127.0.0.1:8787 (Playwright, screenshots)
- npm run tauri dev   the real app (needs WebView libraries)
- npm run e2e         Playwright smoke flow and the offline guard
- make -C data-build dev          reference data, borders, glyphs (no basemap)
- make -C data-build size-report

## Workflow
- One task per commit. Tests first for src/core and crates/atlas-core.
- For UI or map changes, take a Playwright screenshot and look at it
  before saying the task is done.
- If a task needs to depart from SPEC or PLAN, stop and ask.
  Record the outcome in docs/DECISIONS.md.
