<p align="center"><img src="apps/desktop/src-tauri/icons/icon.png" alt="Kleari" width="128"></p>

# Kleari

**Your Mac. Understood. Optimised.** Kleari finds space you can reclaim, moves
it to a quarantine you can undo, shows what your Mac is doing, tidies developer caches and
makes a mouse work your way.

**Your Mac's data stays on your Mac.** No account, no analytics, no telemetry. Internet access
is used only for checking and downloading updates.

> **Installing Kleari?** Read [Read me before you install](docs/install.md#read-me-before-you-install)
> first. macOS warns you the first time you open it; the guide shows how to allow it (choose
> **Done**, never **Move to Trash**, then **Open Anyway** in System Settings).

## What it looks like

<p align="center"><img src="docs/screenshots/dashboard.jpg" alt="Dashboard: storage, memory, CPU and battery, what needs attention and quick actions" width="800"></p>

<p align="center"><img src="docs/screenshots/cleanup.jpg" alt="Cleanup results: each finding with its size, risk and whether it can move" width="800"></p>

**In the menu bar:**

<p align="center">
  <img src="docs/screenshots/menubar-overview.jpg" alt="Menu bar, Overview: storage, memory, CPU, battery and network" width="260">
  <img src="docs/screenshots/menubar-activity.jpg" alt="Menu bar, Activity: what uses the most CPU, and insights" width="260">
  <img src="docs/screenshots/menubar-actions.jpg" alt="Menu bar, Actions: quick scan, large files, recovery and keyboard lock" width="260">
</p>

[More screenshots](docs/screenshots.md). They show Kleari's own interface filled with made-up
sample data, rendered in a browser, so window frames and glass effects differ on a Mac.

## What it does

- **Dashboard:** storage, memory, CPU and battery at a glance, your last scan and what
  quarantine holds.
- **Cleanup:** scans for caches, logs, temporary files, package caches and developer build
  folders, explains each finding and its risk, and moves only what you approve into
  quarantine. Optional scheduled scans (read-only, then a notification).
- **Quarantine:** restore anything, never overwriting; delete permanently only with a second
  confirmation.
- **Storage:** how your startup disk is used, by folder and category, and files of 1 GB or more.
- **System:** live CPU, memory, swap, battery, thermal state, network and disk activity, this
  Mac's details and its startup items.
- **Processes:** what is running, with a polite, confirmed Quit for regular apps.
- **Developer:** Xcode, simulators, npm, Homebrew, Cargo and other caches, project build
  folders and Docker's disk use (read-only).
- **Mouse:** for an external mouse (USB, wireless receiver or Bluetooth), a wheel that scrolls
  the classic way while the trackpad stays natural, wheel speed and smooth scrolling, and
  buttons and combinations for tabs, windows, desktops, screenshots and your own shortcuts.
- **Menu bar:** live readings and your last scan, one click away.
- **Activity:** a local log of what Kleari did.

Requires a Mac with Apple silicon and macOS 14 or later.

## Download

**Before you download:** Kleari isn't notarized by Apple (that needs a paid Apple developer
account), so macOS warns you the first time you open it. That's expected, and you allow it once
in System Settings: the [install guide](docs/install.md#read-me-before-you-install) shows how. You
never need to turn off Gatekeeper or run Terminal commands.

Get the latest DMG from [Releases](https://github.com/bakare-dev/kleari/releases). Stable
releases are marked **Latest**; betas are pre-releases. Kleari updates itself from there, and
Settings › About › **Beta updates** chooses whether you also get betas.

**Uninstalling on 1.0.0:** quit Kleari from the menu bar or turn the Mouse settings off
first, then uninstall; a bug in 1.0.0 can freeze input otherwise. Details in the
[install guide](docs/install.md#uninstalling-on-100).

## Privacy and security

Everything Kleari reads stays on your Mac. It goes online only to check Kleari's own GitHub
releases for an update and, when you choose Install, to download it; an update installs only if
it carries Kleari's signature. [docs/network.md](docs/network.md) lists every address and how
CI keeps it that way.
Scans only read; files move only after you approve a preview, into a quarantine you can undo.
See [PRIVACY.md](PRIVACY.md) (and the [full detail](docs/privacy.md)), the [threat model](docs/threat-model.md) and the
[security policy](SECURITY.md).

## Support Kleari

Kleari is free. If it saves you time or space:

- ⭐ **Star this repository.** It helps others find Kleari.
- ☕ **Buy me a coffee:** [buymeacoffee.com/bakaredev](https://buymeacoffee.com/bakaredev)
- 🍺 **Buy me a malt:** [buymeamalt.com/@bakaredev](https://buymeamalt.com/@bakaredev)

<a href="https://buymeacoffee.com/bakaredev"><img src="docs/design/v2/brand/qr-code.png" alt="QR code for buymeacoffee.com/bakaredev" width="160"></a>

## Contributing

Contributions are welcome, and every change follows [CONTRIBUTING.md](CONTRIBUTING.md): the
branch flow, the checks, and the safety and privacy rules that keep Kleari trustworthy.
Report vulnerabilities privately, as described in [SECURITY.md](SECURITY.md).

## Develop

Prerequisites: macOS 14+ on Apple silicon, Node.js `^22.13.0 || >=24 <26`, pnpm 10.12.1,
Rust 1.95 or later (CI uses 1.99.1), Xcode Command Line Tools and the
[Tauri prerequisites](https://tauri.app/start/prerequisites/).

```sh
corepack enable
corepack prepare pnpm@10.12.1 --activate
pnpm install --frozen-lockfile
cd apps/desktop && pnpm tauri dev
```

`pnpm dev` alone starts the interface in a browser, with no Rust backend; development builds
also show the design's sample screens. The checks every change must pass:

```sh
pnpm typecheck && pnpm lint && pnpm build && pnpm check:release-bundle
cd apps/desktop/src-tauri && cargo fmt --check && cargo clippy --locked --all-targets -- -D warnings && cargo test --locked
```

Stack: Tauri 2, React, TypeScript, Rust and SQLite. React presents and asks through narrow
typed IPC; Rust decides everything that touches files. See the
[architecture](docs/architecture.md), [decisions](docs/adr/), [versioning](docs/versioning.md)
and [release process](docs/release-checklist.md).

## License

Kleari is free software under the [GNU General Public License v3.0 or later](LICENSE). You may
use, study, change and share it; if you distribute a modified version, you must share its
source under the same license.

It's provided as is, **without warranty**: read the
[disclaimer](DISCLAIMER.md) before you clean up, and keep a backup. The other documents:

- [PRIVACY.md](PRIVACY.md): what Kleari reads, and that it stays on your Mac.
- [SECURITY.md](SECURITY.md): how to report a vulnerability.
- [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md): the open-source software inside Kleari and
  its licences.

© 2026 the Kleari contributors.

Official releases are published only on this repository's
[Releases](https://github.com/bakare-dev/kleari/releases) page.
