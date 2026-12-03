// What macOS's memory pressure and thermal state mean, and what a person can do. Pure, with
// type-only imports so Node can run its tests directly.
import type { MemoryPressure, ThermalState } from "../../contracts/systemPage.ts";

const memoryPressure: Record<MemoryPressure, string> = {
  normal: "Normal: macOS has the memory it needs for what’s open. Nothing to do.",
  warning: "Warning (pressure high): macOS is working harder to fit what’s open into memory. Closing apps or browser tabs you aren’t using helps.",
  critical: "Critical: memory is very short, so apps may slow down or stop responding. Save your work, then quit apps you don’t need; Processes shows which use the most.",
};

const thermalState: Record<ThermalState, string> = {
  nominal: "Nominal: macOS reports normal thermal conditions. Nothing to do.",
  fair: "Fair: slightly warmer than usual. Nothing you need to do.",
  serious: "Serious: running hot, and macOS may slow things down to cool. Pause heavy work and keep the vents clear, on a hard surface.",
  critical: "Critical: very hot, and the Mac needs to cool down. Stop heavy work, move it somewhere cooler and let it rest.",
};

/** `undefined` without a reading: nothing is explained that wasn't measured. */
export function memoryPressureExplanation(pressure: MemoryPressure | null | undefined): string | undefined {
  return pressure ? memoryPressure[pressure] : undefined;
}

/** Named as macOS's thermal state, since it can sit beside a sensor's temperature. */
export function thermalStateExplanation(state: ThermalState | null | undefined): string | undefined {
  return state ? `macOS thermal state. ${thermalState[state]}` : undefined;
}
