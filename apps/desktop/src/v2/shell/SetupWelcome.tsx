import { useEffect, useState } from "react";
import type { Settings } from "../../features/settings/useSettings";
// With its extension: without it, a case-insensitive disk resolves this to permissionRows.ts.
import { PermissionRows } from "../../features/setup/PermissionRows.tsx";
import { usePermissionReads } from "../../features/setup/usePermissionReads";
import { Button, IconTile, Modal, Switch } from "../ui/components";
import { KMark } from "./brand";
import { DISCLAIMER_VERSION } from "../../features/legal/legal";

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
  const { refresh } = settings;

  useEffect(() => {
    // After the "use at your own risk" notice, never on top of it.
    if (preferences && !preferences.setupDone && preferences.disclaimerSeen >= DISCLAIMER_VERSION) {
      setOpen(true);
    }
  }, [preferences]);

  // While the guide is open, and back from System Settings: read every state again.
  const accessibility = usePermissionReads(open, refresh);

  if (!state || !preferences) {
    return null;
  }

  const finish = () => {
    setOpen(false);
    void settings.save({ ...preferences, setupDone: true });
  };

  return (
    <Modal open={open} onClose={finish} labelledBy="setup-title">
      <div className="v2-dialog-body setup-body">
        <div className="v2-dialog-head">
          <KMark size={44} />
          <div className="v2-row-text">
            <h2 id="setup-title" className="v2-dialog-title" tabIndex={-1} data-autofocus>Welcome to Kleari</h2>
            <span className="v2-card-note">Here is what Kleari can use and what each is for. Everything is optional: nothing is requested unless you press its button, and you can skip all of it. You can change any of this later in Settings.</span>
          </div>
        </div>

        <PermissionRows
          states={{ fullDiskAccess: state.fullDiskAccess, accessibility, notifications: state.notifications, loginItem: state.loginItem }}
          onRequested={refresh}
          onOpenAtLogin={settings.openAtLogin}
          onNote={setNote}
        />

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
