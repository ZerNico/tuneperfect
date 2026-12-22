# Shared Solid Helpers: Agent Guide

The game and companion import `@tuneperfect/solid/crop` and `@tuneperfect/solid/virtual` directly from TypeScript. Keep these primitives independent of either app's stores, styling and navigation. Read `node_modules/solid-js/CHEATSHEET.md` before changing reactive code.

- Crop coordinates are canvas pixels. The apps own input mapping, image dimensions and encoding.
- The TanStack Virtual bridge supports window and element scrolling. Recheck both when updating `@tanstack/virtual-core`, especially `_didMount` and `_willUpdate`.
- Run `bun run test` and `bun run typecheck` here. Vitest uses Solid's browser build so effects and teardown run.
