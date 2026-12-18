# Sakuga VFX vendored controls

ASE-PLAY uses selected controls from [Sakuga VFX](https://github.com/finktheartist/sakuga-vfx): Button, Tabs and Toast.

- Original author: Justin Finkelman (@finktheartist)
- License: MIT (see `LICENSE`)
- Source: https://github.com/finktheartist/sakuga-vfx
- Customization: the page-wide effects canvas is set to `z-index: 90` so wallet and platform dialogs remain above it. The visual theme is overridden by `src/sakuga-vfx-theme.css`.

The original controls are retained with their component comments and implementation; only the effects canvas stacking level is adapted for ASE-PLAY.

## ASE-PLAY sidebar integration

The ASE-PLAY application also uses the vendored effects for direct sidebar feedback: small cyan click bursts, responsive icon motion, a smooth active-navigation rail, animated collapse/expand, collapsed-state tooltips and a restrained page entrance transition. The interactions honour the operating system's reduced-motion preference and keep all existing navigation destinations unchanged.
