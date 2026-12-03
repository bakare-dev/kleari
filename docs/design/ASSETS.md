# Design assets and references

## Current repository assets

The repository contains the Kleari **K** as its brand mark. `apps/desktop/src-tauri/icons/kleari-k.svg`
is the source of truth: five angular ribbons filled by one top-to-bottom blue gradient
(`#59C7F0` → `#3997EC` → `#2360E4`). Everything else is derived from it:

| Asset | File | Notes |
|---|---|---|
| App icon source | `icons/kleari.svg` | The K on a light macOS-style tile, 1024 × 1024. |
| App icon | `icons/icon.png` (1024), `icons/icon.icns` | Referenced by `tauri.conf.json`. |
| Menu-bar icon | `icons/tray.svg`, `icons/tray-template.png` (22, @1x), `icons/tray-template@2x.png` (44), `icons/tray.rgba` | One-colour template image: black on transparent, so macOS tints it for light and dark menu bars. `tray.rgba` (44 × 44 raw RGBA) is what `menubar.rs` embeds. |
| In-app mark | `apps/desktop/src/v2/shell/brand.tsx` (`KMark`, `Wordmark`) | Inline SVG of the same paths; beside the "Kleari" wordmark in the sidebar, setup and popover headers. |
| Disk image window | `apps/desktop/src-tauri/dmg/background.svg` / `.png` | Carries the K; see `dmg/README.md`. |

Rebuild every raster (PNG, ICNS, tray) with `apps/desktop/src-tauri/icons/generate.sh`
(needs `rsvg-convert`, `iconutil` and `python3`, all on macOS or Homebrew). Don't use the
supplied reference PNG for anything: it has a white background and jagged edges; always render
from the SVG. Brand rules: don't recolour the K (the menu-bar template is the only one-colour
form); taglines are "Your Mac. Understood. Optimised." (app and README) and "Know what's
happening on your Mac." (menu bar). The earlier Navigator mark and its archives under
[`v2/brand/`](v2/brand/) and `v2/source/` are kept as history only. These are app identity
assets, not UI mockups or screenshots.

`docs/design/references/kleari-ui-showcase-exploratory.png` is a generated, exploratory
multi-screen mockup supplied by the product owner. It sets the visual direction (light
canvas, white cards, blue accent, frosted sidebar) but is not an implementation
specification or proof of working UI: most screens and the battery, sparkline and process
data it shows are not implemented, and THEME.md remains authoritative for palette and
contrast.

## Locations and naming

Store approved design references under `docs/design/references/` and final product UI
assets under `apps/desktop/src/assets/` (create these directories only when a real asset is
added). Use descriptive lowercase kebab-case names and include screen/state and theme when
relevant, for example `cleanup-review-dark-approved.png`. Preserve editable source
alongside exports when licensing permits. Do not invent a path for an asset that does not
exist.

## Icons

Prefer macOS system symbols through a supported, licensed symbol source or small bespoke
SVGs that match product stroke and size rules. Confirm symbol licensing and availability for
the minimum OS before shipping. Use a text label/accessibility name for icon-only controls;
do not use emoji as final interface icons. Do not use Apple logos or imply Apple endorsement.

## Images, illustrations and mockups

Use images only when they explain a real concept or add necessary context. Prefer simple
product-native diagrams over decorative stock art. Generated mockups are exploratory
references only and must be labeled as such; they are not implementation specifications or
proof of working UI. Final product assets require human review for accuracy, rights,
accessibility and consistency.

## Screenshots and reference updates

Capture screenshots from the actual running application when available; never fabricate or
retouch a screenshot to suggest implemented behavior. Include OS/theme, window size and
state in the filename or adjacent note. When a design changes, update or remove superseded
references in the same review, identify the newly approved direction and keep links in the
relevant specification current. Do not check in personal file paths, account details,
notifications or other private desktop content.

External guidance is reference material, not a claim of conformance or affiliation:

- [Apple: Adopting Liquid Glass](https://developer.apple.com/documentation/TechnologyOverviews/adopting-liquid-glass)
- [Apple Human Interface Guidelines: Materials](https://developer.apple.com/design/human-interface-guidelines/materials)
- [Apple WWDC25: Meet Liquid Glass](https://developer.apple.com/videos/play/wwdc2025/219/)

The web-rendered Tauri UI can use CSS opacity/blur as a visual approximation only. Apple
describes Liquid Glass as an adaptive system material with platform behavior; CSS blur is
not equivalent. Kleari's token, contrast, layout and use-case decisions are Kleari
proposals informed by these references.
