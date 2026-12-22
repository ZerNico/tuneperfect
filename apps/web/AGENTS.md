# Website: Agent Guide

tuneperfect.org: landing page, downloads and legal pages. Solid 2 with TanStack Start, server-rendered through Nitro with its Bun preset. No accounts and no API calls.

```bash
bun run dev                # port 3000, needs .env
bun run build && bun run start
```

## Content

- The page exists to show the game and get people to download it. Real screenshots and features, light motion, no toys
- Copy is short and plain, without a marketing tone. app.tuneperfect.org is a website, never call it an app
- Screenshots are in `public/images/shots/`, taken in the game with demo data (Nina, Steve, Rimuru and Max)
- `src/components/home/*-screen.tsx` rebuild game screens that play by themselves, sized in `cqw` inside `Screen`. Keep them matching the real game. No device frames
- Same look as the game: white tags, mode gradients (`gradient-sing|party|lobby|settings`), `stripes`, soft `Glow` backgrounds, no pill buttons

## Code

- Everything also runs on the server: no `window` outside `onSettled` and event handlers. PostHog only loads in the browser
- Animate `transform` and `opacity`, pause off screen with `useInView`, and respect `prefersReducedMotion` (`src/lib/motion.ts`)
- Frame loops work on locals, not on signals they just wrote (`useFrame`)
- `vite.config.ts` dedupes the router packages: Start installs its own copies, and the router's context needs a single one
- `cn`: put `props.class` last, and write pixel sizes after a text colour as `text-[length:11px]`
