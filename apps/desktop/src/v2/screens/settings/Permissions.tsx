import { useCallback, useRef, useState } from "react";
import type { SettingsState } from "../../../contracts/settings";
// With its extension: without it, a case-insensitive disk resolves this to permissionRows.ts.
import { PermissionRows } from "../../../features/setup/PermissionRows.tsx";
import { usePermissionReads } from "../../../features/setup/usePermissionReads";
import { getSettings } from "../../../lib/settingsIpc";

const READ_FAILED = "Couldn’t read the permissions again. What was read before is shown.";

/**
 * The first-launch guide's permission rows, inside Settings. Mounted only while its section is
 * shown, so the states are read when it opens and when the window regains focus.
 */
export function Permissions({ state, onOpenAtLogin }: { state: SettingsState; onOpenAtLogin: (enabled: boolean) => Promise<string | null> }) {
  // This section's own latest read; until it arrives, what Settings already holds.
  const [read, setRead] = useState<SettingsState | null>(null);
  const [readFailed, setReadFailed] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  // Only the latest read is shown, so a slow earlier one never overwrites it.
  const ticket = useRef(0);

  const refresh = useCallback(() => {
    const mine = ++ticket.current;
    getSettings().then(
      (next) => {
        if (mine === ticket.current) {
          setRead(next);
          setReadFailed(false);
        }
      },
      () => {
        if (mine === ticket.current) {
          setReadFailed(true);
        }
      },
    );
  }, []);

  const accessibility = usePermissionReads(true, refresh);
  const shown = read ?? state;

  const openAtLogin = async (enabled: boolean) => {
    const outcome = await onOpenAtLogin(enabled);
    refresh();
    return outcome;
  };

  return (
    <>
      <PermissionRows
        states={{ fullDiskAccess: shown.fullDiskAccess, accessibility, notifications: shown.notifications, loginItem: shown.loginItem }}
        onRequested={refresh}
        onOpenAtLogin={openAtLogin}
        onNote={setNote}
      />
      {readFailed && <div role="status" className="set-note set-error">{READ_FAILED}</div>}
      {note && <div role="status" className="set-note set-error">{note}</div>}
    </>
  );
}
