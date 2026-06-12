# Isla Renn — Folio 2026

A single-page portfolio landing for a fictional UI/UX & interaction designer.
Dark editorial design: oversized Syne display type, a Three.js noise-field hero,
GSAP scroll choreography, and a pinned horizontal work gallery.

## Run it

No build step. Serve the folder with any static server:

```bash
npx http-server designer-portfolio -p 8080
# → http://localhost:8080
```

(Opening `index.html` via `file://` also works, but a server is recommended
so the variable fonts preload correctly.)

## What's inside

| Piece | Where | Notes |
|---|---|---|
| Markup | `index.html` | Single page: hero, marquee, work, about, services, contact |
| Styles | `assets/css/style.css` | Custom properties, fluid `clamp()` type, responsive ≤900px / ≤560px breakpoints |
| Interactions | `assets/js/main.js` | Preloader counter, char/word text splitting, ScrollTrigger reveals, pinned horizontal gallery (desktop only), custom cursor, magnetic CTA, mobile overlay menu, Amsterdam clock |
| WebGL hero | `assets/js/webgl.js` | Fullscreen-quad fbm noise shader (Three.js), mouse parallax, DPR clamp, pauses when hidden/off-screen, removes itself on `prefers-reduced-motion` or WebGL failure |
| Libraries | `assets/vendor/` | gsap 3.12.5, ScrollTrigger, three 0.160 — vendored so the page works offline |
| Fonts | `assets/fonts/` | Syne + Inter variable woff2 (Fontsource) |

## Accessibility & performance

- `prefers-reduced-motion` disables the cursor, grain, WebGL canvas and all animations; counters render final values.
- Split text keeps an `aria-label` with the original string; decorative spans are `aria-hidden`.
- The WebGL loop stops when the tab is hidden or the hero leaves the viewport; pixel ratio is capped at 1.75.
- Verified with headless Chromium at 1440×900, 834×1112 and 390×844: zero console errors and zero horizontal overflow at all three sizes.

All people, projects and clients on the page are fictional.
