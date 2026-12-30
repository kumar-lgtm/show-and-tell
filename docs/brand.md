# The Show and tell brand, in the toolbar

The source is a design file kept outside this repo; `toolbar/brand-art.js` holds the generated art.
Every value the toolbar draws comes from one module, `toolbar/brand.js`.

## The rules

- **Ink and chalk.** The tool surface is ink (`#1D1A2F`) with chalk text
  (`#FFF4E0`). The light theme is paper (`#FFFCF5`) with ink text.
- **One accent: tomato** (`#FF5436`). Primary actions, the reviewer's own
  markers and the selected mode. Text on tomato is ink (5.6:1), never white
  (3.1:1). Tomato as text on ink uses the tint `#FF9C87`; on paper, `#A92B15`.
- **Yellow is keyboard focus** (`#FFC72C`) and nothing else, so focus and
  action never compete. Yellow is 1.5:1 on paper, so the light theme's ring is
  ink.
- **Inbox** uses stacked notes and carries the unsent count. Send and the pickup receipt share the
  footer below the scrolling notes. Questions and agent suggestions live under
  **Needs you**. The header switches between Inbox and Activity on all screen
  sizes. The Inbox button shows progress when the count is clear.
- **Modes** use a filled tile with an inset outline for the active tool. Hover and
  keyboard focus show its name and shortcut. On phones one button opens the
  mode sheet. Menus open above or below the bar and scroll within the available
  height. On short screens, opening a panel while recording leaves the timer
  and Stop button visible.
- **Type.** DM Sans for the interface, Bricolage Grotesque for panel titles, DM
  Mono for selectors and `file:line` only. Text is 12px or larger; sentence case.
- **Shape.** Desktop uses a 38px bar with a 12px radius and 30px buttons
  with an 8px radius. Panels have a 16px radius. Touch buttons keep 44px
  targets inside a 52px bar.
- **Bub** appears beside the status in Inbox and Activity when a listener is
  configured. Headphones mean listening, the pencil means work is underway,
  and raised arms celebrate completed changes. A question mark asks for input,
  pause bars mark a held queue, an exclamation calls attention to a failed run
  and closed eyes with a Z mean offline. Text carries the same meaning. Bub
  is decorative and keeps the original colours. Reduced motion keeps Bub still.
- **The mark** is the Comment mode and the closed bar. Its outline follows the
  text colour; the bubble is always tomato.

## Where it is applied

| Layer | File | How |
|---|---|---|
| Our panels (shadow roots) | `toolbar/ui.js` `baseCSS()` | `--sk-*` custom properties built from `brand.js` |
| The bar and the component's chrome (light DOM) | `toolbar/review-tools.js`, `toolbar/chrome.css.js` | literal brand values; `chrome.css.js` imports the constants |
| Annotation engine | `toolbar/native/` | Show and tell controls and states use the project palette and type. The builder does not rewrite another package’s styles. |
| Fonts | `server/fonts/`, served at `<endpoint>/fonts/` | `brand.js installFonts()` declares them in the page as "ST Sans", "ST Display", "ST Mono" with `font-display: swap`. Where they can't load (a hosted page, a strict CSP) the system stack shows |
| Art | `toolbar/brand-art.js` | generated; see below |

`test/brand.test.mjs` measures the contrast of every text step on both
surfaces and fails if the old indigo or a white-on-tomato pair comes back.

## Regenerating the art

`toolbar/brand-art.js` is generated from eight SVGs exported from the Pen file.
The mark is `mA21m`. Bub's seven poses are listening `ris0t`, working `N7SwQ1`,
question `fhxKd`, paused `P7GntQ`, concerned `ZKs3Z`, cheering `sqUcx` and
asleep `BpTuw`. Export those nodes as SVG into `scripts/brand/svg/`, then run

```bash
node scripts/brand/generate-art.mjs scripts/brand/svg toolbar/brand-art.js
pnpm build
```

The generator strips ids and clip paths so several copies can share a page.
