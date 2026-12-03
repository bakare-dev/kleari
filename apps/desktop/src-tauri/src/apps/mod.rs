//! The Apps page: installed apps with what each keeps in the user's Library, leftovers of
//! apps that are gone, and installers already downloaded (ADR-017).
//!
//! Read-only. Every folder is opened relative to its open parent without following
//! symlinks (`fsdir`), and an app's `Info.plist` and a launch agent's property list are the
//! only file contents read (at most 256 KB each, parsed as untrusted input). Removing an app moves its bundle to the Trash through
//! macOS (`remove_app`); its leftovers, other apps' leftovers and installers go through
//! Cleanup's review, preview and quarantine like everything else Kleari moves.

use std::collections::HashSet;
use std::ffi::{CStr, CString};
use std::io::Read;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex, MutexGuard};

use serde::Serialize;

use crate::cleanup::policy::{is_installer_name, leftover_matches, Kind, LEFTOVER_FOLDERS};
use crate::developer::{measure_dir, open_absolute, Links, Measured};
use crate::ids::new_id;
use crate::storage::fsdir::{DirHandle, FileStat};
use crate::system_monitor::display_path;
use crate::system_monitor::open_paths::OpenPaths;
use crate::system_monitor::running_apps::RunningBundle;

const MAX_APPS: usize = 2_000;
const MAX_ENTRIES_PER_FOLDER: usize = 20_000;
const MAX_PLIST_BYTES: u64 = 256 * 1024;
/// A leftover changed this recently is probably still used by something (a helper, a
/// command-line tool), so it isn't offered as a leftover of a removed app.
const ORPHAN_IDLE_DAYS: u64 = 30;
const DAY_S: i64 = 86_400;
/// Leftover folders searched for leftovers of apps that are gone. Caches are Cleanup's, and
/// the containers belong to sandboxed apps macOS manages: those are only offered for an app
/// you remove here.
const ORPHAN_FOLDERS: &[&str] = &[
    "Library/Application Support",
    "Library/Preferences",
    "Library/Preferences/ByHost",
    "Library/Saved Application State",
    "Library/HTTPStorages",
    "Library/WebKit",
    "Library/Logs",
    "Library/Cookies",
    "Library/Application Scripts",
    "Library/LaunchAgents",
];
/// Top-level domains that start a bundle ID (`com.example.App`).
const ID_PREFIXES: &[&str] = &[
    "com", "org", "net", "io", "dev", "app", "co", "me", "de", "uk", "fr", "jp", "ru", "ch", "nl",
    "se", "us", "ca", "info", "biz", "tv", "ai", "so", "sh", "cc", "is", "it", "pl",
];

/// An installed app.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AppEntry {
    /// Opaque; the backend keeps the bundle's path and identity.
    pub id: String,
    pub name: String,
    pub bundle_id: Option<String>,
    pub version: Option<String>,
    /// The folder it is in, shown as `~/…` or `/Applications`.
    pub location: String,
    pub bytes: u64,
    pub lower_bound: bool,
    /// When its bundle last changed (installed or updated), if reported.
    pub modified_ms: Option<u64>,
    pub running: bool,
    /// Part of macOS: Kleari never removes it.
    pub apple: bool,
    /// What it keeps in the Library, removed with it on request.
    pub leftovers: Vec<LeftoverEntry>,
    pub leftover_bytes: u64,
}

/// An entry in a Library folder belonging to an app.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LeftoverEntry {
    /// For a leftover of an app that is gone: the ID to send it to the review with.
    pub review_id: Option<String>,
    pub name: String,
    /// The Library folder it is in, shown as `~/Library/…`.
    pub location: String,
    /// The app it belongs to: its name, or its bundle ID when the app is gone.
    pub owner: String,
    /// What kind of data it is, from its top-level Library folder.
    pub kind: LeftoverKind,
    pub bytes: u64,
    pub lower_bound: bool,
    pub modified_ms: Option<u64>,
}

/// What a leftover holds, to help judge it. Never a promise that it is safe to remove.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum LeftoverKind {
    /// Settings: `Preferences` (and `ByHost`).
    Preferences,
    /// Caches an app can rebuild: `Caches`. (`HTTPStorages` and `WebKit` hold sign-ins and website
    /// data, so they are `SupportData`.)
    Caches,
    /// The app's own data: `Application Support`, containers, saved state, logs, cookies,
    /// scripts and launch agents.
    SupportData,
    /// Anywhere else.
    Other,
}

/// The kind of a leftover, from its path relative to `~/Library` (`Caches/com.example.app`),
/// by the top-level folder.
pub fn leftover_kind(path_under_library: &Path) -> LeftoverKind {
    let top = path_under_library
        .components()
        .next()
        .and_then(|part| part.as_os_str().to_str());
    match top {
        Some("Preferences") => LeftoverKind::Preferences,
        Some("Caches") => LeftoverKind::Caches,
        Some(
            "Application Support"
            | "HTTPStorages"
            | "WebKit"
            | "Containers"
            | "Group Containers"
            | "Saved Application State"
            | "Logs"
            | "Cookies"
            | "Application Scripts"
            | "LaunchAgents",
        ) => LeftoverKind::SupportData,
        _ => LeftoverKind::Other,
    }
}

/// An installer in Downloads or on the Desktop.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct InstallerEntry {
    pub review_id: String,
    pub name: String,
    pub location: String,
    pub bytes: u64,
    pub modified_ms: Option<u64>,
    /// An installed app's name starts its file name: probably already installed.
    pub installed_app: Option<String>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum ScanStatus {
    Completed,
    Cancelled,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AppsScan {
    pub status: ScanStatus,
    pub apps: Vec<AppEntry>,
    pub orphans: Vec<LeftoverEntry>,
    pub installers: Vec<InstallerEntry>,
}

/// An app bundle the last scan found, kept in Rust; the page has only its ID.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Bundle {
    pub id: String,
    pub path: PathBuf,
    pub stat: FileStat,
    pub name: String,
    pub bundle_id: Option<String>,
    pub apple: bool,
}

impl Bundle {
    /// Made by Apple (`com.apple.…`), including Apple's App Store apps (Xcode, Logic Pro),
    /// which can be removed: what it keeps in the Library is never offered, as it may be
    /// shared with macOS.
    pub fn apple_made(&self) -> bool {
        apple_id(self.bundle_id.as_deref())
    }
}

fn apple_id(bundle_id: Option<&str>) -> bool {
    bundle_id.is_some_and(|id| id.to_lowercase().starts_with("com.apple."))
}

/// Something the page may send to the review: what it is and where, kept in Rust.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ReviewItem {
    pub id: String,
    pub kind: Kind,
    pub name: String,
    pub path: PathBuf,
    pub stat: FileStat,
    pub measured: Measured,
    /// Its app was removed with Kleari just now.
    pub owner_removed: bool,
}

/// One Library folder's entries, read once and matched against every app.
struct FolderEntries {
    folder: PathBuf,
    entries: Vec<(String, FileStat)>,
}

fn lock<T>(mutex: &Mutex<T>) -> MutexGuard<'_, T> {
    mutex
        .lock()
        .unwrap_or_else(std::sync::PoisonError::into_inner)
}

/// The scan in progress (one at a time), and what the last one found.
#[derive(Default)]
pub struct AppsState {
    active: Mutex<Option<Arc<AtomicBool>>>,
    bundles: Mutex<Vec<Bundle>>,
    review: Mutex<Vec<ReviewItem>>,
}

/// A scan is already running.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct ScanBusy;

impl AppsState {
    pub fn begin(&self) -> Result<Arc<AtomicBool>, ScanBusy> {
        let mut active = lock(&self.active);
        if active.is_some() {
            return Err(ScanBusy);
        }
        let cancel = Arc::new(AtomicBool::new(false));
        *active = Some(Arc::clone(&cancel));
        Ok(cancel)
    }

    /// Ends the scan and keeps what it found (only a completed scan replaces the last one).
    pub fn finish(&self, found: Option<(Vec<Bundle>, Vec<ReviewItem>)>) {
        if let Some((bundles, review)) = found {
            *lock(&self.bundles) = bundles;
            *lock(&self.review) = review;
        }
        *lock(&self.active) = None;
    }

    pub fn cancel(&self) {
        if let Some(cancel) = &*lock(&self.active) {
            cancel.store(true, Ordering::Relaxed);
        }
    }

    pub fn bundle(&self, id: &str) -> Option<Bundle> {
        lock(&self.bundles)
            .iter()
            .find(|bundle| bundle.id == id)
            .cloned()
    }

    /// Every app bundle the last scan found (less any removed since).
    pub fn bundles(&self) -> Vec<Bundle> {
        lock(&self.bundles).clone()
    }

    pub fn review_items(&self, ids: &[String]) -> Vec<ReviewItem> {
        let review = lock(&self.review);
        ids.iter()
            .filter_map(|id| review.iter().find(|item| &item.id == id).cloned())
            .collect()
    }

    /// The installed app (from the last scan) that an app cache or leftover named `name`
    /// belongs to, for its icon: matched by bundle ID or name as leftovers are.
    pub fn owner_path(&self, kind: &Kind, name: &str) -> Option<PathBuf> {
        let bundles = lock(&self.bundles);
        let found = match kind {
            Kind::AppLeftover { owner } => bundles.iter().find(|bundle| {
                bundle
                    .bundle_id
                    .as_deref()
                    .is_some_and(|id| id.eq_ignore_ascii_case(owner))
                    || bundle.name.eq_ignore_ascii_case(owner)
            }),
            Kind::AppCache => bundles.iter().find(|bundle| {
                bundle
                    .bundle_id
                    .as_deref()
                    .into_iter()
                    .chain(std::iter::once(bundle.name.as_str()))
                    .any(|owner| leftover_matches(name, owner))
            }),
            _ => None,
        };
        found.map(|bundle| bundle.path.clone())
    }

    /// Forgets a removed app.
    pub fn forget(&self, id: &str) {
        lock(&self.bundles).retain(|bundle| bundle.id != id);
    }
}

/// Where apps are installed: `/Applications`, its `Utilities` folder and `~/Applications`.
/// Apps here (and in their subfolders, `MAX_APP_DEPTH` deep) can be removed.
pub fn app_folders(home: Option<&Path>) -> Vec<PathBuf> {
    let mut folders = vec![
        PathBuf::from("/Applications"),
        PathBuf::from("/Applications/Utilities"),
    ];
    if let Some(home) = home {
        folders.push(home.join("Applications"));
    }
    folders
}

/// Where macOS keeps its own apps, on the read-only system volume, and Safari's cryptex
/// (`/System/Cryptexes/App` is a symlink to it): shown as part of macOS, never removed.
pub fn system_app_folders() -> Vec<PathBuf> {
    vec![
        PathBuf::from("/System/Applications"),
        PathBuf::from("/System/Volumes/Preboot/Cryptexes/App/System/Applications"),
    ]
}

/// How many folders below an apps folder are searched for apps: a suite's folder and one
/// more (`/Applications/BOSS/GT-1000/BOSS TONE STUDIO.app`).
const MAX_APP_DEPTH: usize = 2;

/// Whether `path` is an app bundle in one of `folders`, directly or at most `MAX_APP_DEPTH`
/// plain folders below it (never inside another app).
pub fn bundle_in_bounds(path: &Path, folders: &[PathBuf]) -> bool {
    use std::path::Component;

    let is_app = |part: &Path| part.extension().is_some_and(|extension| extension == "app");
    is_app(path)
        && folders.iter().any(|folder| {
            path.strip_prefix(folder).is_ok_and(|rest| {
                let parts: Vec<Component<'_>> = rest.components().collect();
                let Some((_, between)) = parts.split_last() else {
                    return false;
                };
                between.len() <= MAX_APP_DEPTH
                    && parts
                        .iter()
                        .all(|part| matches!(part, Component::Normal(_)))
                    && between.iter().all(|part| {
                        let name = part.as_os_str().to_string_lossy();
                        !name.starts_with('.') && !bundle_like(&name)
                    })
            })
        })
}

/// Whether an app whose bundle ID starts with `id_prefix`, or that is named `name` but can't
/// be identified, is in `folders` or their subfolders (as deep as the Apps scan looks).
/// `None` when that can't be ruled out: a folder or an app couldn't be read. A folder that
/// doesn't exist holds no apps. Read-only, through handles, never following symlinks.
pub(crate) fn has_app(folders: &[PathBuf], id_prefix: &str, name: &str) -> Option<bool> {
    if folders.is_empty() {
        return None;
    }
    for folder in folders {
        match std::fs::symlink_metadata(folder) {
            Err(error) if error.kind() == std::io::ErrorKind::NotFound => continue,
            Err(_) => return None,
            Ok(_) => {}
        }
        let (dir, dev) = open_absolute(folder)?;
        if folder_has_app(dir, dev, 0, id_prefix, name)? {
            return Some(true);
        }
    }
    Some(false)
}

fn folder_has_app(
    mut dir: DirHandle,
    dev: u64,
    depth: usize,
    id_prefix: &str,
    name: &str,
) -> Option<bool> {
    let mut entries = 0_usize;
    while let Some(next) = dir.next_name() {
        let entry = next.ok()?;
        entries += 1;
        if entries > MAX_ENTRIES_PER_FOLDER {
            return None;
        }
        let text = entry.to_string_lossy().to_lowercase();
        let stat = dir.stat_child(&entry).ok()?;
        let app = text.strip_suffix(".app");
        let named = app.is_some_and(|stem| stem.starts_with(&name.to_lowercase()));
        // A link isn't followed, so one with the app's name is taken at its word.
        if named && !stat.is_dir() {
            return Some(true);
        }
        if !stat.is_dir() {
            continue;
        }
        if stat.dev != dev {
            return None;
        }
        if app.is_none() && (depth >= MAX_APP_DEPTH || text.starts_with('.') || bundle_like(&text))
        {
            continue;
        }
        let (child, opened) = dir.open_child(&entry).ok()?;
        if opened.dev != dev || opened.ino != stat.ino {
            return None;
        }
        let contents = match child.stat_child(c"Contents") {
            Ok(_) => true,
            Err(error) if error.kind() == std::io::ErrorKind::NotFound => false,
            Err(_) => return None,
        };
        if app.is_some() {
            // An iOS app on a Mac has no `Contents`; only its name can say what it is.
            let id = if contents {
                read_info(&dir, &entry, dev)?.bundle_id
            } else {
                None
            };
            match id {
                Some(id) if id.to_lowercase().starts_with(id_prefix) => return Some(true),
                None if named => return Some(true),
                _ => {}
            }
        } else if !contents && folder_has_app(child, dev, depth + 1, id_prefix, name)? {
            return Some(true);
        }
    }
    Some(false)
}

/// Runs the read-only scan of the apps in `folders` (`app_folders`), macOS's own apps in
/// `system` (`system_app_folders`), and the home folder. A leftover anything in `open` is
/// inside isn't offered; without a reading (`None`) they are listed, and preparing them
/// reads again and holds back every one (fail closed).
pub fn scan(
    folders: &[PathBuf],
    system: &[PathBuf],
    home: Option<&Path>,
    running: &[RunningBundle],
    open: Option<&OpenPaths>,
    now_ms: u64,
    cancel: &AtomicBool,
) -> (AppsScan, Vec<Bundle>, Vec<ReviewItem>) {
    let mut links = Links::default();
    let mut finder = AppFinder {
        home,
        running,
        now_ms,
        cancel,
        links: &mut links,
        seen: HashSet::new(),
        bundles: Vec::new(),
        apps: Vec::new(),
    };
    let roots = folders
        .iter()
        .map(|folder| (folder, false))
        .chain(system.iter().map(|folder| (folder, true)));
    for (folder, system) in roots {
        if cancel.load(Ordering::Relaxed) {
            break;
        }
        if let Some((dir, dev)) = open_absolute(folder) {
            finder.read(folder, dir, dev, 0, system);
        }
    }
    let AppFinder {
        bundles, mut apps, ..
    } = finder;
    let library = home
        .map(|home| read_library(home, LEFTOVER_FOLDERS))
        .unwrap_or_default();
    let mut review = Vec::new();
    for app in &mut apps {
        let Some(bundle) = bundles.iter().find(|bundle| bundle.id == app.id) else {
            continue;
        };
        if bundle.apple || bundle.apple_made() {
            continue;
        }
        for (path, stat, owner) in leftovers_of(bundle, &bundles, running, &library) {
            let measured = measure(&path, &stat, &mut links, cancel);
            app.leftover_bytes = app.leftover_bytes.saturating_add(measured.bytes);
            app.leftovers
                .push(leftover_entry(None, &path, home, owner, &measured));
        }
    }
    let installed: Vec<&Bundle> = bundles.iter().collect();
    let mut orphans = Vec::new();
    if let Some(home) = home {
        let orphan_folders: Vec<&FolderEntries> = library
            .iter()
            .filter(|folder| {
                ORPHAN_FOLDERS
                    .iter()
                    .any(|name| folder.folder == home.join(name))
            })
            .collect();
        for folder in orphan_folders {
            for (name, stat) in &folder.entries {
                if cancel.load(Ordering::Relaxed) {
                    break;
                }
                let Some(owner) = orphan_owner(name, &installed, running) else {
                    continue;
                };
                let path = folder.folder.join(name);
                // Something has it open, or runs from inside it: in use, whatever its name.
                if open.is_some_and(|open| open.touches(&path)) {
                    continue;
                }
                // A launch agent whose program is still there belongs to a tool that is still
                // installed (one without an app); only one pointing to nothing is left over.
                if folder.folder == home.join("Library/LaunchAgents")
                    && !(stat.is_file() && agent_program_missing(&path))
                {
                    continue;
                }
                let measured = measure(&path, stat, &mut links, cancel);
                let newest = measured.newest_modified_s.max(stat.modified_s);
                if idle_days(newest, now_ms) < ORPHAN_IDLE_DAYS {
                    continue;
                }
                let id = new_id(now_ms);
                orphans.push(leftover_entry(
                    Some(id.clone()),
                    &path,
                    Some(home),
                    owner.clone(),
                    &measured,
                ));
                review.push(ReviewItem {
                    id,
                    kind: Kind::AppLeftover { owner },
                    name: name.clone(),
                    path,
                    stat: *stat,
                    measured,
                    owner_removed: false,
                });
            }
        }
    }
    let installers = home
        .map(|home| find_installers(home, &bundles, now_ms, &mut review))
        .unwrap_or_default();
    apps.sort_by(|a, b| {
        b.bytes
            .saturating_add(b.leftover_bytes)
            .cmp(&a.bytes.saturating_add(a.leftover_bytes))
    });
    orphans.sort_by_key(|entry| std::cmp::Reverse(entry.bytes));
    let status = if cancel.load(Ordering::Relaxed) {
        ScanStatus::Cancelled
    } else {
        ScanStatus::Completed
    };
    (
        AppsScan {
            status,
            apps,
            orphans,
            installers,
        },
        bundles,
        review,
    )
}

/// The leftovers of the app `bundle`, read again now, ready for the review: used right after
/// the app is moved to the Trash. `installed` and `running` are the other apps, whose names
/// keep entries named for them out (`leftovers_of`).
pub fn leftovers_for_removed(
    bundle: &Bundle,
    installed: &[Bundle],
    running: &[RunningBundle],
    home: &Path,
    now_ms: u64,
    cancel: &AtomicBool,
) -> Vec<ReviewItem> {
    if bundle.apple_made() {
        return Vec::new();
    }
    let library = read_library(home, LEFTOVER_FOLDERS);
    let mut links = Links::default();
    leftovers_of(bundle, installed, running, &library)
        .into_iter()
        .map(|(path, stat, owner)| {
            let measured = measure(&path, &stat, &mut links, cancel);
            ReviewItem {
                id: new_id(now_ms),
                name: display_name(&path),
                kind: Kind::AppLeftover { owner },
                path,
                stat,
                measured,
                owner_removed: true,
            }
        })
        .collect()
}

/// The caches of the installed app `bundle`: its folders directly in `~/Library/Caches`
/// (matched by bundle ID or name, as leftovers are), read again now, as Cleanup's app caches,
/// so Cleanup's rules for caches apply (never Apple's, never while the app is open). Only
/// caches: its settings and data are never included. `installed` and `running` are as for
/// `leftovers_for_removed`.
pub fn caches_of(
    bundle: &Bundle,
    installed: &[Bundle],
    running: &[RunningBundle],
    home: &Path,
    now_ms: u64,
    cancel: &AtomicBool,
) -> Vec<ReviewItem> {
    if bundle.apple_made() {
        return Vec::new();
    }
    let library = read_library(home, &["Library/Caches"]);
    let mut links = Links::default();
    leftovers_of(bundle, installed, running, &library)
        .into_iter()
        .filter(|(_, stat, _)| stat.is_dir())
        .map(|(path, stat, _)| {
            let measured = measure(&path, &stat, &mut links, cancel);
            ReviewItem {
                id: new_id(now_ms),
                name: display_name(&path),
                kind: Kind::AppCache,
                path,
                stat,
                measured,
                owner_removed: false,
            }
        })
        .collect()
}

/// Whether the launch agent at `path` names a program that is gone (read as untrusted input,
/// at most `MAX_PLIST_BYTES`, without following a symlink). Unreadable counts as not gone.
fn agent_program_missing(path: &Path) -> bool {
    use std::os::unix::fs::OpenOptionsExt;

    let Ok(file) = std::fs::OpenOptions::new()
        .read(true)
        .custom_flags(libc::O_NOFOLLOW)
        .open(path)
    else {
        return false;
    };
    if file.metadata().map_or(true, |metadata| {
        !metadata.is_file() || metadata.len() > MAX_PLIST_BYTES
    }) {
        return false;
    }
    let mut bytes = Vec::new();
    file.take(MAX_PLIST_BYTES).read_to_end(&mut bytes).is_ok()
        && crate::cleanup::scan::program_missing(&bytes)
}

fn display_name(path: &Path) -> String {
    path.file_name()
        .map(|name| name.to_string_lossy().into_owned())
        .unwrap_or_default()
}

fn idle_days(modified_s: i64, now_ms: u64) -> u64 {
    let now_s = i64::try_from(now_ms / 1000).unwrap_or(i64::MAX);
    u64::try_from(now_s.saturating_sub(modified_s) / DAY_S).unwrap_or(0)
}

fn modified_ms(seconds: i64) -> Option<u64> {
    u64::try_from(seconds)
        .ok()
        .filter(|&seconds| seconds > 0)
        .and_then(|seconds| seconds.checked_mul(1000))
}

fn leftover_entry(
    review_id: Option<String>,
    path: &Path,
    home: Option<&Path>,
    owner: String,
    measured: &Measured,
) -> LeftoverEntry {
    LeftoverEntry {
        review_id,
        name: display_name(path),
        location: path
            .parent()
            .map(|parent| display_path(parent, home))
            .unwrap_or_default(),
        owner,
        kind: home
            .and_then(|home| path.strip_prefix(home.join("Library")).ok())
            .map_or(LeftoverKind::Other, leftover_kind),
        bytes: measured.bytes,
        lower_bound: measured.lower_bound,
        modified_ms: modified_ms(measured.newest_modified_s),
    }
}

/// The size of a file or folder, through handles.
fn measure(path: &Path, stat: &FileStat, links: &mut Links, cancel: &AtomicBool) -> Measured {
    let file = || Measured {
        bytes: stat.blocks.saturating_mul(512),
        files: 1,
        lower_bound: false,
        parts: Vec::new(),
        newest_modified_s: stat.modified_s,
    };
    if !stat.is_dir() {
        return file();
    }
    let opened = path
        .parent()
        .and_then(open_absolute)
        .and_then(|(parent, _)| {
            let name =
                CString::new(std::os::unix::ffi::OsStrExt::as_bytes(path.file_name()?)).ok()?;
            parent.open_child(&name).ok()
        });
    match opened {
        Some((dir, opened)) if opened.dev == stat.dev && opened.ino == stat.ino => {
            measure_dir(dir, stat.dev, links, cancel)
        }
        _ => Measured {
            lower_bound: true,
            ..file()
        },
    }
}

/// Each leftover folder's entries (not following symlinks).
fn read_library(home: &Path, folders: &[&str]) -> Vec<FolderEntries> {
    folders
        .iter()
        .filter_map(|folder| {
            let folder = home.join(folder);
            let (mut dir, _) = open_absolute(&folder)?;
            let mut entries = Vec::new();
            while let Some(Ok(name)) = dir.next_name() {
                if entries.len() >= MAX_ENTRIES_PER_FOLDER {
                    break;
                }
                let Ok(text) = name.to_str() else {
                    continue;
                };
                let Ok(stat) = dir.stat_child(&name) else {
                    continue;
                };
                if stat.is_symlink() || !(stat.is_dir() || stat.is_file()) {
                    continue;
                }
                entries.push((text.to_owned(), stat));
            }
            Some(FolderEntries { folder, entries })
        })
        .collect()
}

/// Whether `bundle`'s name is also the name or bundle ID of another app in `installed` or of
/// an app in `running` (other than `bundle` itself): entries named for it may be that app's.
fn name_shared(bundle: &Bundle, installed: &[Bundle], running: &[RunningBundle]) -> bool {
    let name = bundle.name.trim();
    let same = |other: &str| other.trim().eq_ignore_ascii_case(name);
    let itself = |id: &str| {
        bundle
            .bundle_id
            .as_deref()
            .is_some_and(|own| own.eq_ignore_ascii_case(id))
    };
    installed.iter().any(|other| {
        other.id != bundle.id && (same(&other.name) || other.bundle_id.as_deref().is_some_and(same))
    }) || running
        .iter()
        .any(|app| !itself(&app.id) && (same(&app.name) || same(&app.id)))
}

/// The entries of `library` belonging to `bundle`, matched by bundle ID or by its name. The
/// name is left out when another installed or running app shares it (`name_shared`).
fn leftovers_of(
    bundle: &Bundle,
    installed: &[Bundle],
    running: &[RunningBundle],
    library: &[FolderEntries],
) -> Vec<(PathBuf, FileStat, String)> {
    let by_name = (!name_shared(bundle, installed, running)).then_some(bundle.name.as_str());
    let owners: Vec<&str> = bundle
        .bundle_id
        .as_deref()
        .into_iter()
        .chain(by_name)
        .collect();
    let mut found = Vec::new();
    for folder in library {
        for (name, stat) in &folder.entries {
            if let Some(owner) = owners.iter().find(|owner| leftover_matches(name, owner)) {
                found.push((folder.folder.join(name), *stat, (*owner).to_owned()));
            }
        }
    }
    found
}

/// The bundle ID a Library entry is named for, when it looks like one, isn't Apple's, and no
/// installed or running app (or another app of the same vendor) could own it.
fn orphan_owner(name: &str, installed: &[&Bundle], running: &[RunningBundle]) -> Option<String> {
    let lower = name.to_lowercase();
    let stem = [".plist", ".savedstate", ".binarycookies"]
        .iter()
        .find_map(|suffix| lower.strip_suffix(suffix))
        .unwrap_or(&lower);
    let mut parts: Vec<&str> = stem.split('.').collect();
    // `ByHost/<id>.<host UUID>.plist`: the host part isn't the app's.
    if parts
        .last()
        .is_some_and(|last| last.len() == 36 && last.matches('-').count() == 4)
    {
        parts.pop();
    }
    if parts.len() < 3
        || !ID_PREFIXES.contains(&parts[0])
        || parts.iter().any(|part| {
            part.is_empty()
                || !part
                    .chars()
                    .all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_')
        })
    {
        return None;
    }
    let owner = parts.join(".");
    if owner.starts_with("com.apple.") {
        return None;
    }
    let vendor = format!("{}.{}.", parts[0], parts[1]);
    let claimed = |id: &str| {
        let id = id.to_lowercase();
        leftover_matches(name, &id)
            || owner.starts_with(&format!("{id}."))
            || id == owner
            || id.starts_with(&vendor)
    };
    if installed
        .iter()
        .filter_map(|bundle| bundle.bundle_id.as_deref())
        .any(claimed)
        || running.iter().any(|app| claimed(&app.id))
    {
        return None;
    }
    // A name that matches the leftover rules for the owner it gives, so its bounds hold.
    leftover_matches(name, &owner).then_some(owner)
}

/// Folder name extensions of bundles and packages, which hold no apps of their own to list
/// (`Logi Options+ Driver Installer.bundle/…app`). A suite folder may still have a dot in
/// its name (`Cisco Packet Tracer 9.0.1`, `Chrome Apps.localized`).
const BUNDLE_EXTENSIONS: &[&str] = &[
    "app",
    "appex",
    "bundle",
    "component",
    "framework",
    "kext",
    "mdimporter",
    "pkg",
    "mpkg",
    "plugin",
    "prefpane",
    "qlgenerator",
    "saver",
    "xpc",
];

fn bundle_like(name: &str) -> bool {
    Path::new(name).extension().is_some_and(|extension| {
        let extension = extension.to_string_lossy().to_lowercase();
        BUNDLE_EXTENSIONS.contains(&extension.as_str())
    })
}

/// Finds app bundles in an apps folder and its plain subfolders, through handles, never
/// following symlinks or leaving the folder's volume.
struct AppFinder<'a> {
    home: Option<&'a Path>,
    running: &'a [RunningBundle],
    now_ms: u64,
    cancel: &'a AtomicBool,
    links: &'a mut Links,
    /// Bundles already listed (device, inode): `/Applications/Utilities` is both a folder
    /// of `/Applications` and an apps folder of its own.
    seen: HashSet<(u64, u64)>,
    bundles: Vec<Bundle>,
    apps: Vec<AppEntry>,
}

impl AppFinder<'_> {
    /// Lists the apps in `folder` (open as `dir` on device `dev`), `depth` folders below an
    /// apps folder. `system`: macOS's own folder, whose apps are never removed.
    fn read(&mut self, folder: &Path, mut dir: DirHandle, dev: u64, depth: usize, system: bool) {
        let mut subfolders = Vec::new();
        let mut entries = 0_usize;
        while let Some(Ok(name)) = dir.next_name() {
            entries += 1;
            if entries > MAX_ENTRIES_PER_FOLDER
                || self.bundles.len() >= MAX_APPS
                || self.cancel.load(Ordering::Relaxed)
            {
                break;
            }
            let Ok(text) = name.to_str() else {
                continue;
            };
            // A symlinked app or folder (Safari links into the system) isn't followed.
            let Ok(stat) = dir.stat_child(&name) else {
                continue;
            };
            if !stat.is_dir() || stat.dev != dev {
                continue;
            }
            if let Some(stem) = text.strip_suffix(".app") {
                if self.seen.insert((stat.dev, stat.ino)) {
                    let path = folder.join(text);
                    self.add(&dir, &name, stem, path, stat, dev, system);
                }
            } else if depth < MAX_APP_DEPTH && !text.starts_with('.') && !bundle_like(text) {
                let text = text.to_owned();
                subfolders.push((name, text, stat));
            }
        }
        for (name, text, stat) in subfolders {
            if self.bundles.len() >= MAX_APPS || self.cancel.load(Ordering::Relaxed) {
                break;
            }
            let Ok((sub, opened)) = dir.open_child(&name) else {
                continue;
            };
            // A bundle without a known extension still has a `Contents` folder.
            if opened.dev != dev || opened.ino != stat.ino || sub.stat_child(c"Contents").is_ok() {
                continue;
            }
            self.read(&folder.join(text), sub, dev, depth + 1, system);
        }
    }

    #[allow(clippy::too_many_arguments)]
    fn add(
        &mut self,
        dir: &DirHandle,
        name: &CStr,
        stem: &str,
        path: PathBuf,
        stat: FileStat,
        dev: u64,
        system: bool,
    ) {
        let info = read_info(dir, name, dev).unwrap_or_default();
        let display = info.name.clone().unwrap_or_else(|| stem.to_owned());
        // Part of macOS: in its own folder, or Apple's and not from the App Store (Apple's
        // App Store apps, such as Xcode or Logic Pro, can be removed like any other).
        let apple = system || (apple_id(info.bundle_id.as_deref()) && !info.store_receipt);
        let measured = match dir.open_child(name) {
            Ok((bundle, opened)) if opened.ino == stat.ino => {
                measure_dir(bundle, dev, self.links, self.cancel)
            }
            _ => Measured {
                bytes: 0,
                files: 0,
                lower_bound: true,
                parts: Vec::new(),
                newest_modified_s: 0,
            },
        };
        let id = new_id(self.now_ms);
        let is_running = info.bundle_id.as_deref().is_some_and(|bundle_id| {
            self.running
                .iter()
                .any(|app| app.id.eq_ignore_ascii_case(bundle_id))
        });
        self.apps.push(AppEntry {
            id: id.clone(),
            name: display.clone(),
            bundle_id: info.bundle_id.clone(),
            version: info.version,
            location: path
                .parent()
                .map(|parent| display_path(parent, self.home))
                .unwrap_or_default(),
            bytes: measured.bytes,
            lower_bound: measured.lower_bound,
            modified_ms: modified_ms(stat.modified_s),
            running: is_running,
            apple,
            leftovers: Vec::new(),
            leftover_bytes: 0,
        });
        self.bundles.push(Bundle {
            id,
            path,
            stat,
            name: display,
            bundle_id: info.bundle_id,
            apple,
        });
    }
}

#[derive(Debug, Default, PartialEq, Eq)]
struct Info {
    bundle_id: Option<String>,
    name: Option<String>,
    version: Option<String>,
    /// It has an App Store receipt (`Contents/_MASReceipt`).
    store_receipt: bool,
}

fn read_info(applications: &DirHandle, bundle: &CStr, dev: u64) -> Option<Info> {
    use std::os::unix::fs::MetadataExt;

    let (app, opened) = applications.open_child(bundle).ok()?;
    if opened.dev != dev {
        return None;
    }
    let (contents, opened) = app.open_child(c"Contents").ok()?;
    if opened.dev != dev {
        return None;
    }
    let store_receipt = contents
        .stat_child(c"_MASReceipt")
        .is_ok_and(|receipt| receipt.is_dir());
    let file = contents.open_file_child(c"Info.plist").ok()?;
    let metadata = file.metadata().ok()?;
    if !metadata.is_file() || metadata.dev() != dev || metadata.len() > MAX_PLIST_BYTES {
        return None;
    }
    let mut bytes = Vec::new();
    file.take(MAX_PLIST_BYTES).read_to_end(&mut bytes).ok()?;
    Some(Info {
        store_receipt,
        ..parse_info(&bytes)
    })
}

/// The bundle ID, display name and version from an `Info.plist` (XML or binary).
fn parse_info(bytes: &[u8]) -> Info {
    let Ok(value) = plist::Value::from_reader(std::io::Cursor::new(bytes)) else {
        return Info::default();
    };
    let Some(dictionary) = value.as_dictionary() else {
        return Info::default();
    };
    let text = |key: &str| {
        dictionary
            .get(key)?
            .as_string()
            .filter(|text| !text.is_empty() && text.len() <= 255 && !text.as_bytes().contains(&0))
            .map(str::to_owned)
    };
    Info {
        bundle_id: text("CFBundleIdentifier"),
        name: text("CFBundleDisplayName").or_else(|| text("CFBundleName")),
        version: text("CFBundleShortVersionString"),
        store_receipt: false,
    }
}

/// Installers directly in Downloads and on the Desktop.
fn find_installers(
    home: &Path,
    bundles: &[Bundle],
    now_ms: u64,
    review: &mut Vec<ReviewItem>,
) -> Vec<InstallerEntry> {
    let normalized = |text: &str| -> String {
        text.chars()
            .filter(char::is_ascii_alphanumeric)
            .collect::<String>()
            .to_lowercase()
    };
    let mut found = Vec::new();
    for folder in ["Downloads", "Desktop"] {
        let folder = home.join(folder);
        let Some((mut dir, _)) = open_absolute(&folder) else {
            continue;
        };
        while let Some(Ok(name)) = dir.next_name() {
            if found.len() >= MAX_ENTRIES_PER_FOLDER {
                break;
            }
            let Ok(text) = name.to_str() else {
                continue;
            };
            if !is_installer_name(text) {
                continue;
            }
            let Ok(stat) = dir.stat_child(&name) else {
                continue;
            };
            // A `.dmg` or `.pkg` is a file; a flat package folder isn't offered.
            if !stat.is_file() {
                continue;
            }
            let stem = normalized(
                Path::new(text)
                    .file_stem()
                    .and_then(|s| s.to_str())
                    .unwrap_or_default(),
            );
            let installed_app = bundles
                .iter()
                .filter(|bundle| !bundle.apple)
                .find(|bundle| {
                    let app = normalized(&bundle.name);
                    app.len() >= 3 && stem.starts_with(&app)
                })
                .map(|bundle| bundle.name.clone());
            let id = new_id(now_ms);
            let path = folder.join(text);
            let measured = Measured {
                bytes: stat.blocks.saturating_mul(512),
                files: 1,
                lower_bound: false,
                parts: Vec::new(),
                newest_modified_s: stat.modified_s,
            };
            found.push(InstallerEntry {
                review_id: id.clone(),
                name: text.to_owned(),
                location: display_path(&folder, Some(home)),
                bytes: measured.bytes,
                modified_ms: modified_ms(stat.modified_s),
                installed_app,
            });
            review.push(ReviewItem {
                id,
                kind: Kind::Installer,
                name: text.to_owned(),
                path,
                stat,
                measured,
                owner_removed: false,
            });
        }
    }
    found.sort_by_key(|entry| std::cmp::Reverse(entry.bytes));
    found
}

#[cfg(test)]
mod tests;
