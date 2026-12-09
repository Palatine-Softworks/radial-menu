/*
 * Radial menu state: a pure reducer plus the gesture rules (tap, dwell, release, cancel).
 * No DOM, no timers, no React: the component feeds it events and the current time.
 */

export interface RadialNode {
  readonly id: string;
  readonly children?: readonly RadialNode[];
}

export interface RadialState {
  readonly open: boolean;
  /** Ids of the parents opened so far, outermost first. Empty = the first ring. */
  readonly path: readonly string[];
  /** The entry under the finger during a press-and-slide, or null. */
  readonly hover: string | null;
  /** When `hover` last changed (ms, any monotonic clock). */
  readonly hoverSince: number | null;
}

export const CLOSED: RadialState = { open: false, path: [], hover: null, hoverSince: null };

export type RadialAction =
  /** Open the first ring (tap on the dial, or the start of a press). */
  | { readonly type: "open" }
  | { readonly type: "close" }
  /** Show `id`'s children around it (tap on a parent, a dwell, or a release on a parent). */
  | { readonly type: "enter"; readonly id: string }
  /** One level up (tap on the hub). */
  | { readonly type: "back" }
  /** Straight back to the first ring (the finger returned to the dial). */
  | { readonly type: "root" }
  | { readonly type: "hover"; readonly id: string | null; readonly now: number };

/** The entries of the ring `path` points at (the first ring for an empty path). */
export function levelItems<T extends RadialNode>(items: readonly T[], path: readonly string[]): readonly T[] {
  let level: readonly T[] = items;
  for (const id of path) {
    const parent = level.find((item) => item.id === id);
    if (!parent?.children?.length) return level;
    level = parent.children as readonly T[];
  }
  return level;
}

/** The parent entries along `path`, outermost first (stops at the first id that is not a parent). */
export function pathNodes<T extends RadialNode>(items: readonly T[], path: readonly string[]): T[] {
  const nodes: T[] = [];
  let level: readonly T[] = items;
  for (const id of path) {
    const parent = level.find((item) => item.id === id);
    if (!parent?.children?.length) break;
    nodes.push(parent);
    level = parent.children as readonly T[];
  }
  return nodes;
}

export const hasChildren = (node: RadialNode | undefined): boolean =>
  Boolean(node?.children && node.children.length > 0);

export function radialReducer(
  state: RadialState,
  action: RadialAction,
  items: readonly RadialNode[],
): RadialState {
  switch (action.type) {
    case "open":
      return { open: true, path: [], hover: null, hoverSince: null };
    case "close":
      return CLOSED;
    case "enter": {
      if (!state.open) return state;
      const node = levelItems(items, state.path).find((item) => item.id === action.id);
      if (!hasChildren(node)) return state;
      return { open: true, path: [...state.path, action.id], hover: null, hoverSince: null };
    }
    case "back":
      if (!state.open || state.path.length === 0) return state;
      return { ...state, path: state.path.slice(0, -1), hover: null, hoverSince: null };
    case "root":
      if (!state.open || state.path.length === 0) return state;
      return { ...state, path: [], hover: null, hoverSince: null };
    case "hover":
      if (!state.open || state.hover === action.id) return state;
      return { ...state, hover: action.id, hoverSince: action.id === null ? null : action.now };
  }
}

/** True once the finger has rested on the same entry for `dwellMs`. */
export function dwellElapsed(hoverSince: number | null, now: number, dwellMs: number): boolean {
  return hoverSince !== null && now - hoverSince >= dwellMs;
}

/**
 * The id whose sub-ring should open now because the finger has dwelt on it, or null: the hovered
 * entry must be a parent in the current ring and must have been hovered for `dwellMs`.
 */
export function dwellTarget(
  state: RadialState,
  items: readonly RadialNode[],
  now: number,
  dwellMs: number,
): string | null {
  if (!state.open || state.hover === null) return null;
  if (!dwellElapsed(state.hoverSince, now, dwellMs)) return null;
  const node = levelItems(items, state.path).find((item) => item.id === state.hover);
  return hasChildren(node) ? state.hover : null;
}

/** A press on the dial turns into a slide once the finger leaves the dial's dead zone. */
export function isSlide(distanceFromDial: number, deadZone: number): boolean {
  return distanceFromDial > deadZone;
}

export type ReleaseOutcome =
  /** Navigate to this leaf and close. */
  | { readonly kind: "select"; readonly id: string }
  /** Open this parent's sub-ring and stay open (waiting for a tap). */
  | { readonly kind: "enter"; readonly id: string }
  /** Leave the menu open as it is (the press was a tap on the dial). */
  | { readonly kind: "stay" }
  /** Close without navigating (cancel). */
  | { readonly kind: "close" };

/**
 * What lifting the finger after a press on the dial means.
 * - The finger never left the dial: a tap. It opens the menu, or closes it if it was open before.
 * - It slid and was released on a leaf: select it.
 * - It slid and was released on a parent before the dwell opened it: open that sub-ring.
 * - It slid and was released anywhere else (outside every entry, or back on the dial): cancel.
 */
export function releaseOutcome(input: {
  readonly state: RadialState;
  readonly items: readonly RadialNode[];
  readonly slid: boolean;
  readonly wasOpen: boolean;
}): ReleaseOutcome {
  const { state, items, slid, wasOpen } = input;
  if (!slid) return wasOpen ? { kind: "close" } : { kind: "stay" };
  if (!state.open || state.hover === null) return { kind: "close" };
  const node = levelItems(items, state.path).find((item) => item.id === state.hover);
  if (!node) return { kind: "close" };
  return hasChildren(node) ? { kind: "enter", id: node.id } : { kind: "select", id: node.id };
}
