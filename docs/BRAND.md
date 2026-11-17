# OpenPalm Brand Guidelines — v1.0 (owner-supplied, 2026-11-06)

Tagline: **Private giving. Public proof.**

## Overview
Privacy-first crowdfunding and shared-pledge infrastructure. Independent, credible financial brand for everyday contributors, founders and institutional partners. Built on Midnight Network technology but carries **no Midnight branding**.

## Personality
Trustworthy · sophisticated · human · approachable · confident · minimal · financially credible · technologically capable without looking technical.

## Symbol
Open ring = an "O" and a cupped palm, open at the top (open palm, open system, invitation). Three fingers of different heights = independent pledges/people, separate (privacy) yet rising from one shared base (shared liquidity). Tallest centre finger = upward axis. Single stroke width, round caps. No coins, hearts, locks, chains or gradients.

## Wordmark
"OpenPalm" in Manrope SemiBold (600), outlined, tracking −0.4%. Always exactly **OpenPalm** (never Openpalm, OPENPALM, Open Palm). Cap height ≈ 38% of symbol height; gap symbol→wordmark = 15 units on a 56-unit symbol. Manrope is SIL OFL.

## Assets (`public/brand/`)
| Asset | Use |
|---|---|
| openpalm-logo-light.svg | Primary horizontal logo on light surfaces |
| openpalm-logo-dark.svg | Primary horizontal logo on dark surfaces |
| openpalm-symbol-light/dark.svg | Symbol only: avatars, tight spaces, watermarks (derive from logo files) |
| openpalm-monochrome-light/dark.svg | One-colour print, co-branding |
| openpalm-app-icon-light/dark.svg | App icons, 512 viewBox rounded square |
| favicon.svg, favicon-light/dark.svg | Browser tabs, tiny UI |
Light and dark have identical geometry; only colour differs.

## Light palette
| Name | HEX | Role |
|---|---|---|
| Forest Green | #245C46 | Primary brand colour, symbol on light |
| Deep Forest | #173D30 | Headlines, monochrome logo |
| Warm Ivory | #F7F6F0 | Page background |
| Charcoal | #19231F | Body text, wordmark on light |
| Muted Sage | #B8CEBE | Secondary accent |
| Soft Mint | #DCE9DF | Supporting surfaces |

## Dark palette
| Name | HEX | Role |
|---|---|---|
| Dark Surface | #121A17 | Background |
| Deep Forest | #173D30 | Raised / brand surfaces |
| Muted Sage | #B8CEBE | Symbol, accents |
| Warm White | #F4F3EA | Wordmark, text |

Status colours: Verified **#2F7A5B**, Caution **#B7791F**.
Contrast: Forest/Ivory 7.2:1 · Charcoal/Ivory 14.9:1 · Sage/Dark Surface 10.6:1 · Warm White/Dark Surface 15.9:1 · Sage/Deep Forest 7.2:1 (all AA).

## Typography
Manrope only. Display/headings 600, tracking −2.5% to −3.5%. Body 400 at 16–18px. Labels 700 uppercase +12–14% tracking. **Tabular numerals** for money and counts. Fallback: system-ui, "Segoe UI", sans-serif.

## Monochrome
monochrome-light (Deep Forest) on light; monochrome-dark (Warm White) on dark.

## Clear space / minimum sizes
Clear space x = ⅓ symbol height on every side. Horizontal logo min 80px wide / 20px tall; symbol min 24px; below 24px use the favicon.

## Backgrounds
Light logo on white, ivory, light grey, soft mint. Dark logo on charcoal, deep forest, near-black, dark muted green. Never over busy detail.

## Don'ts
No stretch/squash, rotate, off-palette recolour, shadows, glows, outlines, gradients; wrong-theme logo; busy backgrounds; retyped wordmark; rearranged symbol parts.

## Tagline
"Private giving. Public proof." Manrope 500, sentence case, Forest Green on light / Sage on dark. Never locked into the logo file.

## Favicon
Filled rounded tile, slightly heavier stroke. favicon.svg adapts via prefers-color-scheme; favicon-light = forest tile + ivory symbol; favicon-dark = near-black tile + sage symbol. Never shrink the full logo into a favicon.

## Web implementation
```html
<link rel="icon" href="/favicon.svg" type="image/svg+xml">
<link rel="apple-touch-icon" href="/exports/openpalm-app-icon-light-512.png">
<picture>
  <source srcset="/brand/openpalm-logo-dark.svg" media="(prefers-color-scheme: dark)">
  <img src="/brand/openpalm-logo-light.svg" alt="OpenPalm" height="28">
</picture>
```
Size by height only (`height: 28px; width: auto`). With a class-based theme toggle, render both and show one per theme via CSS.

## Example applications
`docs/brand-preview.html`: navbar (light/dark), campaign card, pledge interface, contributor dashboard, public verification screen.
