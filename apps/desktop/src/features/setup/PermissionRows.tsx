import { useState } from "react";
import { requestNotifications } from "../../lib/settingsIpc";
import { openSystemSettings } from "../../lib/systemPageIpc";
import { AccessSteps } from "../../v2/ui/AccessSteps";
import { Button, IconTile, Pill, Switch, type Tone } from "../../v2/ui/components";
import { OPEN_SETTINGS_FAILED, permissionRows, type PermissionId, type PermissionRow, type PermissionState, type PermissionStates } from "./permissionRows.ts";

const tiles: Record<PermissionId, { tone: Tone; icon: "lock" | "power" | "dashboard" }> = {
  fullDiskAccess: { tone: "blue", icon: "lock" },
  accessibility: { tone: "orange", icon: "lock" },
  notifications: { tone: "violet", icon: "dashboard" },
  loginItems: { tone: "green", icon: "power" },
};

const stateLabel: Record<PermissionState, { text: string; status: "ok" | "muted" | "warn" }> = {
  granted: { text: "Granted", status: "ok" },
  notGranted: { text: "Not granted", status: "warn" },
  needsApproval: { text: "Needs approval", status: "warn" },
  notAsked: { text: "Not asked", status: "muted" },
  unavailable: { text: "Unavailable", status: "muted" },
};

interface PermissionRowsProps {
  states: PermissionStates;
  /** macOS answered the notification request: read the states again. */
  onRequested: () => void;
  /** Resolves to what to tell the user, or `null` when the change took effect. */
  onOpenAtLogin: (enabled: boolean) => Promise<string | null>;
  onNote: (note: string | null) => void;
}

/**
 * One row per macOS permission: what it is for, which features need it, its state and the way
 * to change it. Nothing is requested until a button is pressed. Shared by the first-launch
 * guide and Settings › Permissions.
 */
export function PermissionRows({ states, onRequested, onOpenAtLogin, onNote }: PermissionRowsProps) {
  const [failed, setFailed] = useState<PermissionId | null>(null);
  const [guide, setGuide] = useState<PermissionId | null>(null);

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
      () => onRequested(),
      () => onNote("Couldn’t ask macOS for notifications. You can allow them in System Settings › Notifications."),
    );
  };

  return permissionRows(states).map((row) => (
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
            checked={states.loginItem === "enabled" || states.loginItem === "requiresApproval"}
            disabled={states.loginItem === "unavailable" || states.loginItem === "unsupported"}
            onChange={(on) => {
              void onOpenAtLogin(on).then(onNote);
            }}
          />
        </div>
      ) : (
        <Pill status={stateLabel[row.state].status}>{stateLabel[row.state].text}</Pill>
      )}
    </section>
  ));
}
