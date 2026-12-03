import { moveItem } from "./reorder.ts";

/** Menu bar cards, as Rust validates them: ids from a fixed set, 1 to 4 entries, no
 * duplicates, order is the display order. */
export const POPOVER_CARD_IDS = ["storage", "memory", "cpu", "battery"] as const;
export type PopoverCardId = (typeof POPOVER_CARD_IDS)[number];

export const POPOVER_CARDS_MIN = 1;
export const POPOVER_CARDS_MAX = POPOVER_CARD_IDS.length;
export const POPOVER_CARDS_DEFAULT: readonly PopoverCardId[] = POPOVER_CARD_IDS;

export const POPOVER_REFRESH_MODES = ["standard", "relaxed"] as const;
export type PopoverRefresh = (typeof POPOVER_REFRESH_MODES)[number];
export const POPOVER_REFRESH_DEFAULT: PopoverRefresh = "standard";

export function isPopoverCardId(value: unknown): value is PopoverCardId {
  return POPOVER_CARD_IDS.some((id) => id === value);
}

export function popoverCardsValid(value: readonly unknown[]): value is PopoverCardId[] {
  return (
    value.length >= POPOVER_CARDS_MIN &&
    value.length <= POPOVER_CARDS_MAX &&
    value.every(isPopoverCardId) &&
    new Set(value).size === value.length
  );
}

/** The list as a copy when it is a valid saved list; `null` otherwise. */
export function readPopoverCards(value: unknown): PopoverCardId[] | null {
  return Array.isArray(value) && popoverCardsValid(value) ? [...value] : null;
}

export function readPopoverRefresh(value: unknown): PopoverRefresh | null {
  return POPOVER_REFRESH_MODES.find((mode) => mode === value) ?? null;
}

export interface CardToggle {
  /** The list to save; the same list when the change isn't allowed. */
  cards: readonly PopoverCardId[];
  /** What to tell the user when the change isn't allowed; `null` when it was. */
  hint: string | null;
}

/** Checking adds to the end; unchecking removes. The last one stays. */
export function toggleCard(current: readonly PopoverCardId[], id: PopoverCardId): CardToggle {
  if (current.includes(id)) {
    if (current.length <= POPOVER_CARDS_MIN) {
      return { cards: current, hint: "Keep at least one" };
    }
    return { cards: current.filter((entry) => entry !== id), hint: null };
  }
  if (current.length >= POPOVER_CARDS_MAX) {
    return { cards: current, hint: `Up to ${POPOVER_CARDS_MAX}` };
  }
  return { cards: [...current, id], hint: null };
}

export function moveCard(current: readonly PopoverCardId[], id: PopoverCardId, by: -1 | 1): PopoverCardId[] {
  return moveItem(current, id, by);
}
