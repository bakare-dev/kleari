//! Commands for the Apps page (ADR-017): a read-only scan, sending leftovers and installers to
//! Cleanup's review, and removing an app, which moves its bundle to the Trash through macOS
//! and sends what it left in the Library to the review. Nothing here deletes anything; the
//! leftovers move only after the user approves a preview, into quarantine.

use std::os::unix::fs::MetadataExt;
use std::path::Path;
use std::sync::atomic::AtomicBool;
use std::time::{SystemTime, UNIX_EPOCH};

use serde::Serialize;
use tauri::{AppHandle, Manager, State};

use crate::apps::{self, AppsScan, AppsState, ScanBusy, ScanStatus};
use crate::cleanup::execute::PreviewView;
use crate::cleanup::intake::Intake;
use crate::cleanup_commands::{blocking_failed, check_ids, home};
use crate::commands::{CommandError, CommandErrorCode};
use crate::history::History;
use crate::persistence::{Event, EventKind};
use crate::system_monitor::open_paths;
use crate::system_monitor::running_apps;

fn unix_time_ms() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .ok()
        .and_then(|elapsed| u64::try_from(elapsed.as_millis()).ok())
        .unwrap_or(0)
}

/// Lists installed apps, leftovers of apps that are gone and installers, read-only.
#[tauri::command]
pub async fn start_apps_scan(app: AppHandle) -> Result<AppsScan, CommandError> {
    let cancel = app
        .state::<AppsState>()
        .begin()
        .map_err(|ScanBusy| CommandError::from(CommandErrorCode::AppsScanInProgress))?;
    tauri::async_runtime::spawn_blocking(move || {
        let home = crate::storage::home_dir();
        // Without the running apps, none is shown as open; removing reads them again and
        // refuses to go on without them.
        let running = running_apps::running_bundles(&app).unwrap_or_default();
        // A leftover something has open isn't offered; preparing one reads this again.
        let open = open_paths::read().ok();
        let (result, bundles, review) = apps::scan(
            &apps::app_folders(home.as_deref()),
            &apps::system_app_folders(),
            home.as_deref(),
            &running,
            open.as_ref(),
            unix_time_ms(),
            &cancel,
        );
        let completed = result.status == ScanStatus::Completed;
        app.state::<AppsState>()
            .finish(completed.then_some((bundles, review)));
        result
    })
    .await
    .map_err(|_| CommandError::from(CommandErrorCode::AppsScanFailed))
}

#[tauri::command]
pub fn cancel_apps_scan(state: State<'_, AppsState>) {
    state.cancel();
}

/// Sends leftovers and installers from the last scan to Cleanup's review. Returns the IDs sent.
#[tauri::command]
pub async fn prepare_app_items_removal(
    app: AppHandle,
    ids: Vec<String>,
) -> Result<PreviewView, CommandError> {
    check_ids(&ids)?;
    tauri::async_runtime::spawn_blocking(move || {
        let home = home()?;
        let running = running_apps::running_bundles(&app).unwrap_or_default();
        let history = app.state::<History>();
        let excluded = history.exclusions()?;
        // Unread, everything counts as open (fail closed); read again before anything moves.
        let open = open_paths::read().ok();
        let items = app.state::<AppsState>().review_items(&ids);
        let intake = Intake {
            home: &home,
            running: &running,
            // Each leftover or installer is held back while anything inside it is open.
            open: open.as_ref(),
            store_dev: history.store.volume(),
            now_ms: unix_time_ms(),
            excluded: &excluded,
        };
        crate::cleanup_commands::prepare_removal(&app, intake.app_items(items))
    })
    .await
    .map_err(blocking_failed)?
}

/// Prepares the caches of the installed apps `ids` (from the last scan) for removal on the
/// page that shows them: only their folders in `~/Library/Caches`, as Cleanup's app caches.
#[tauri::command]
pub async fn prepare_app_caches_removal(
    app: AppHandle,
    ids: Vec<String>,
) -> Result<PreviewView, CommandError> {
    check_ids(&ids)?;
    tauri::async_runtime::spawn_blocking(move || {
        let home = home()?;
        let running = running_apps::running_bundles(&app).unwrap_or_default();
        let history = app.state::<History>();
        let excluded = history.exclusions()?;
        let state = app.state::<AppsState>();
        let cancel = AtomicBool::new(false);
        let installed = state.bundles();
        let items: Vec<_> = ids
            .iter()
            .filter_map(|id| state.bundle(id))
            .flat_map(|bundle| {
                apps::caches_of(
                    &bundle,
                    &installed,
                    &running,
                    &home,
                    unix_time_ms(),
                    &cancel,
                )
            })
            .collect();
        let open = open_paths::read().ok();
        let intake = Intake {
            home: &home,
            running: &running,
            open: open.as_ref(),
            store_dev: history.store.volume(),
            now_ms: unix_time_ms(),
            excluded: &excluded,
        };
        crate::cleanup_commands::prepare_removal(&app, intake.app_items(items))
    })
    .await
    .map_err(blocking_failed)?
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase", tag = "status")]
pub enum RemoveOutcome {
    /// In the Trash. What it left in your Library is prepared for removal on the Apps page:
    /// its preview, for "Also remove what it left?" (empty if it left nothing).
    #[serde(rename_all = "camelCase")]
    Removed {
        leftovers: u64,
        leftover_bytes: u64,
        preview: PreviewView,
    },
    /// It's open: quit it first.
    Running,
    /// Part of macOS, or not where apps are installed: never removed.
    Refused,
    /// It changed or went away since the scan: scan again.
    Changed,
    /// macOS didn't move it, and it belongs to another account (an administrator's installer,
    /// or the App Store): Kleari never asks for administrator rights.
    AdminOwned,
    /// macOS didn't move it (usually the App Management permission).
    Failed,
}

/// Whether the bundle belongs to an account other than `uid`. `false` if it can't be read.
fn owned_by_other(path: &Path, uid: u32) -> bool {
    std::fs::symlink_metadata(path).is_ok_and(|found| found.uid() != uid)
}

/// Moves an app from the last scan to the Trash, then prepares its leftovers for removal.
#[tauri::command]
pub async fn remove_app(app: AppHandle, id: String) -> Result<RemoveOutcome, CommandError> {
    check_ids(std::slice::from_ref(&id))?;
    tauri::async_runtime::spawn_blocking(move || {
        let home = home()?;
        let state = app.state::<AppsState>();
        let Some(bundle) = state.bundle(&id) else {
            return Ok(RemoveOutcome::Changed);
        };
        if bundle.apple || !apps::bundle_in_bounds(&bundle.path, &apps::app_folders(Some(&home))) {
            return Ok(RemoveOutcome::Refused);
        }
        // Read fresh; without it nothing is removed.
        let running =
            running_apps::running_bundles(&app).map_err(|running_apps::Unavailable| {
                CommandError::from(CommandErrorCode::CleanupUnavailable)
            })?;
        let open = bundle.bundle_id.as_deref().is_some_and(|bundle_id| {
            running
                .iter()
                .any(|app| app.id.eq_ignore_ascii_case(bundle_id))
        });
        if open {
            return Ok(RemoveOutcome::Running);
        }
        if !same_bundle(&bundle) {
            return Ok(RemoveOutcome::Changed);
        }
        if !crate::uninstall::trash(&bundle.path) {
            // SAFETY: getuid has no preconditions and can't fail.
            let uid = unsafe { libc::getuid() };
            return Ok(if owned_by_other(&bundle.path, uid) {
                RemoveOutcome::AdminOwned
            } else {
                RemoveOutcome::Failed
            });
        }
        state.forget(&id);
        let history = app.state::<History>();
        let mut event = Event::new(EventKind::AppRemoved, unix_time_ms(), "completed", 1, 0);
        event.subject = Some(bundle.name.clone());
        history.note(&event);

        let cancel = AtomicBool::new(false);
        // The apps still installed: `forget` above took this one out.
        let installed = state.bundles();
        let items = apps::leftovers_for_removed(
            &bundle,
            &installed,
            &running,
            &home,
            unix_time_ms(),
            &cancel,
        );
        let excluded = history.exclusions()?;
        // The app is gone, but a helper it installed may still run from its data.
        let open = open_paths::read().ok();
        let intake = Intake {
            home: &home,
            running: &running,
            open: open.as_ref(),
            store_dev: history.store.volume(),
            now_ms: unix_time_ms(),
            excluded: &excluded,
        };
        let candidates = intake.app_items(items);
        let leftover_bytes = candidates
            .iter()
            .fold(0_u64, |total, item| total.saturating_add(item.bytes));
        let leftovers = u64::try_from(candidates.len()).unwrap_or(u64::MAX);
        let preview = crate::cleanup_commands::prepare_removal(&app, candidates)?;
        Ok(RemoveOutcome::Removed {
            leftovers,
            leftover_bytes,
            preview,
        })
    })
    .await
    .map_err(blocking_failed)?
}

/// Whether the bundle is still the folder the scan found (same device and inode), read
/// without following symlinks.
fn same_bundle(bundle: &apps::Bundle) -> bool {
    let (Some(parent), Some(name)) = (bundle.path.parent(), bundle.path.file_name()) else {
        return false;
    };
    let Ok(name) = std::ffi::CString::new(std::os::unix::ffi::OsStrExt::as_bytes(name)) else {
        return false;
    };
    crate::developer::open_absolute(parent)
        .and_then(|(dir, _)| dir.stat_child(&name).ok())
        .is_some_and(|now| now.is_dir() && now.dev == bundle.stat.dev && now.ino == bundle.stat.ino)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_another_accounts_bundle_counts_as_admin_owned() {
        let path = Path::new(env!("CARGO_MANIFEST_DIR"));
        let owner = std::fs::metadata(path).expect("crate folder").uid();
        assert!(!owned_by_other(path, owner));
        assert!(owned_by_other(path, owner.wrapping_add(1)));
        assert!(!owned_by_other(&path.join("no-such.app"), owner));
    }
}
