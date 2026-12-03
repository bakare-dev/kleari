//! Whether Android Studio is installed. Without it, the Android SDK may be removed; with it,
//! or when that can't be told, the SDK stays inspect only.

use std::path::{Path, PathBuf};

/// The catalog ID of the Android SDK.
pub const SDK_ID: &str = "androidSdk";

/// Android Studio's bundle ID; preview and canary builds add a suffix.
const STUDIO_ID: &str = "com.google.android.studio";

/// Where older JetBrains Toolbox versions keep it, outside the apps folders.
const TOOLBOX_STUDIO: &str = "Library/Application Support/JetBrains/Toolbox/apps/AndroidStudio";

/// Whether Android Studio is certainly not in `app_folders` (`apps::app_folders`) or an older
/// Toolbox's folder. Anything that can't be read counts as installed (fail closed).
pub fn studio_absent(home: Option<&Path>, app_folders: &[PathBuf]) -> bool {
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
    fn an_older_jetbrains_toolbox_install_counts_as_installed() {
        let fixture = Fixture::new("toolbox");
        std::fs::create_dir_all(fixture.0.join(TOOLBOX_STUDIO)).expect("toolbox");
        assert!(!fixture.absent());
    }

    #[test]
    fn the_scan_offers_the_sdk_only_without_android_studio_and_never_changes_avd() {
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
        let sdk_offered = || {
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
                .find(|cache| cache.id == "androidSdk")
                .expect("sdk listed");
            let kept = scan
                .review_items
                .iter()
                .any(|item| matches!(item.kind, super::super::ReviewKind::Cache("androidSdk")));
            assert_eq!(cache.review_id.is_some(), kept);
            kept
        };
        assert!(sdk_offered());
        fixture.app("Applications/Android Studio.app", STUDIO_ID);
        assert!(!sdk_offered());
    }
}
