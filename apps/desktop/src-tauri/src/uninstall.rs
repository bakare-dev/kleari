//! Uninstalling Kleari from Settings: everything Kleari put on this Mac goes to the Trash
//! (so it can still be recovered until the Trash is emptied), never deleted outright. It
//! refuses while Quarantine holds anything, because those items are the user's files. The
//! privacy permissions macOS gave Kleari are reset first (`identity::reset_permissions`); if
//! that fails, the page gives the command.

use std::path::{Path, PathBuf};
#[cfg(target_os = "macos")]
use std::time::{Duration, Instant};

use serde::Serialize;

/// What Kleari keeps on this Mac, besides the app itself, for the bundle `identifier`.
pub fn data_locations(home: &Path, identifier: &str) -> Vec<PathBuf> {
    let library = home.join("Library");
    vec![
        library.join("Application Support").join(identifier),
        library.join("Caches").join(identifier),
        library.join("WebKit").join(identifier),
        library.join("HTTPStorages").join(identifier),
        library
            .join("Saved Application State")
            .join(format!("{identifier}.savedState")),
        library
            .join("Preferences")
            .join(format!("{identifier}.plist")),
        // Kleari's own log (`log.rs`), named for the app rather than the identifier.
        crate::log::folder(home),
    ]
}

/// The running app's own bundle, if it is one (a `.app` folder), so it can go to the Trash
/// too. `None` in development, where there is no bundle to remove.
pub fn app_bundle(executable: &Path) -> Option<PathBuf> {
    // <bundle>.app/Contents/MacOS/<executable>
    let bundle = executable.parent()?.parent()?.parent()?;
    let is_app = bundle
        .extension()
        .is_some_and(|extension| extension == "app")
        && executable.parent()?.file_name()? == "MacOS"
        && executable.parent()?.parent()?.file_name()? == "Contents";
    is_app.then(|| bundle.to_path_buf())
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Uninstalled {
    /// What was moved to the Trash, shown as `~/…`.
    pub moved: Vec<String>,
    /// What existed but couldn't be moved, shown as `~/…`.
    pub failed: Vec<String>,
    /// Open at login was on and macOS didn't turn it off; its reason, when it gave one.
    pub login_item_kept: Option<String>,
    /// macOS forgot the permissions it gave Kleari (`tccutil reset All`). False: the page
    /// gives the command to run.
    pub permissions_reset: bool,
    /// What happened to an icon of Kleari's kept in the Dock.
    pub dock_icon: DockIcon,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum DockIcon {
    /// The Dock listed none, or the app didn't move so its icon stays.
    Absent,
    /// Removed: the Dock restarted and its lists no longer name the app.
    #[cfg_attr(not(target_os = "macos"), allow(dead_code))]
    Removed,
    /// The Dock's settings couldn't be changed, or it wasn't seen to restart without the
    /// icon: drag it off.
    Kept,
}

/// The Dock's lists an app's own icon can be in: pinned, and recently used.
#[cfg(target_os = "macos")]
const DOCK_LISTS: [&str; 2] = ["persistent-apps", "recent-apps"];

/// Removes from the Dock the icons of the apps with these bundle identifiers, and nothing
/// else, then restarts the Dock if anything changed: macOS has no way for an app to unpin
/// itself, so this edits the Dock's own settings.
#[cfg(target_os = "macos")]
pub fn remove_dock_icon(identifiers: &[&str]) -> DockIcon {
    use objc2::AnyThread;
    use objc2_foundation::{NSString, NSUserDefaults};

    let domain = NSString::from_str("com.apple.dock");
    let Some(dock) = NSUserDefaults::initWithSuiteName(NSUserDefaults::alloc(), Some(&domain))
    else {
        return DockIcon::Kept;
    };
    let mut changed = false;
    for list in DOCK_LISTS {
        let key = NSString::from_str(list);
        let Some(entries) = dock.arrayForKey(&key) else {
            continue;
        };
        if let Some(rest) = without_apps(&entries, identifiers) {
            // SAFETY: an array of the same property-list entries the Dock stored.
            unsafe { dock.setObject_forKey(Some(&rest), &key) };
            changed = true;
        }
    }
    if !changed {
        return DockIcon::Absent;
    }
    // The lists are read back after the restart, in case the Dock wrote its old ones again as
    // it ended; the second `synchronize` fetches what is stored now.
    let listed = || {
        DOCK_LISTS.iter().any(|list| {
            dock.arrayForKey(&NSString::from_str(list))
                .is_some_and(|entries| without_apps(&entries, identifiers).is_some())
        })
    };
    if dock.synchronize() && restart_dock() && dock.synchronize() && !listed() {
        DockIcon::Removed
    } else {
        DockIcon::Kept
    }
}

/// The Dock's own program: anything else claiming to be the Dock is left alone.
#[cfg(target_os = "macos")]
const DOCK_PROGRAM: &str = "/System/Library/CoreServices/Dock.app/Contents/MacOS/Dock";
/// How long the Dock gets to end and start again.
#[cfg(target_os = "macos")]
const DOCK_WAIT: Duration = Duration::from_secs(5);

/// The processes running `program` that this user may signal (their own).
#[cfg(target_os = "macos")]
fn running(program: &str) -> Vec<libc::pid_t> {
    use crate::system_monitor::open_paths::{all_pids, executable};

    all_pids()
        .unwrap_or_default()
        .into_iter()
        .filter(|&pid| executable(pid).is_some_and(|path| path == Path::new(program)))
        // SAFETY: signal 0 sends nothing; it only asks whether a signal would be allowed.
        .filter(|&pid| unsafe { libc::kill(pid, 0) } == 0)
        .collect()
}

/// A new process has taken over, and none of the old ones is left.
#[cfg(target_os = "macos")]
fn replaced(old: &[libc::pid_t], now: &[libc::pid_t]) -> bool {
    !now.is_empty() && now.iter().all(|pid| !old.contains(pid))
}

/// Asks this user's Dock to end, as `killall Dock` does, and waits to see macOS start it
/// again. `false` if that wasn't seen.
#[cfg(target_os = "macos")]
fn restart_dock() -> bool {
    let old = running(DOCK_PROGRAM);
    let mut asked = false;
    for &pid in &old {
        // SAFETY: a signal to one process (listed pids are positive, never a group or all).
        asked |= unsafe { libc::kill(pid, libc::SIGTERM) } == 0;
    }
    if !asked {
        return false;
    }
    let deadline = Instant::now() + DOCK_WAIT;
    while Instant::now() < deadline {
        std::thread::sleep(Duration::from_millis(100));
        if replaced(&old, &running(DOCK_PROGRAM)) {
            return true;
        }
    }
    false
}

#[cfg(not(target_os = "macos"))]
pub fn remove_dock_icon(_identifiers: &[&str]) -> DockIcon {
    DockIcon::Absent
}

/// The Dock entries other than those of `identifiers`; `None` if none of them is theirs. An
/// entry that isn't shaped as expected is somebody else's and stays.
#[cfg(target_os = "macos")]
fn without_apps(
    entries: &objc2_foundation::NSArray<objc2::runtime::AnyObject>,
    identifiers: &[&str],
) -> Option<objc2::rc::Retained<objc2_foundation::NSArray<objc2::runtime::AnyObject>>> {
    use objc2_foundation::{ns_string, NSArray, NSDictionary, NSString};

    let all: Vec<_> = entries.iter().collect();
    let rest: Vec<_> = all
        .iter()
        .filter(|entry| {
            let identifier = entry
                .downcast_ref::<NSDictionary>()
                .and_then(|entry| entry.objectForKey(ns_string!("tile-data")))
                .and_then(|tile| {
                    tile.downcast_ref::<NSDictionary>()?
                        .objectForKey(ns_string!("bundle-identifier"))
                })
                .and_then(|id| id.downcast_ref::<NSString>().map(NSString::to_string));
            !identifier.is_some_and(|id| identifiers.contains(&id.as_str()))
        })
        .cloned()
        .collect();
    (rest.len() < all.len()).then(|| NSArray::from_retained_slice(&rest))
}

/// Moves each existing location to the Trash. Only locations that don't exist are skipped;
/// one that can't even be checked is reported as not moved.
pub fn move_to_trash(locations: &[PathBuf], home: Option<&Path>) -> Uninstalled {
    let shown = |path: &Path| crate::system_monitor::display_path(path, home);
    let mut done = Uninstalled {
        moved: Vec::new(),
        failed: Vec::new(),
        login_item_kept: None,
        permissions_reset: false,
        dock_icon: DockIcon::Absent,
    };
    for location in locations {
        match std::fs::symlink_metadata(location) {
            Err(error) if error.kind() == std::io::ErrorKind::NotFound => continue,
            Err(_) => {
                done.failed.push(shown(location));
                continue;
            }
            Ok(_) => {}
        }
        if trash(location) {
            done.moved.push(shown(location));
        } else {
            done.failed.push(shown(location));
        }
    }
    done
}

/// Moves `path` to the Trash through macOS, which keeps "Put Back" working.
#[cfg(target_os = "macos")]
pub fn trash(path: &Path) -> bool {
    use objc2_foundation::{NSFileManager, NSURL};
    let Some(url) = NSURL::from_file_path(path) else {
        return false;
    };
    NSFileManager::defaultManager()
        .trashItemAtURL_resultingItemURL_error(&url, None)
        .is_ok()
}

#[cfg(not(target_os = "macos"))]
pub fn trash(_path: &Path) -> bool {
    false
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_klearis_own_locations_are_listed() {
        let home = Path::new("/Users/someone");
        let locations = data_locations(home, "dev.kleari.app");
        assert!(locations
            .iter()
            .all(|path| path.starts_with("/Users/someone/Library")));
        assert!(locations.iter().all(|path| {
            path.to_string_lossy().contains("dev.kleari.app")
                || path == Path::new("/Users/someone/Library/Logs/Kleari")
        }));
        assert!(locations.contains(&PathBuf::from(
            "/Users/someone/Library/Application Support/dev.kleari.app"
        )));
        assert!(locations.contains(&PathBuf::from(
            "/Users/someone/Library/Preferences/dev.kleari.app.plist"
        )));
    }

    #[test]
    fn the_app_itself_is_found_only_when_running_from_its_bundle() {
        assert_eq!(
            app_bundle(Path::new("/Applications/Kleari.app/Contents/MacOS/kleari")),
            Some(PathBuf::from("/Applications/Kleari.app"))
        );
        // A development build has no bundle to remove.
        assert_eq!(
            app_bundle(Path::new("/Users/someone/code/target/debug/kleari")),
            None
        );
        assert_eq!(
            app_bundle(Path::new("/Applications/Other/Contents/MacOS/kleari")),
            None
        );
        assert_eq!(
            app_bundle(Path::new("/Applications/Kleari.app/Resources/x/kleari")),
            None
        );
    }

    /// Dock entries built in memory; the real Dock's settings are never read or written here.
    #[cfg(target_os = "macos")]
    #[test]
    fn only_klearis_dock_entries_are_taken_out() {
        use objc2::rc::Retained;
        use objc2::runtime::AnyObject;
        use objc2_foundation::{ns_string, NSArray, NSDictionary, NSString};

        fn object<T: objc2::Message>(value: &T) -> Retained<AnyObject> {
            // SAFETY: every Objective-C object is an `AnyObject`.
            unsafe { Retained::cast_unchecked(objc2::Message::retain(value)) }
        }
        let entry = |id: &str| {
            let id = object(&*NSString::from_str(id));
            let tile = NSDictionary::from_slices(&[ns_string!("bundle-identifier")], &[&*id]);
            let tile = object(&*tile);
            object(&*NSDictionary::from_slices(
                &[ns_string!("tile-data")],
                &[&*tile],
            ))
        };
        let ours = ["dev.kleari.app", "dev.bakare.kleari"];
        let odd = object(ns_string!("not an entry"));
        let dock = NSArray::from_retained_slice(&[
            entry("com.apple.Safari"),
            entry("dev.kleari.app"),
            odd,
            entry("dev.bakare.kleari"),
            entry("dev.kleari.app.other"),
        ]);
        let rest = without_apps(&dock, &ours).expect("changed");
        assert_eq!(rest.len(), 3);
        // Nothing of ours left: nothing to change, so the Dock isn't restarted.
        assert!(without_apps(&rest, &ours).is_none());
    }

    #[cfg(target_os = "macos")]
    #[test]
    fn the_dock_counts_as_restarted_only_when_a_new_one_has_taken_over() {
        assert!(replaced(&[10], &[11]));
        // Not ended yet, not started yet, or the old one still there beside a new one.
        assert!(!replaced(&[10], &[10]));
        assert!(!replaced(&[10], &[]));
        assert!(!replaced(&[10], &[10, 11]));
    }

    /// Only the program at the exact path counts, whatever it calls itself.
    #[cfg(target_os = "macos")]
    #[test]
    fn processes_are_found_by_their_programs_path() {
        let own = std::env::current_exe().expect("test program");
        let own_pid = libc::pid_t::try_from(std::process::id()).expect("pid");
        assert!(running(own.to_str().expect("UTF-8 path")).contains(&own_pid));
        assert!(running("/nonexistent/Dock").is_empty());
    }

    #[test]
    fn missing_locations_are_skipped_not_reported() {
        let done = move_to_trash(&[PathBuf::from("/nonexistent/kleari-test-location")], None);
        assert!(done.moved.is_empty() && done.failed.is_empty());
    }

    #[test]
    fn a_location_that_cant_be_checked_is_reported_not_skipped() {
        // The OS refuses to look a path with a NUL byte up at all (not "not found").
        let done = move_to_trash(&[PathBuf::from("/nonexistent/kleari\0test")], None);
        assert!(done.moved.is_empty());
        assert_eq!(done.failed.len(), 1);
    }
}
