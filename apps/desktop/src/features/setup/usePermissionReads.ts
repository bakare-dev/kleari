import { useCallback, useEffect, useState } from "react";
import type { MouseAccess } from "../../contracts/mouse";
import { getMouse } from "../../lib/mouseIpc";

/**
 * While `active`, and each time the window regains focus (back from System Settings), runs
 * `refresh` and reads Accessibility again. Only reads: nothing is requested from macOS.
 * Returns the Accessibility state, `null` while unread.
 */
export function usePermissionReads(active: boolean, refresh: () => void): MouseAccess | null {
  const [accessibility, setAccessibility] = useState<MouseAccess | null>(null);

  const readAccessibility = useCallback(() => {
    getMouse().then(
      (status) => setAccessibility(status.access),
      // Left unread: the row then says "Unavailable" instead of guessing.
      () => setAccessibility(null),
    );
  }, []);

  useEffect(() => {
    if (!active) {
      return;
    }
    const reread = () => {
      refresh();
      readAccessibility();
    };
    reread();
    window.addEventListener("focus", reread);
    return () => window.removeEventListener("focus", reread);
  }, [active, refresh, readAccessibility]);

  return accessibility;
}
