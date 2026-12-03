import { useMemo } from "react";
import { layoutTreemap, type TreemapRect } from "../../../features/storage/treemap";
import { formatGb } from "../../ui/format";
import type { FolderNode } from "./types";

/** The box the layout is worked out in; drawn at any width with this shape. */
const BOX_WIDTH = 100;
const BOX_HEIGHT = 60;
/** A rectangle shows its name and size when it is at least this big (in box units). */
const LABEL_MIN_WIDTH = 14;
const LABEL_MIN_HEIGHT = 11;

const percent = (value: number, of: number) => `${((value / of) * 100).toFixed(3)}%`;

interface FolderTreemapProps {
  /** The folder being looked at; its children are drawn, each sized by bytes. */
  current: FolderNode;
  /** Opens the child at this index of `current.children`, as a list row does. */
  onOpen: (index: number) => void;
}

function sizeText(gb: number, lowerBound: boolean | undefined): string {
  return lowerBound ? `at least ${formatGb(gb)}` : formatGb(gb);
}

/** A navigable picture of one folder level: plain buttons placed and sized by the layout. */
export function FolderTreemap({ current, onOpen }: FolderTreemapProps) {
  const children = current.children ?? [];
  const rects = useMemo(() => layoutTreemap(children.map((child, id) => ({ id, bytes: child.gb })), BOX_WIDTH, BOX_HEIGHT), [children]);
  if (rects.length === 0) {
    return <span className="v2-card-note st-files-note">Nothing in this folder is large enough to show.</span>;
  }
  return (
    <ul aria-label={`Treemap of ${current.name}`} className="st-treemap">
      {rects.map((rect) => (
        <TreemapCell key={rect.id ?? "rest"} rect={rect} nodes={children} onOpen={onOpen} />
      ))}
    </ul>
  );
}

function TreemapCell({ rect, nodes, onOpen }: { rect: TreemapRect; nodes: readonly FolderNode[]; onOpen: (index: number) => void }) {
  const child = rect.id === null ? undefined : nodes[rect.id];
  const members = rect.members.map((index) => nodes[index]);
  const gb = members.reduce((total, member) => total + member.gb, 0);
  const lowerBound = members.some((member) => member.lowerBound);
  const name = child ? child.name : `${members.length} smaller items`;
  const size = sizeText(gb, lowerBound);
  const canOpen = child !== undefined && child.children !== undefined && !child.others;
  const tone = child && !child.others ? child.tone : "gray";
  const labelled = rect.width >= LABEL_MIN_WIDTH && rect.height >= LABEL_MIN_HEIGHT;
  const hint = canOpen ? "Open this folder" : child?.others ? "Smaller items kept together" : child ? "Can’t be opened" : "Too small to show one by one";
  return (
    <li
      style={{
        left: percent(rect.x, BOX_WIDTH),
        top: percent(rect.y, BOX_HEIGHT),
        width: percent(rect.width, BOX_WIDTH),
        height: percent(rect.height, BOX_HEIGHT),
      }}
    >
      <button
        type="button"
        className={`st-tile tone-${tone}`}
        aria-disabled={!canOpen}
        title={`${name}, ${size}. ${hint}.`}
        aria-label={canOpen ? `Open ${name}, ${size}` : `${name}, ${size}`}
        onClick={() => {
          if (canOpen && rect.id !== null) {
            onOpen(rect.id);
          }
        }}
      >
        {labelled && (
          <>
            <span className="st-tile-name">{name}</span>
            <span className="st-tile-size v2-num">{size}</span>
          </>
        )}
      </button>
    </li>
  );
}
