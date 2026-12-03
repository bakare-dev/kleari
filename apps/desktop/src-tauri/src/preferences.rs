//! The user's preferences, kept in the history database (`setting` table) so Rust applies them
//! itself: what a scan leaves out, how long activity is kept, which notifications are sent.
//! Every value is checked against the choices the Settings page offers; a stored value that
//! isn't one of them is replaced by its default, never used.

use std::path::{Path, PathBuf};

use serde::{Deserialize, Serialize};

use crate::cleanup::{ScanMode, ScanOptions};
use crate::persistence::{Database, Unavailable};

/// The key the preferences are stored under; the version changes if their shape does.
const KEY: &str = "preferences.v1";
const DAY_MS: u64 = 86_400_000;

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Preferences {
    /// The mode Cleanup starts with.
    pub default_scan: ScanMode,
    /// The options menu's starting values.
    pub scan_defaults: ScanOptions,
    /// Findings smaller than this are left out of Cleanup's review; 0 is off.
    pub min_size_mb: u32,
    /// Large files changed within this many days aren't suggested; 0 is off.
    pub skip_recent_days: u32,
    /// Quarantine holding more than this is mentioned (and notified, if on); 0 is off.
    pub quarantine_reminder_gb: u32,
    pub notify_scan: bool,
    pub notify_quarantine: bool,
    pub notify_sound: bool,
    /// Activity older than this is deleted (quarantine records are kept).
    pub retention_days: u32,
    /// Kleari sits in the menu bar and keeps running when its window is closed.
    #[serde(default = "on")]
    pub menu_bar: bool,
    /// Check GitHub for a newer Kleari at launch.
    #[serde(default = "on")]
    pub check_for_updates: bool,
    /// Also offer beta releases, not only stable ones (Settings › About). `None` until chosen:
    /// it then follows the installed version, so a beta keeps getting betas and a stable
    /// release only stable ones, as macOS's own betas do (`gets_betas`).
    #[serde(default)]
    pub beta_updates: Option<bool>,
    /// When Kleari scans on its own (ADR-015); off until chosen.
    #[serde(default)]
    pub scan_schedule: ScanSchedule,
    /// The single switch for issue alerts before they had groups (ADR-021). Kept so a group
    /// never saved yet follows it: whoever had alerts on keeps every group on.
    #[serde(default)]
    pub notify_issues: bool,
    /// Alert notifications by group; `None` (never saved) follows `notify_issues`. Loaded
    /// preferences always have them set (`settled`).
    #[serde(default)]
    pub notify_storage: Option<bool>,
    #[serde(default)]
    pub notify_performance: Option<bool>,
    #[serde(default)]
    pub notify_battery: Option<bool>,
    #[serde(default)]
    pub notify_login_items: Option<bool>,
    #[serde(default)]
    pub notify_reminders: Option<bool>,
    /// The first-launch setup (Full Disk Access, Open at login, menu bar) was seen.
    #[serde(default)]
    pub setup_done: bool,
    /// Which version of the "use at your own risk" notice (DISCLAIMER.md) was acknowledged; 0
    /// is none. Shown again when the notice's version goes up.
    #[serde(default)]
    pub disclaimer_seen: u32,
    /// Storage Watch: the startup disk needs attention below this many GB free.
    #[serde(default = "default_attention_gb")]
    pub storage_attention_gb: u32,
    /// Storage Watch: the startup disk is critical below this many GB free.
    #[serde(default = "default_critical_gb")]
    pub storage_critical_gb: u32,
    /// The popover's quick actions, in order: 1 to 6 distinct ids from `QUICK_ACTION_IDS`.
    #[serde(default = "default_quick_actions")]
    pub quick_actions: Vec<String>,
    /// The popover's cards, in display order: 1 to 4 distinct ids from `POPOVER_CARD_IDS`.
    #[serde(default = "default_popover_cards")]
    pub popover_cards: Vec<String>,
    /// How often the popover refreshes its readings while open.
    #[serde(default)]
    pub popover_refresh: PopoverRefresh,
    /// The popover uses tighter spacing.
    #[serde(default)]
    pub popover_compact: bool,
}

/// How often the open popover refreshes its readings.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum PopoverRefresh {
    #[default]
    Standard,
    Relaxed,
}

/// The ids a popover card can have.
pub const POPOVER_CARD_IDS: [&str; 4] = ["storage", "memory", "cpu", "battery"];

pub fn default_popover_cards() -> Vec<String> {
    POPOVER_CARD_IDS.map(str::to_owned).to_vec()
}

fn popover_cards_valid(cards: &[String]) -> bool {
    (1..=POPOVER_CARD_IDS.len()).contains(&cards.len())
        && cards.iter().enumerate().all(|(index, id)| {
            POPOVER_CARD_IDS.contains(&id.as_str()) && !cards[..index].contains(id)
        })
}

/// The ids a quick action can have; the popover knows what each one does.
pub const QUICK_ACTION_IDS: [&str; 8] = [
    "largeFiles",
    "developer",
    "quarantine",
    "keyboardLock",
    "quickScan",
    "cleanup",
    "storage",
    "dashboard",
];

const MAX_QUICK_ACTIONS: usize = 6;

pub fn default_quick_actions() -> Vec<String> {
    ["largeFiles", "developer", "quarantine", "keyboardLock"]
        .map(str::to_owned)
        .to_vec()
}

fn quick_actions_valid(actions: &[String]) -> bool {
    (1..=MAX_QUICK_ACTIONS).contains(&actions.len())
        && actions.iter().enumerate().all(|(index, id)| {
            QUICK_ACTION_IDS.contains(&id.as_str()) && !actions[..index].contains(id)
        })
}

const fn default_attention_gb() -> u32 {
    20
}

const fn default_critical_gb() -> u32 {
    10
}

const fn on() -> bool {
    true
}

/// This build is a beta (its version has a pre-release part, such as `0.1.0-beta.1`).
const INSTALLED_IS_BETA: bool = {
    let version = env!("CARGO_PKG_VERSION").as_bytes();
    let mut index = 0;
    let mut beta = false;
    while index < version.len() {
        if version[index] == b'-' {
            beta = true;
        }
        index += 1;
    }
    beta
};

#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum Frequency {
    #[default]
    Off,
    Daily,
    Weekly,
}

/// A read-only scan Kleari runs on its own while it is running, then notifies.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct ScanSchedule {
    pub frequency: Frequency,
    /// For a weekly scan: 0 is Monday, 6 is Sunday.
    pub weekday: u8,
    /// The local hour it runs at, 0–23.
    pub hour: u8,
    pub mode: ScanMode,
}

impl Default for ScanSchedule {
    fn default() -> Self {
        Self {
            frequency: Frequency::Off,
            weekday: 0,
            hour: 9,
            mode: ScanMode::Standard,
        }
    }
}

impl ScanSchedule {
    pub fn valid(&self) -> bool {
        self.weekday <= 6 && self.hour <= 23
    }
}

impl Default for Preferences {
    fn default() -> Self {
        Self {
            default_scan: ScanMode::Standard,
            scan_defaults: ScanOptions::default(),
            min_size_mb: 0,
            skip_recent_days: 0,
            quarantine_reminder_gb: 0,
            notify_scan: false,
            notify_quarantine: false,
            notify_sound: false,
            retention_days: 90,
            menu_bar: true,
            check_for_updates: true,
            beta_updates: None,
            scan_schedule: ScanSchedule::default(),
            notify_issues: false,
            notify_storage: Some(false),
            notify_performance: Some(false),
            notify_battery: Some(false),
            notify_login_items: Some(false),
            notify_reminders: Some(false),
            setup_done: false,
            disclaimer_seen: 0,
            storage_attention_gb: default_attention_gb(),
            storage_critical_gb: default_critical_gb(),
            quick_actions: default_quick_actions(),
            popover_cards: default_popover_cards(),
            popover_refresh: PopoverRefresh::default(),
            popover_compact: false,
        }
    }
}

/// The groups issue alerts are notified in, each with its own switch in Settings.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
pub enum AlertGroup {
    Storage,
    Performance,
    Battery,
    LoginItems,
    Reminders,
}

impl Preferences {
    /// Each alert group's switch set: one never saved follows the old single switch.
    #[must_use]
    pub fn settled(mut self) -> Self {
        let old = Some(self.notify_issues);
        for group in [
            &mut self.notify_storage,
            &mut self.notify_performance,
            &mut self.notify_battery,
            &mut self.notify_login_items,
            &mut self.notify_reminders,
        ] {
            *group = group.or(old);
        }
        self
    }

    /// Whether alerts in `group` are notified.
    pub fn notifies(&self, group: AlertGroup) -> bool {
        match group {
            AlertGroup::Storage => self.notify_storage,
            AlertGroup::Performance => self.notify_performance,
            AlertGroup::Battery => self.notify_battery,
            AlertGroup::LoginItems => self.notify_login_items,
            AlertGroup::Reminders => self.notify_reminders,
        }
        .unwrap_or(self.notify_issues)
    }

    /// Only the values the Settings page offers: sizes in steps of 10 MB up to 500, up to 90
    /// days, up to 100 GB, 1 to 6 distinct quick actions, 1 to 4 distinct popover cards, Storage Watch limits of 1 to 1000 GB (critical below attention), and activity kept for 30 to 360 days in steps of 30, or a year.
    pub fn valid(&self) -> bool {
        let retention = self.retention_days == 365
            || (30..=360).contains(&self.retention_days) && self.retention_days.is_multiple_of(30);
        self.scan_defaults.valid()
            && self.scan_schedule.valid()
            && self.min_size_mb <= 500
            && self.min_size_mb.is_multiple_of(10)
            && self.skip_recent_days <= 90
            && self.quarantine_reminder_gb <= 100
            && retention
            && self.storage_critical_gb >= 1
            && self.storage_critical_gb < self.storage_attention_gb
            && self.storage_attention_gb <= 1000
            && quick_actions_valid(&self.quick_actions)
            && popover_cards_valid(&self.popover_cards)
    }

    /// Whether update checks include betas: as chosen, or until then, whether this build is
    /// one.
    pub fn gets_betas(&self) -> bool {
        self.beta_updates.unwrap_or(INSTALLED_IS_BETA)
    }

    /// The oldest activity kept, given the time now.
    pub fn retention_start_ms(&self, now_ms: u64) -> u64 {
        now_ms.saturating_sub(u64::from(self.retention_days) * DAY_MS)
    }

    pub fn min_size_bytes(&self) -> u64 {
        u64::from(self.min_size_mb) * 1_000_000
    }

    pub fn reminder_bytes(&self) -> Option<u64> {
        (self.quarantine_reminder_gb > 0)
            .then(|| u64::from(self.quarantine_reminder_gb) * 1_000_000_000)
    }

    /// Large files changed at or after this time aren't suggested; `None` when off.
    pub fn recent_cutoff_ms(&self, now_ms: u64) -> Option<u64> {
        (self.skip_recent_days > 0)
            .then(|| now_ms.saturating_sub(u64::from(self.skip_recent_days) * DAY_MS))
    }
}

/// Whether `path` is inside a folder the user excluded, or contains one. Either way it is never
/// read or offered whole: measuring or moving it would reach into the excluded folder.
pub fn touches_excluded(path: &Path, excluded: &[PathBuf]) -> bool {
    excluded
        .iter()
        .any(|folder| path.starts_with(folder) || folder.starts_with(path))
}

/// Whether `path` is inside an excluded folder (it may still contain one: a fixed folder
/// that is listed, not measured whole).
pub fn inside_excluded(path: &Path, excluded: &[PathBuf]) -> bool {
    excluded.iter().any(|folder| path.starts_with(folder))
}

/// What was read: the preferences in effect, and whether the stored ones had to be replaced.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Loaded {
    pub preferences: Preferences,
    /// `saved`, `default` (nothing saved yet), `invalid` (saved but not usable, so the
    /// defaults apply) or `unavailable` (the history can't be read; defaults apply).
    pub source: &'static str,
}

/// The saved preferences, or the defaults with the reason.
pub fn load(db: &Database) -> Loaded {
    let stored = match db.settings() {
        Ok(rows) => rows
            .into_iter()
            .find(|(key, _)| key == KEY)
            .map(|(_, value)| value),
        Err(_) => {
            return Loaded {
                preferences: Preferences::default(),
                source: "unavailable",
            }
        }
    };
    let Some(text) = stored else {
        return Loaded {
            preferences: Preferences::default(),
            source: "default",
        };
    };
    match serde_json::from_str::<Preferences>(&text) {
        Ok(preferences) if preferences.valid() => Loaded {
            preferences: preferences.settled(),
            source: "saved",
        },
        _ => Loaded {
            preferences: Preferences::default(),
            source: "invalid",
        },
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum SaveError {
    Invalid,
    Unavailable(Unavailable),
}

/// Saves `preferences` if every value is one the page offers.
pub fn save(db: &Database, preferences: &Preferences) -> Result<(), SaveError> {
    if !preferences.valid() {
        return Err(SaveError::Invalid);
    }
    let text = serde_json::to_string(preferences).map_err(|_| SaveError::Invalid)?;
    db.set_setting(KEY, &text).map_err(SaveError::Unavailable)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn alert_groups_never_saved_follow_the_old_single_switch() {
        // Saved by an older Kleari, with issue alerts on and no groups.
        let mut stored = serde_json::to_value(Preferences::default()).expect("json");
        let fields = stored.as_object_mut().expect("object");
        for key in [
            "notifyStorage",
            "notifyPerformance",
            "notifyBattery",
            "notifyLoginItems",
            "notifyReminders",
        ] {
            fields.remove(key);
        }
        fields.insert("notifyIssues".to_owned(), serde_json::Value::Bool(true));
        let old: Preferences = serde_json::from_value(stored).expect("old shape still loads");
        let settled = old.settled();
        assert_eq!(settled.notify_battery, Some(true));
        assert!(settled.notifies(AlertGroup::LoginItems));
        // A group saved off stays off.
        let chosen = Preferences {
            notify_issues: true,
            notify_battery: Some(false),
            ..Preferences::default()
        }
        .settled();
        assert!(!chosen.notifies(AlertGroup::Battery));
        assert!(!Preferences::default().notifies(AlertGroup::Storage));
    }

    #[test]
    fn storage_watch_limits_default_and_are_checked() {
        let defaults = Preferences::default();
        assert_eq!(
            (defaults.storage_attention_gb, defaults.storage_critical_gb),
            (20, 10)
        );
        // Saved by an older Kleari, without the limits.
        let mut stored = serde_json::to_value(&defaults).expect("json");
        let fields = stored.as_object_mut().expect("object");
        fields.remove("storageAttentionGb");
        fields.remove("storageCriticalGb");
        let old: Preferences = serde_json::from_value(stored).expect("old shape still loads");
        assert_eq!(old, defaults);
        let json = serde_json::to_value(&defaults).expect("json");
        assert_eq!(json["storageAttentionGb"], 20);
        assert_eq!(json["storageCriticalGb"], 10);
        let with = |attention, critical| Preferences {
            storage_attention_gb: attention,
            storage_critical_gb: critical,
            ..defaults.clone()
        };
        assert!(with(1000, 999).valid());
        assert!(with(2, 1).valid());
        assert!(!with(10, 10).valid());
        assert!(!with(10, 20).valid());
        assert!(!with(20, 0).valid());
        assert!(!with(1001, 10).valid());
    }

    #[test]
    fn quick_actions_default_and_old_saved_preferences() {
        let defaults = Preferences::default();
        assert_eq!(
            defaults.quick_actions,
            ["largeFiles", "developer", "quarantine", "keyboardLock"]
        );
        assert!(defaults.valid());
        assert_eq!(
            serde_json::to_value(&defaults).expect("json")["quickActions"][3],
            "keyboardLock"
        );
        let mut stored = serde_json::to_value(&defaults).expect("json");
        stored
            .as_object_mut()
            .expect("object")
            .remove("quickActions");
        let old: Preferences = serde_json::from_value(stored).expect("old shape still loads");
        assert_eq!(old, defaults);
    }

    #[test]
    fn quick_actions_are_checked() {
        let with = |ids: &[&str]| Preferences {
            quick_actions: ids.iter().map(|id| (*id).to_owned()).collect(),
            ..Preferences::default()
        };
        assert!(with(&["dashboard"]).valid());
        let reordered = with(&["storage", "cleanup", "quickScan"]);
        assert!(reordered.valid());
        assert_eq!(reordered.quick_actions[0], "storage");
        assert!(with(&[
            "largeFiles",
            "developer",
            "quarantine",
            "keyboardLock",
            "quickScan",
            "cleanup"
        ])
        .valid());
        assert!(!with(&["storage", "storage"]).valid());
        assert!(!with(&["storage", "nope"]).valid());
        assert!(!with(&["Storage"]).valid());
        assert!(!with(&[]).valid());
        assert!(!with(&[
            "largeFiles",
            "developer",
            "quarantine",
            "keyboardLock",
            "quickScan",
            "cleanup",
            "storage"
        ])
        .valid());
    }

    #[test]
    fn popover_options_default_and_old_saved_preferences() {
        let defaults = Preferences::default();
        assert_eq!(
            defaults.popover_cards,
            ["storage", "memory", "cpu", "battery"]
        );
        assert_eq!(defaults.popover_refresh, PopoverRefresh::Standard);
        assert!(!defaults.popover_compact);
        assert!(defaults.valid());
        let mut stored = serde_json::to_value(&defaults).expect("json");
        assert_eq!(stored["popoverRefresh"], "standard");
        assert_eq!(stored["popoverCompact"], false);
        let object = stored.as_object_mut().expect("object");
        for key in ["popoverCards", "popoverRefresh", "popoverCompact"] {
            object.remove(key);
        }
        let old: Preferences = serde_json::from_value(stored).expect("old shape still loads");
        assert_eq!(old, defaults);
        let relaxed: PopoverRefresh = serde_json::from_str("\"relaxed\"").expect("relaxed");
        assert_eq!(relaxed, PopoverRefresh::Relaxed);
        assert!(serde_json::from_str::<PopoverRefresh>("\"Relaxed\"").is_err());
    }

    #[test]
    fn popover_cards_are_checked() {
        let with = |ids: &[&str]| Preferences {
            popover_cards: ids.iter().map(|id| (*id).to_owned()).collect(),
            ..Preferences::default()
        };
        assert!(with(&["cpu"]).valid());
        let reordered = with(&["battery", "cpu", "memory", "storage"]);
        assert!(reordered.valid());
        assert_eq!(reordered.popover_cards[0], "battery");
        assert!(!with(&[]).valid());
        assert!(!with(&["cpu", "cpu"]).valid());
        assert!(!with(&["cpu", "disk"]).valid());
        assert!(!with(&["CPU"]).valid());
        assert!(!with(&["storage", "memory", "cpu", "battery", "storage"]).valid());
    }
}
