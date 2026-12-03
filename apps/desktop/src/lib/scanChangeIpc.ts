import { scanModes } from "../contracts/cleanup";
import { ContractError, nonNegativeInteger, nullable, oneOf, record } from "../contracts/systemMetrics";
import type { ScanChange, ScanSnapshot } from "../features/cleanup/scanChange";
import { call } from "./storageIpc";

function snapshot(value: unknown, field: string): ScanSnapshot {
  const fields = record(value, field);
  return {
    atMs: nonNegativeInteger(fields.atMs, `${field}.atMs`),
    items: nonNegativeInteger(fields.items, `${field}.items`),
    bytes: nonNegativeInteger(fields.bytes, `${field}.bytes`),
  };
}

/** Strict parse of `get_scan_change`; anything off the contract throws a ContractError. */
export function parseScanChange(payload: unknown): ScanChange {
  const fields = record(payload, "scanChange");
  const change: ScanChange = {
    mode: nullable(fields.mode, (mode) => oneOf(scanModes, mode, "scanChange.mode")),
    current: nullable(fields.current, (value) => snapshot(value, "scanChange.current")),
    previous: nullable(fields.previous, (value) => snapshot(value, "scanChange.previous")),
  };
  if (change.current === null && change.previous !== null) {
    throw new ContractError("scanChange.previous");
  }
  if (change.current !== null && change.mode === null) {
    throw new ContractError("scanChange.mode");
  }
  return change;
}

/** The latest finished scan against the one before it of the same kind. */
export function fetchScanChange(): Promise<ScanChange> {
  return call("get_scan_change", {}, parseScanChange);
}
