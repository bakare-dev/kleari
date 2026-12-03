import { useCallback, useEffect, useState } from "react";
import type { Settings } from "../../features/settings/useSettings";
import type { MouseAccess } from "../../contracts/mouse";
import { getMouse } from "../../lib/mouseIpc";
import { requestNotifications } from "../../lib/settingsIpc";
import { openSystemSettings } from "../../lib/systemPageIpc";
import { OPEN_SETTINGS_FAILED, permissionRows, type PermissionId, type PermissionRow, type PermissionState } from "../../features/setup/permissionRows";
import { AccessSteps } from "../ui/AccessSteps";
import { Button, IconTile, Modal, Pill, Switch, type Tone } from "../ui/components";
import { KMark } from "./brand";
import { DISCLAIMER_VERSION } from "../../features/legal/legal";

const tiles: Record<PermissionId, { tone: Tone; icon: "lock" | "power" | "dashboard" }> = {
  fullDiskAccess: { tone: "blue", icon: "lock" },
  accessibility: { tone: "orange", icon: "lock" },
  notifications: { tone: "violet", icon: "dashboard" },
  loginItems: { tone: "green", icon: "power" },
};

const stateLabel: Record<PermissionState, { text: string; status: "ok" | "muted" | "warn" }> = {
  granted: { text: "Granted", status: "ok" },
  notGranted: { text: "Not granted", status: "warn" },
  notAsked: { text: "Not asked", status: "muted" },
  unavailable: { text: "Unavailable", status: "muted" },
};

/**
 * The first-launch guide: what each macOS permission is for, which Kleari features need it, its
 * state read now (and again when the window regains focus), and a button to the right pane of
 * System Settings. Everything is optional, nothing is requested until you press its button, and
 * every choice can be changed later in Settings.
 */
export function SetupWelcome({ settings }: { settings: Settings }) {
  const { state } = settings;
  const preferences = state?.preferences.preferences ?? null;
  const [open, setOpen] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const [failed, setFailed] = useState<PermissionId | null>(null);
  const [guide, setGuide] = useState<PermissionId | null>(null);
  const [accessibility, setAccessibility] = useState<MouseAccess | null>(null);
  const { refresh } = settings;

  useEffect(() => {
    // After the "use at your own risk" notice, never on top of it.
    if (preferences && !preferences.setupDone && preferences.disclaimerSeen >= DISCLAIMER_VERSION) {
      setOpen(true);
    }
  }, [preferences]);

  const readAccessibility = useCallback(() => {
    getMouse().then(
      (status) => setAccessibility(status.access),
      // Left unread: the row then says "Unavailable" instead of guessing.
      () => setAccessibility(null),
    );
  }, []);

  // While the guide is open, and back from System Settings: read every state again.
  useEffect(() => {
    if (!open) {
      return;
    }
    const reread = () => {
      refresh();
      readAccessibility();
    };
    reread();
    window.addEventListener("focus", reread);
    return () => window.removeEventListener("focus", reread);
  }, [open, refresh, readAccessibility]);

  if (!state || !preferences) {
    return null;
  }

  const finish = () => {
    setOpen(false);
    void settings.save({ ...preferences, setupDone: true });
  };

  const rows = permissionRows({
    fullDiskAccess: state.fullDiskAccess,
    accessibility,
    notifications: state.notifications,
    loginItem: state.loginItem,
  });

  const act = (row: PermissionRow) => {
    const action = row.action;
    if (!action) {
      return;
    }
    setFailed(null);
    if (action.kind === "openPane") {
      void openSystemSettings(action.pane).then((opened) => setFailed(opened ? null : row.id));
      return;
    }
    // Only on this button press: macOS shows its own prompt, then the state is read again.
    requestNotifications().then(
      () => refresh(),
      () => setNote("Couldn’t ask macOS for notifications. You can allow them in System Settings › Notifications."),
    );
  };

  return (
    <Modal open={open} onClose={finish} labelledBy="setup-title">
      <div className="v2-dialog-body setup-body">
        <div className="v2-dialog-head">
          <KMark size={44} />
          <div className="v2-row-text">
            <h2 id="setup-title" className="v2-dialog-title">Welcome to Kleari</h2>
            <span className="v2-card-note">Here is what Kleari can use and what each is for. Everything is optional: nothing is requested unless you press its button, and you can skip all of it. You can change any of this later in Settings.</span>
          </div>
        </div>

        {rows.map((row) => (
          <section key={row.id} className="setup-step" aria-label={row.title}>
            <IconTile tone={tiles[row.id].tone} icon={tiles[row.id].icon} size={34} />
            <div className="v2-row-text">
              <strong className="v2-row-title">{row.title}</strong>
              <span className="v2-card-note">{row.why}</span>
              <span className="v2-card-note">Needed for: {row.features}.</span>
              {row.action && (
                <div className="setup-actions">
                  <Button variant="soft" size="sm" onClick={() => act(row)}>
                    {row.action.kind === "request" ? "Ask macOS" : "Open System Settings"}
                  </Button>
                  {row.action.kind === "openPane" && (row.id === "fullDiskAccess" || row.id === "accessibility") && (
                    <Button variant="plain" size="sm" onClick={() => setGuide(guide === row.id ? null : row.id)}>
                      {guide === row.id ? "Hide steps" : "Show me how"}
                    </Button>
                  )}
                </div>
              )}
              {failed === row.id && <span role="status" className="v2-card-note">{OPEN_SETTINGS_FAILED}</span>}
              {guide === row.id && row.action?.kind === "openPane" && (row.id === "fullDiskAccess" || row.id === "accessibility") && (
                <AccessSteps kind={row.id} compact />
              )}
            </div>
            {row.id === "loginItems" ? (
              <div className="setup-state">
                <Pill status={stateLabel[row.state].status}>{stateLabel[row.state].text}</Pill>
                <Switch
                  label="Open at login"
                  checked={state.loginItem === "enabled" || state.loginItem === "requiresApproval"}
                  disabled={state.loginItem === "unavailable" || state.loginItem === "unsupported"}
                  onChange={(on) => {
                    void settings.openAtLogin(on).then(setNote);
                  }}
                />
              </div>
            ) : (
              <Pill status={stateLabel[row.state].status}>{stateLabel[row.state].text}</Pill>
            )}
          </section>
        ))}

        <section className="setup-step" aria-label="Show in the menu bar">
          <IconTile tone="teal" icon="dashboard" size={34} />
          <div className="v2-row-text">
            <strong className="v2-row-title">Show in the menu bar</strong>
            <span className="v2-card-note">Live readings and quick actions from the menu bar, and Kleari keeps running when its window is closed. Not a macOS permission.</span>
          </div>
          <Switch
            label="Show in the menu bar"
            checked={preferences.menuBar}
            onChange={(on) => {
              void settings.save({ ...preferences, menuBar: on }).then(setNote);
            }}
          />
        </section>

        {note && <span role="status" className="v2-card-note">{note}</span>}
        <div className="v2-dialog-actions">
          <Button variant="primary" onClick={finish}>Done</Button>
        </div>
      </div>
    </Modal>
  );
}
