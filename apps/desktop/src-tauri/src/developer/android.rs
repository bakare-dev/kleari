//! Whether Android Studio is installed. Without it, the Android SDK and emulators may be
//! removed; with it, or when that can't be told, they stay inspect only.

use std::path::{Path, PathBuf};

/// Whether the catalog entry `id` (the SDK or the emulators) is Android Studio's to manage
/// while it is installed.
pub fn managed_by_studio(id: &str) -> bool {
    matches!(id, "androidSdk" | "androidAvd")
}

/// Android Studio's bundle ID; preview and canary builds add a suffix.
const STUDIO_ID: &str = "com.google.android.studio";

/// Where older JetBrains Toolbox versions keep it, outside the apps folders.
const TOOLBOX_STUDIO: &str = "Library/Application Support/JetBrains/Toolbox/apps/AndroidStudio";

/// Whether Kleari finds no Android Studio: none that macOS knows of, wherever it is kept, none
/// in `app_folders` (`apps::app_folders`) and none in an older Toolbox's folder. Anything
/// that can't be read counts as installed (fail closed). A copy macOS has never registered,
/// kept outside those folders, isn't found.
pub fn studio_absent(home: Option<&Path>, app_folders: &[PathBuf]) -> bool {
    !any_in_use(&registered_studios()) && absent_from(home, app_folders)
}

/// Where macOS (Launch Services) says apps with Android Studio's bundle IDs are.
#[cfg(all(target_os = "macos", not(test)))]
fn registered_studios() -> Vec<PathBuf> {
    use objc2_app_kit::NSWorkspace;
    use objc2_foundation::NSString;

    let workspace = NSWorkspace::sharedWorkspace();
    ["", "-EAP", ".preview"]
        .iter()
        .flat_map(|suffix| {
            let id = NSString::from_str(&format!("{STUDIO_ID}{suffix}"));
            workspace
                .URLsForApplicationsWithBundleIdentifier(&id)
                .iter()
                .filter_map(|url| url.path().map(|path| PathBuf::from(path.to_string())))
                .collect::<Vec<_>>()
        })
        .collect()
}

/// Tests don't depend on what this machine has installed; other targets have no such list.
#[cfg(not(all(target_os = "macos", not(test))))]
fn registered_studios() -> Vec<PathBuf> {
    Vec::new()
}

/// Whether any of `copies` is still there and not in a Trash.
fn any_in_use(copies: &[PathBuf]) -> bool {
    copies.iter().any(|copy| {
        let trashed = copy
            .components()
            .any(|part| matches!(part.as_os_str().to_str(), Some(".Trash" | ".Trashes")));
        let gone = std::fs::symlink_metadata(copy)
            .is_err_and(|error| error.kind() == std::io::ErrorKind::NotFound);
        !trashed && !gone
    })
}

fn absent_from(home: Option<&Path>, app_folders: &[PathBuf]) -> bool {
    let no_toolbox = home.is_some_and(|home| {
        std::fs::symlink_metadata(home.join(TOOLBOX_STUDIO))
            .is_err_and(|error| error.kind() == std::io::ErrorKind::NotFound)
    });
    no_toolbox && crate::apps::has_app(app_folders, STUDIO_ID, "android studio") == Some(false)
}

#[cfg(test)]
mod tests {
    use std::os::unix::fs::PermissionsExt;

    use super::*;
    use crate::ids::new_id;

    struct Fixture(PathBuf);

    impl Fixture {
        fn new(tag: &str) -> Self {
            let root = std::env::temp_dir().join(format!("kleari-studio-{tag}-{}", new_id(0)));
            std::fs::create_dir_all(root.join("Applications")).expect("apps");
            Self(std::fs::canonicalize(&root).expect("canonical"))
        }

        fn app(&self, relative: &str, bundle_id: &str) -> PathBuf {
            let app = self.0.join(relative);
            std::fs::create_dir_all(app.join("Contents")).expect("bundle");
            std::fs::write(
                app.join("Contents/Info.plist"),
                format!(
                    "<?xml version=\"1.0\"?><plist version=\"1.0\"><dict>\
                     <key>CFBundleIdentifier</key><string>{bundle_id}</string></dict></plist>"
                ),
            )
            .expect("plist");
            app
        }

        fn absent(&self) -> bool {
            studio_absent(Some(&self.0), &[self.0.join("Applications")])
        }
    }

    impl Drop for Fixture {
        fn drop(&mut self) {
            let _ = std::fs::remove_dir_all(&self.0);
        }
    }

    fn lock(path: &Path, mode: u32) {
        std::fs::set_permissions(path, std::fs::Permissions::from_mode(mode)).expect("mode");
    }

    #[test]
    fn only_other_apps_means_android_studio_is_not_installed() {
        let fixture = Fixture::new("none");
        assert!(fixture.absent());
        fixture.app("Applications/Other.app", "com.example.Other");
        // An iOS app on a Mac has no `Contents` folder.
        std::fs::create_dir_all(fixture.0.join("Applications/Phone.app/Wrapper")).expect("ios");
        assert!(fixture.absent());
        // An apps folder that doesn't exist holds no apps.
        assert!(studio_absent(
            Some(&fixture.0),
            &[fixture.0.join("Applications"), fixture.0.join("Missing")]
        ));
    }

    #[test]
    fn android_studio_is_found_by_bundle_id_under_any_name_and_in_subfolders() {
        for (relative, id) in [
            ("Applications/Android Studio.app", STUDIO_ID),
            (
                "Applications/Renamed.app",
                "com.google.android.studio.preview",
            ),
            (
                "Applications/JetBrains Toolbox/Studio Canary.app",
                "com.google.android.studio-EAP",
            ),
        ] {
            let fixture = Fixture::new("found");
            fixture.app(relative, id);
            assert!(!fixture.absent(), "{relative}");
        }
    }

    #[test]
    fn android_studio_counts_as_installed_when_it_cannot_be_ruled_out() {
        // No folders to look in.
        let fixture = Fixture::new("unknown");
        assert!(!studio_absent(Some(&fixture.0), &[]));
        // The apps folder can't be read.
        lock(&fixture.0.join("Applications"), 0o000);
        let unreadable = fixture.absent();
        lock(&fixture.0.join("Applications"), 0o755);
        assert!(!unreadable);
        // A subfolder can't be read.
        let sub = fixture.0.join("Applications/Locked");
        std::fs::create_dir_all(&sub).expect("sub");
        lock(&sub, 0o000);
        let unreadable = fixture.absent();
        lock(&sub, 0o755);
        std::fs::remove_dir(&sub).expect("remove");
        assert!(!unreadable);
        // An app whose Info.plist can't be read.
        let app = fixture.app("Applications/Mystery.app", "com.example.Mystery");
        lock(&app.join("Contents/Info.plist"), 0o000);
        assert!(!fixture.absent());
        std::fs::remove_dir_all(&app).expect("remove");
        assert!(fixture.absent());
        // A link with its name isn't followed, so it is taken at its word.
        std::os::unix::fs::symlink(
            "/nowhere",
            fixture.0.join("Applications/Android Studio.app"),
        )
        .expect("link");
        assert!(!fixture.absent());
    }

    #[test]
    fn a_copy_macos_knows_of_counts_wherever_it_is_unless_gone_or_in_the_trash() {
        let fixture = Fixture::new("elsewhere");
        let elsewhere = fixture.app("Development/Android Studio.app", STUDIO_ID);
        assert!(any_in_use(&[elsewhere]));
        let trashed = fixture.app(".Trash/Android Studio.app", STUDIO_ID);
        assert!(!any_in_use(&[trashed]));
        assert!(!any_in_use(&[fixture.0.join("Removed/Android Studio.app")]));
        assert!(!any_in_use(&[]));
    }

    #[test]
    fn an_older_jetbrains_toolbox_install_counts_as_installed() {
        let fixture = Fixture::new("toolbox");
        std::fs::create_dir_all(fixture.0.join(TOOLBOX_STUDIO)).expect("toolbox");
        assert!(!fixture.absent());
    }

    #[test]
    fn the_scan_offers_the_sdk_and_emulators_only_without_android_studio() {
        let fixture = Fixture::new("scan");
        for relative in [
            "Library/Android/sdk/platforms/a.jar",
            ".android/avd/Pixel.avd/userdata.img",
        ] {
            let path = fixture.0.join(relative);
            std::fs::create_dir_all(path.parent().expect("parent")).expect("folders");
            std::fs::write(path, vec![1_u8; 1_500_000]).expect("file");
        }
        let apps = [fixture.0.join("Applications")];
        let offered = |id: &str| {
            let cancel = std::sync::atomic::AtomicBool::new(false);
            let scan = super::super::scan_with(
                &apps,
                Some(&fixture.0),
                &[],
                &[],
                None,
                &cancel,
                0,
                |_| {},
            );
            let cache = scan
                .caches
                .iter()
                .find(|cache| cache.id == id)
                .expect("listed");
            let kept = scan.review_items.iter().any(
                |item| matches!(item.kind, super::super::ReviewKind::Cache(kind) if kind == id),
            );
            assert_eq!(cache.review_id.is_some(), kept);
            kept
        };
        assert!(offered("androidSdk") && offered("androidAvd"));
        fixture.app("Applications/Android Studio.app", STUDIO_ID);
        assert!(!offered("androidSdk") && !offered("androidAvd"));
    }
}
