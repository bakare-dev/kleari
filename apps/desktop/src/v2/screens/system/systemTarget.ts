/** The System page sections a hash detail can name (`#system/battery`, `#system/network`). */
export type SystemTarget = "battery" | "network";

export function systemTargetFromDetail(detail: string | null): SystemTarget | null {
  return detail === "battery" || detail === "network" ? detail : null;
}
