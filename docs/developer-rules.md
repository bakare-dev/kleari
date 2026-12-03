# Developer page rules

What the Developer page detects, what recreates it, and what Kleari will and will not move.
Detection and eligibility are decided in Rust (`developer/catalog.rs`, `developer/projects.rs`,
`cleanup/policy.rs`); the interface only displays the result. Nothing here is a promise that
something is unneeded: nothing is removed until you approve a preview, where you choose Kleari's
quarantine (restorable) or permanent delete.

## Caches (fixed locations)

| Ecosystem | Detected at | Recreated by | Risk | Removable |
| --- | --- | --- | --- | --- |
| Xcode DerivedData | `~/Library/Developer/Xcode/DerivedData` | Xcode, on the next build | Low | Yes, not while Xcode runs |
| Xcode Archives | `~/Library/Developer/Xcode/Archives` | Not recreated (debug symbols are lost) | Medium | Yes |
| Xcode device support | `~/Library/Developer/Xcode/iOS DeviceSupport` | Xcode, when the device connects | Low | Yes |
| Simulator devices and runtimes | `~/Library/Developer/CoreSimulator/Devices`, `/Library/Developer/CoreSimulator/Images` | Xcode | Medium | Inspect only (manage in Xcode) |
| Homebrew | `~/Library/Caches/Homebrew` | `brew`, on the next download | Low | Yes |
| npm | `~/.npm/_cacache` | `npm`, on the next install | Low | Yes |
| pnpm | `~/Library/pnpm/store`, `~/Library/Caches/pnpm` | `pnpm install` | Medium (store, shared by projects), Low (cache) | Yes |
| Yarn, Bun | `~/Library/Caches/Yarn`, `~/.bun/install/cache` | The tool, on the next install | Low | Yes |
| Maven | `~/.m2/repository` | `mvn`, re-downloads dependencies | Low | Yes |
| Gradle | `~/.gradle/caches` | `gradle`, re-downloads dependencies | Low | Yes |
| CocoaPods | `~/Library/Caches/CocoaPods` | `pod install` | Low | Yes |
| pip | `~/Library/Caches/pip` | `pip`, on the next install | Low | Yes |
| Poetry | `~/Library/Caches/pypoetry` | Poetry, on the next install | Low | Yes |
| Cargo registry | `~/.cargo/registry` | Cargo, on the next build | Low | Yes |
| Cargo git checkouts | `~/.cargo/git` | Cargo re-fetches them | Low | Yes |
| Rust toolchains | `~/.rustup/toolchains` | `rustup` reinstalls | Medium | Yes |
| Go module cache | `~/go/pkg/mod` | `go`, on the next build | Low | Yes |
| Go build cache | `~/Library/Caches/go-build` | `go`, on the next build | Low | Yes |
| Android emulators (AVD) | `~/.android/avd` | Not recreated: holds emulator user data | Medium | Only without Android Studio, and not while an emulator is open |
| Android SDK | `~/Library/Android/sdk` | Downloading it again (Android Studio, command-line tools) | Medium | Only without Android Studio, and not while anything in it is open |

Inspect only means listed and sized, never selectable and never moved. Manage those in Xcode
or Android Studio.

### Android SDK and emulators

While Android Studio is installed the SDK and the emulators are inspect only. Android Studio is looked for by
its bundle ID (`com.google.android.studio`, including preview builds, under any name): macOS
is asked where apps with that ID are, wherever they are kept, and Kleari also reads
`/Applications`, `/Applications/Utilities`, `~/Applications` and their subfolders, and the
folder older JetBrains Toolbox versions use. A copy in the Trash doesn't count. If any of
those folders can't be read, it counts as installed. A copy macOS has never registered, kept
outside those folders, isn't found, so check before removing either.

Without Android Studio each can be selected as "Check first": never preselected or picked by
"Select low risk", and it goes through the same preview as other items. Command-line tools
such as Flutter, React Native or Gradle may still use the SDK, and removing it means
downloading it again. The emulators folder holds your virtual devices and everything saved in
them, which nothing recreates. Each is held while anything in it is open (adb, a running
emulator, Gradle). Both checks run again at preview, when you approve, and once more, with
the open files read afresh, just before that item's own move or delete. Cleanup scans never
list them. The confirmation says emulator data is gone for good if deleted permanently.

## Projects (found by marker file)

A folder is a project when it holds a marker file and at least one of its build folders. The
search skips hidden folders, `Library` and the Trash, and never descends into build folders.

| Stack | Marker | Folders offered | Recreated by |
| --- | --- | --- | --- |
| Node, Next.js | `package.json` (and `next.config.*`) | `node_modules`, `.next`, `.turbo`, `.nuxt`, `.svelte-kit`, `.parcel-cache`, `dist`, `build`, `out` | `npm`/`pnpm`/`yarn install`, then the build |
| Rust | `Cargo.toml` | `target` | `cargo build` |
| Maven | `pom.xml` | `target` | `mvn` |
| Gradle | `build.gradle(.kts)`, `settings.gradle(.kts)` | `build`, `.gradle` | `gradle` |
| Python | `pyproject.toml`, `poetry.lock`, `requirements.txt`, `setup.py`, `Pipfile` | `.venv`, `venv`, `.pytest_cache`, `.mypy_cache`, `.tox` | `python -m venv`, `pip`, `poetry install` |
| CocoaPods | `Podfile` | `Pods` | `pod install` |
| Flutter | `pubspec.yaml` | `build`, `.dart_tool` | `flutter pub get`, then the build |
| PHP | `composer.json` | `vendor` | `composer install` |
| Go | `go.mod` | `vendor`, only beside `go.mod` | `go mod vendor` |

Eligibility per folder: `node_modules` needs a lockfile (otherwise it needs a check);
environments and `vendor`, `Pods`, `build`, `dist`, `out` carry Medium risk; the rest are Low.
Nothing in a project is offered while a file in it is open in an app.

### Large dependencies flag

A project gets `largeDependencies` when its dependency folders (`node_modules`, `vendor`,
`venv`, `.venv`, `Pods`) are over 1 GB and over twice the size of its other build folders.
It is information to help you choose what to look at. It changes no eligibility rule.

### Last-commit age

The last commit time comes from `.git/logs/HEAD` and is shown so you can judge a project's
age. The "abandoned" hint is computed from it in the interface. It is information only and is
never used to decide whether anything can be moved.

## Docker

Docker is read-only totals. While Docker runs, Kleari asks its local engine socket one fixed
question (`GET /system/df`) and shows images, build cache, volumes and containers sizes, plus
the size of Docker Desktop's disk image. It runs no Docker command and sends no other
request. Kleari never removes Docker volumes, containers or images.

## Never touched

- Docker volumes, containers, images and any database files they hold.
- Credentials and keys: `~/.ssh`, `~/.gnupg`, Keychains.
- Source code, and any `.git` folder.
- Anything under `Library/Application Support`, Mail, Messages, iCloud or Group Containers.
- Anything reached through a symlink, on a non-local volume, or in a folder excluded in Settings.
- The Android SDK and emulator data: never moved while Android Studio is installed.
