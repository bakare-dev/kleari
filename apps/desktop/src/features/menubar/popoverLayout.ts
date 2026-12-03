// The popover's layout: which cards show and in what order, how often it refreshes, and
// whether it is compact (`get_popover_layout`). Pure and dependency-light so Node can test
// it: scripts/popover-layout.test.mjs.

import { ContractError } from "../../contracts/systemMetrics.ts";
import { DEFAULT_QUICK_ACTIONS, parseQuickActions } from "./quickActions.ts";

export const cardIds = ["storage", "memory", "cpu", "battery"] as const;
export type CardId = (typeof cardIds)[number];
export type RefreshMode = "standard" | "relaxed";

export interface PopoverLayout {
  quickActions: string[];
  cards: CardId[];
  refresh: RefreshMode;
  compact: boolean;
}

/** What shows until the layout is read, or when it can't be. */
export const DEFAULT_LAYOUT: PopoverLayout = {
  quickActions: [...DEFAULT_QUICK_ACTIONS],
  cards: [...cardIds],
  refresh: "standard",
  compact: false,
};

const isCardId = (value: unknown): value is CardId => typeof value === "string" && (cardIds as readonly string[]).includes(value);

/** Validates the `get_popover_layout` response: one to four distinct known cards, a known refresh mode. */
export function parsePopoverLayout(payload: unknown): PopoverLayout {
  if (typeof payload !== "object" || payload === null) {
    throw new ContractError("$");
  }
  const record = payload as Record<string, unknown>;
  const cards = record.cards;
  if (!Array.isArray(cards) || cards.length < 1 || cards.length > cardIds.length || new Set(cards).size !== cards.length || !cards.every(isCardId)) {
    throw new ContractError("cards");
  }
  if (record.refresh !== "standard" && record.refresh !== "relaxed") {
    throw new ContractError("refresh");
  }
  if (typeof record.compact !== "boolean") {
    throw new ContractError("compact");
  }
  return { quickActions: parseQuickActions(record.quickActions), cards: [...cards], refresh: record.refresh, compact: record.compact };
}

/** How often each reading is sampled while the popover is open. */
export function refreshIntervals(refresh: RefreshMode): { activityMs: number; metricsMs: number } {
  return refresh === "relaxed" ? { activityMs: 5_000, metricsMs: 10_000 } : { activityMs: 2_000, metricsMs: 4_000 };
}

/**
 * Picks the chosen cards, in the chosen order, from the built cards (given in `cardIds`
 * order). Each comes with `span` set when it is the odd last card, which fills both columns.
 */
export function arrangeCards<T>(built: readonly T[], cards: readonly CardId[]): { card: T; span: boolean }[] {
  const chosen = cards.flatMap((id) => {
    const card = built[cardIds.indexOf(id)];
    return card === undefined ? [] : [card];
  });
  return chosen.map((card, index) => ({ card, span: chosen.length % 2 === 1 && index === chosen.length - 1 }));
}
