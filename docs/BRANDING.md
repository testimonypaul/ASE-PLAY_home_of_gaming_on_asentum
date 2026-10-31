# ASE-PLAY brand guide

**Brand name:** ASE-PLAY (always written in capitals with the hyphen)
**Website:** https://ase-play.fun
**Tagline:** GAMES · PREDICTIONS · CASINO
**Slogan:** One platform. Endless possibilities.

## Colours
| Use | Colour |
|---|---|
| Background | `#050a1a` (very dark navy) |
| Primary accent | cyan `#22d3ee` to `#00e5ff` |
| Secondary accent | blue-violet `#6e5aff` |
| Text | white `#ffffff`, soft grey-blue `#aab8d4` |

## Logo files (`public/`)
| File | Use |
|---|---|
| `ase-play-logo-icon.png` | The "A" mark. Site header. |
| `ase-play-logo-full.png` | Mark + wordmark + tagline stacked. Hero section. |
| `ase-play-logo-horizontal.png` | Mark + wordmark + tagline side by side. Headers, emails, documents. |
| `ase-play-wordmark.png` | The "ASE-PLAY" text only. |
| `favicon.ico`, `favicon-16/32/48.png`, `apple-touch-icon.png`, `icon-192.png`, `icon-512.png` | Browser tab, phone home screen, installable app icon. |
| `og-image.png` (1200x630) | Link previews on X, Telegram, Discord, etc. |
| `brand/telegram-avatar.png`, `brand/x-avatar.png`, `brand/x-header.png` | Social profile images. |
| `brand/ase-play-app-icon.png` (1024) | Master app icon. |
| `brand/ase-play-category-*.png`, `brand/ase-play-icon-*.png` | Category and interface icons. |
| `brand/ase-play-hero-banner.png`, `brand/ase-play-card-*.png`, `brand/ase-play-banner-tagline.png`, `brand/ase-play-app-preview.png` | Marketing artwork. |

The logo is designed for **dark backgrounds**. The white letters of "ASE" are not readable on white.

## Internal naming

The app's component names, CSS selectors, and browser preference keys use the ASE-PLAY naming convention. Existing navigation routes are retained for compatibility.

## Checking for leftovers
Run from the project root:

    node tools/rebrand-scan.mjs

It checks the project for legacy brand names and domains in code, docs, config, and file names. Add `--apply-docs` to rewrite detected branding in `.md` and `.txt` files automatically. It never edits code files.
