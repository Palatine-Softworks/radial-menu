"use client";

import {
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useReducer,
  useRef,
  useState,
  useSyncExternalStore,
  type ComponentPropsWithRef,
  type CSSProperties,
  type FocusEvent as ReactFocusEvent,
  type KeyboardEvent as ReactKeyboardEvent,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
} from "react";
import { distance, hitTest, labelPlacement, type Point } from "../core/geometry.js";
import {
  computeLayouts,
  DEFAULT_RADIAL_CONFIG,
  frameFrom,
  onDial,
  type LevelLayout,
  type RadialConfig,
  type RadialFrame,
} from "../core/layout.js";
import {
  PLACEMENT_CONFIG,
  placementAnchor,
  type RadialAnchor,
  type RadialPlacement,
} from "../core/placement.js";
import {
  CLOSED,
  dwellTarget,
  hasChildren,
  isSlide,
  levelItems,
  pathNodes,
  radialReducer,
  releaseOutcome,
  type RadialAction,
  type RadialState,
} from "../core/state.js";

/*
 * The radial menu's behaviour without its markup: gestures, keyboard, focus, history, layout.
 *
 * Tap: the dial opens the first ring; a parent replaces the ring with its children arranged around
 * it (the hub, which steps back when tapped); a leaf calls onSelect and closes; the backdrop,
 * Escape or the system Back closes. Slide: press the dial, slide onto an entry; resting on a
 * parent for `dwellMs` opens its sub-ring; releasing on a leaf selects it, anywhere else cancels.
 *
 * Spread the returned props onto your own elements, or use <RadialMenu>, which does exactly that.
 */

export interface RadialItem {
  readonly id: string;
  /** Always shown next to the chip while the ring is open, and the accessible name. */
  readonly label: string;
  /** Decorative; mark it aria-hidden. */
  readonly icon?: ReactNode;
  /** The page the user is on (or below): highlighted and announced as the current page. */
  readonly current?: boolean;
  /** Chosen and on its way (the host's navigation has not committed yet). */
  readonly pending?: boolean;
  readonly children?: readonly RadialItem[];
}

export interface RadialSelectMeta {
  /**
   * True when the menu left one history entry on top of the page it was opened on (so the system
   * Back closes it). Navigate with *replace* so Back then returns to that page, not to the menu.
   */
  readonly replace: boolean;
  /** Drop that history entry instead (for a selection that does not navigate). */
  readonly restoreHistory: () => void;
}

export interface UseRadialMenuOptions {
  readonly items: readonly RadialItem[];
  readonly onSelect: (item: RadialItem, meta: RadialSelectMeta) => void;
  /** Accessible name of the dial. */
  readonly label: string;
  /** Accessible name of the first ring (sub-rings take their parent's label). */
  readonly menuLabel?: string;
  /** Name and visible label of the hub that steps back out of a sub-ring. */
  readonly backLabel?: string;
  /** Called when the menu opens or closes (not on mount). */
  readonly onOpenChange?: (open: boolean) => void;
  /** Where the dial sits; sets the arc the first ring opens into. Default "bottom-right". */
  readonly placement?: RadialPlacement;
  /** Overrides for sizes, arcs and timings. Wins over `placement`. */
  readonly config?: Partial<RadialConfig>;
  /** CSS lengths for the dial's fixed position, merged over the placement's. */
  readonly anchor?: RadialAnchor;
  /** Push a history entry while open so the system Back button closes the menu. Default true. */
  readonly closeOnBack?: boolean;
  /** A short vibration on hover, sub-ring and selection where supported. Default true. */
  readonly haptics?: boolean;
  /**
   * Change it when the host's location changes (e.g. the pathname). An open menu then closes and
   * forgets its history entry without going back: the navigation already moved history on.
   */
  readonly resetKey?: string;
  /** The host is busy with the last selection (marks the dial `aria-busy`/`data-busy`). */
  readonly busy?: boolean;
}

type DataAttributes = { readonly [key: `data-${string}`]: string | number | undefined };
export type RadialDivProps = ComponentPropsWithRef<"div"> & DataAttributes;
export type RadialButtonProps = ComponentPropsWithRef<"button"> & DataAttributes;
export type RadialSpanProps = ComponentPropsWithRef<"span"> & DataAttributes;

/** One entry of the open ring, ready to render. */
export interface RadialEntry {
  /** React key. */
  readonly key: string;
  readonly item: RadialItem;
  /** "hub" is the chosen parent in the middle of a sub-ring; activating it steps back. */
  readonly kind: "item" | "hub";
  /** The text to show: the item's label, or `backLabel` for the hub. */
  readonly label: string;
  /** Centre of the chip, in viewport px. */
  readonly point: Point;
  /** Direction from the ring's centre, in degrees (0 right, 90 up). */
  readonly angle: number;
  readonly buttonProps: RadialButtonProps;
  readonly labelProps: RadialSpanProps;
}

export interface UseRadialMenuResult {
  readonly isOpen: boolean;
  /** Ids of the parents opened so far, outermost first. */
  readonly path: readonly string[];
  /** The open ring's entries, the hub last. Empty while closed. */
  readonly entries: readonly RadialEntry[];
  readonly reducedMotion: boolean;
  readonly open: () => void;
  readonly close: () => void;
  /** The element around everything, portals excluded (it tracks focus leaving the menu). */
  readonly rootProps: RadialDivProps;
  readonly dialProps: RadialButtonProps;
  /** Render only while open. */
  readonly backdropProps: RadialDivProps;
  /** Render only while open, with the entries inside. */
  readonly menuProps: RadialDivProps;
}

const subscribeNever = () => () => {};
const isClient = () => true;
const isServer = () => false;

const REDUCED_MOTION = "(prefers-reduced-motion: reduce)";

function subscribeReducedMotion(onChange: () => void): () => void {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") return () => {};
  const media = window.matchMedia(REDUCED_MOTION);
  media.addEventListener("change", onChange);
  return () => media.removeEventListener("change", onChange);
}

function readReducedMotion(): boolean {
  return (
    typeof window !== "undefined" &&
    typeof window.matchMedia === "function" &&
    window.matchMedia(REDUCED_MOTION).matches
  );
}

function rootFontPx(): number {
  if (typeof window === "undefined") return 16;
  const px = parseFloat(window.getComputedStyle(document.documentElement).fontSize);
  return Number.isFinite(px) && px > 0 ? px : 16;
}

/** Vibrate only after the page has had a user activation (otherwise Chrome logs an intervention). */
function buzz(ms: number): void {
  if (typeof navigator === "undefined" || typeof navigator.vibrate !== "function") return;
  const activation = (navigator as Navigator & { userActivation?: { hasBeenActive: boolean } })
    .userActivation;
  if (!activation?.hasBeenActive) return;
  navigator.vibrate(ms);
}

const NO_SHIFT: Point = { x: 0, y: 0 };

/** No panning, no text selection, no long-press callout: the press belongs to the menu. */
const NO_TOUCH: CSSProperties = {
  touchAction: "none",
  userSelect: "none",
  WebkitUserSelect: "none",
  WebkitTouchCallout: "none",
};

/** The sweep and fade animations. <RadialMenu> injects them; a custom markup must add them once. */
export const RADIAL_KEYFRAMES = `
@keyframes radial-menu-sweep {
  from { transform: translate(var(--radial-from-x), var(--radial-from-y)) scale(0.3); opacity: 0; }
}
@keyframes radial-menu-fade { from { opacity: 0; } }
`;

/** How long clicks are ignored after a press on the dial was handled by the pointer code. */
const CLICK_SUPPRESS_MS = 500;

export function useRadialMenu({
  items,
  onSelect,
  label,
  menuLabel = "Menu",
  backLabel = "Back",
  onOpenChange,
  placement = "bottom-right",
  config: configOverrides,
  anchor,
  closeOnBack = true,
  haptics = true,
  resetKey,
  busy = false,
}: UseRadialMenuOptions): UseRadialMenuResult {
  const config = useMemo<RadialConfig>(
    () => ({ ...DEFAULT_RADIAL_CONFIG, ...PLACEMENT_CONFIG[placement], ...configOverrides }),
    [configOverrides, placement],
  );
  const reducedMotion = useSyncExternalStore(subscribeReducedMotion, readReducedMotion, () => false);
  const menuId = useId();

  const reduce = useCallback(
    (state: RadialState, action: RadialAction) => radialReducer(state, action, items),
    [items],
  );
  const [state, dispatch] = useReducer(reduce, CLOSED);
  const [frame, setFrame] = useState<RadialFrame | null>(null);

  const dialRef = useRef<HTMLButtonElement>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  // Live mirrors for the pointer and timer callbacks (they outlive a render).
  const stateRef = useRef(state);
  const hoverRef = useRef<string | null>(null);
  const frameRef = useRef<RadialFrame | null>(frame);
  const gesture = useRef<{ id: number; wasOpen: boolean; slid: boolean } | null>(null);
  const dwellTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const suppressClickUntil = useRef(0);
  const historyPushed = useRef(false);
  const expectedPops = useRef(0);
  /** Tag of the history entry this menu pushed (history.state.radialMenu). */
  const historyToken = useRef("");
  /** The entry just chosen: it shows its pressed look for `selectHoldMs` before the ring closes. */
  const [chosen, setChosen] = useState<string | null>(null);
  const holdTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const cancelHold = useCallback(() => {
    if (holdTimer.current !== null) clearTimeout(holdTimer.current);
    holdTimer.current = null;
  }, []);

  // A menu entry left in history by a refresh while the dial was open: untag it, so it is never
  // taken for this menu's entry (a page cannot delete a history entry).
  useEffect(() => {
    const current: unknown = window.history.state;
    if (typeof current !== "object" || current === null || !("radialMenu" in current)) return;
    const rest: Record<string, unknown> = { ...(current as Record<string, unknown>) };
    delete rest.radialMenu;
    window.history.replaceState(rest, "");
  }, []);

  const layouts = useMemo<LevelLayout<RadialItem>[]>(
    () => (frame && state.open ? computeLayouts(items, state.path, frame, config, backLabel) : []),
    [items, state.open, state.path, frame, config, backLabel],
  );
  const layoutsRef = useRef(layouts);
  const level = layouts[layouts.length - 1] ?? null;
  const onOpenChangeRef = useRef(onOpenChange);
  // Mirrors for the pointer and timer callbacks, refreshed after every commit.
  useLayoutEffect(() => {
    stateRef.current = state;
    frameRef.current = frame;
    layoutsRef.current = layouts;
    onOpenChangeRef.current = onOpenChange;
  });

  // Reports changes only: nothing is reported on mount.
  const reportedOpen = useRef(false);
  useEffect(() => {
    if (reportedOpen.current === state.open) return;
    reportedOpen.current = state.open;
    onOpenChangeRef.current?.(state.open);
  }, [state.open]);

  const measure = useCallback(() => {
    const dial = dialRef.current;
    if (!dial) return;
    const rect = dial.getBoundingClientRect();
    setFrame(
      frameFrom(
        rect,
        {
          width: document.documentElement.clientWidth || window.innerWidth,
          height: window.innerHeight,
        },
        rootFontPx(),
        config,
      ),
    );
  }, [config]);

  const clearDwell = useCallback(() => {
    if (dwellTimer.current !== null) clearTimeout(dwellTimer.current);
    dwellTimer.current = null;
  }, []);

  const openMenu = useCallback(() => {
    cancelHold();
    setChosen(null);
    measure();
    hoverRef.current = null;
    dispatch({ type: "open" });
    if (closeOnBack && !historyPushed.current && typeof window !== "undefined") {
      historyToken.current = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
      window.history.pushState({ radialMenu: historyToken.current }, "");
      historyPushed.current = true;
    }
  }, [cancelHold, closeOnBack, measure]);

  /** True only while the current history entry is the one this menu pushed. */
  const ownsCurrentEntry = useCallback(() => {
    if (!historyPushed.current || typeof window === "undefined") return false;
    const current: unknown = window.history.state;
    return (
      typeof current === "object" &&
      current !== null &&
      (current as { radialMenu?: unknown }).radialMenu === historyToken.current
    );
  }, []);

  /**
   * Consume the history entry pushed on open (the popstate it causes is ignored). Goes back only
   * when that entry is still the current one: after a navigation committed underneath, going back
   * would leave the new page.
   */
  const restoreHistory = useCallback(() => {
    if (!historyPushed.current) return;
    const owns = ownsCurrentEntry();
    historyPushed.current = false;
    if (!owns) return;
    expectedPops.current += 1;
    window.history.back();
  }, [ownsCurrentEntry]);

  const closeMenu = useCallback(() => {
    cancelHold();
    clearDwell();
    gesture.current = null;
    hoverRef.current = null;
    dispatch({ type: "close" });
    restoreHistory();
  }, [cancelHold, clearDwell, restoreHistory]);

  // The system Back (Android back gesture or button, browser Back) closes an open menu.
  useEffect(() => {
    const onPop = () => {
      if (expectedPops.current > 0) {
        expectedPops.current -= 1;
        return;
      }
      if (!historyPushed.current) return;
      historyPushed.current = false;
      cancelHold();
      clearDwell();
      gesture.current = null;
      hoverRef.current = null;
      dispatch({ type: "close" });
    };
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, [cancelHold, clearDwell]);

  // The host's location changed (a navigation committed): close without touching history.
  const lastResetKey = useRef(resetKey);
  useEffect(() => {
    if (lastResetKey.current === resetKey) return;
    lastResetKey.current = resetKey;
    historyPushed.current = false;
    cancelHold();
    clearDwell();
    gesture.current = null;
    hoverRef.current = null;
    dispatch({ type: "close" });
  }, [resetKey, cancelHold, clearDwell]);

  const select = useCallback(
    (item: RadialItem) => {
      clearDwell();
      gesture.current = null;
      hoverRef.current = null;
      const replace = ownsCurrentEntry();
      const token = historyToken.current;
      // The entry stays until the host navigates with replace (or calls restoreHistory).
      historyPushed.current = false;
      cancelHold();
      if (config.selectHoldMs > 0 && !reducedMotion) {
        // The pressed look shows for an instant, then the ring closes; navigation starts now.
        setChosen(item.id);
        holdTimer.current = setTimeout(() => {
          holdTimer.current = null;
          dispatch({ type: "close" });
        }, config.selectHoldMs);
      } else {
        dispatch({ type: "close" });
      }
      if (haptics) buzz(12);
      onSelect(item, {
        replace,
        restoreHistory: () => {
          if (!replace) return;
          const current: unknown = window.history.state;
          if ((current as { radialMenu?: unknown } | null)?.radialMenu !== token) return;
          expectedPops.current += 1;
          window.history.back();
        },
      });
    },
    [cancelHold, clearDwell, config.selectHoldMs, haptics, onSelect, ownsCurrentEntry, reducedMotion],
  );

  const enter = useCallback(
    (id: string) => {
      clearDwell();
      hoverRef.current = null;
      dispatch({ type: "enter", id });
      if (haptics) buzz(8);
    },
    [clearDwell, haptics],
  );

  const setHover = useCallback(
    (id: string | null) => {
      if (hoverRef.current === id) return;
      hoverRef.current = id;
      clearDwell();
      const now = performance.now();
      dispatch({ type: "hover", id, now });
      if (id === null) return;
      if (haptics) buzz(4);
      const node = levelItems(items, stateRef.current.path).find((item) => item.id === id);
      if (!hasChildren(node)) return;
      dwellTimer.current = setTimeout(() => {
        dwellTimer.current = null;
        const target = dwellTarget(
          { ...stateRef.current, hover: hoverRef.current, hoverSince: now },
          items,
          performance.now(),
          config.dwellMs,
        );
        if (target && hoverRef.current === target) enter(target);
      }, config.dwellMs + 10);
    },
    [clearDwell, config.dwellMs, enter, haptics, items],
  );

  // Escape closes from anywhere while open; a resize re-measures; leaving focus closes.
  useEffect(() => {
    if (!state.open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.preventDefault();
      closeMenu();
      dialRef.current?.focus({ preventScroll: true });
    };
    const onResize = () => measure();
    document.addEventListener("keydown", onKey);
    window.addEventListener("resize", onResize);
    return () => {
      document.removeEventListener("keydown", onKey);
      window.removeEventListener("resize", onResize);
    };
  }, [state.open, closeMenu, measure]);

  // Opened or stepped through from the keyboard (or an assistive click without a pointer press):
  // focus the first entry of each ring as it opens. A finger keeps focus where it was, so a press
  // never fights the browser's own focus-on-press. On close, focus inside the menu returns to the dial.
  const pathKey = state.path.join("/");
  const wasOpen = useRef(false);
  const keyboardFocus = useRef(false);
  useEffect(() => {
    if (!state.open) return;
    wasOpen.current = true;
    if (!keyboardFocus.current) return;
    const first = menuRef.current?.querySelector<HTMLElement>('[data-radial="item"]');
    first?.focus({ preventScroll: true });
  }, [state.open, pathKey]);
  // The return to the dial is a layout effect: the commit that removes the ring moves focus too, so
  // there is no moment where the removed entry has left focus on <body> (a screen reader would
  // announce the page).
  useLayoutEffect(() => {
    if (state.open) return;
    if (!wasOpen.current) return;
    wasOpen.current = false;
    const active = document.activeElement;
    if (!active || active === document.body || rootRef.current?.contains(active)) {
      dialRef.current?.focus({ preventScroll: true });
    }
  }, [state.open, pathKey]);

  // Clean up a pending dwell or hold on unmount.
  useEffect(
    () => () => {
      clearDwell();
      cancelHold();
    },
    [clearDwell, cancelHold],
  );

  const clickSuppressed = useCallback(() => {
    if (performance.now() < suppressClickUntil.current) {
      suppressClickUntil.current = 0;
      return true;
    }
    return false;
  }, []);

  /** A new press elsewhere in the menu means the last gesture's click is not coming: stop waiting. */
  const releaseClickSuppression = useCallback(() => {
    suppressClickUntil.current = 0;
  }, []);

  /** Tap or Enter on an entry: the hub steps back, a parent opens its ring, a leaf is selected. */
  const activateEntry = useCallback(
    (item: RadialItem, kind: "item" | "hub", detail: number) => {
      if (clickSuppressed()) return;
      // detail 0: Enter/Space or an assistive click, so the next ring takes focus.
      keyboardFocus.current = detail === 0;
      if (kind === "hub") {
        hoverRef.current = null;
        dispatch({ type: "back" });
      } else if (hasChildren(item)) {
        enter(item.id);
      } else {
        select(item);
      }
    },
    [clickSuppressed, enter, select],
  );

  const onBackdropClick = useCallback(() => {
    if (clickSuppressed()) return;
    closeMenu();
  }, [clickSuppressed, closeMenu]);

  // ---- Dial: tap and press-slide-release ---------------------------------------------------------

  const onDialPointerDown = (e: ReactPointerEvent<HTMLButtonElement>) => {
    if (!e.isPrimary || (e.pointerType === "mouse" && e.button !== 0)) return;
    suppressClickUntil.current = 0;
    keyboardFocus.current = false;
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // Capture can fail for a pointer that is already gone; the gesture then ends on pointerup.
    }
    const wasOpen = stateRef.current.open;
    gesture.current = { id: e.pointerId, wasOpen, slid: false };
    if (wasOpen) {
      measure();
      hoverRef.current = null;
      dispatch({ type: "root" });
      dispatch({ type: "hover", id: null, now: performance.now() });
    } else {
      openMenu();
    }
  };

  const onDialPointerMove = (e: ReactPointerEvent<HTMLButtonElement>) => {
    const g = gesture.current;
    const f = frameRef.current;
    if (!g || e.pointerId !== g.id || !f) return;
    const point: Point = { x: e.clientX, y: e.clientY };
    if (!g.slid) {
      if (!isSlide(distance(point, f.dial), config.deadZone * f.rem)) return;
      g.slid = true;
    }
    // Back on the dial while inside a sub-ring: return to the first ring.
    if (stateRef.current.path.length > 0 && onDial(point, f)) {
      clearDwell();
      hoverRef.current = null;
      dispatch({ type: "root" });
      return;
    }
    const current = layoutsRef.current[layoutsRef.current.length - 1];
    if (!current) return;
    const index = hitTest(point, current.ring, { innerRadius: current.inner, outerRadius: current.outer });
    setHover(index === null ? null : (current.items[index]?.id ?? null));
  };

  const onDialPointerUp = (e: ReactPointerEvent<HTMLButtonElement>) => {
    const g = gesture.current;
    if (!g || e.pointerId !== g.id) return;
    gesture.current = null;
    clearDwell();
    suppressClickUntil.current = performance.now() + CLICK_SUPPRESS_MS;
    const outcome = releaseOutcome({
      state: { ...stateRef.current, hover: hoverRef.current },
      items,
      slid: g.slid,
      wasOpen: g.wasOpen,
    });
    switch (outcome.kind) {
      case "select": {
        const item = levelItems(items, stateRef.current.path).find((i) => i.id === outcome.id);
        if (item) select(item);
        return;
      }
      case "enter":
        enter(outcome.id);
        return;
      case "close":
        closeMenu();
        return;
      case "stay":
        return;
    }
  };

  const onDialPointerCancel = (e: ReactPointerEvent<HTMLButtonElement>) => {
    const g = gesture.current;
    if (!g || e.pointerId !== g.id) return;
    gesture.current = null;
    clearDwell();
    // The system took the gesture (scroll, back swipe): a slide is cancelled, a tap stays open.
    if (g.slid) closeMenu();
    else setHover(null);
  };

  const onDialClick = () => {
    // Pointer presses are handled above; this is the keyboard (Enter/Space) or an assistive tap.
    if (clickSuppressed()) return;
    if (stateRef.current.open) {
      closeMenu();
    } else {
      keyboardFocus.current = true;
      openMenu();
    }
  };

  const onDialKeyDown = (e: ReactKeyboardEvent<HTMLButtonElement>) => {
    if (e.key.startsWith("Arrow") && !stateRef.current.open) {
      e.preventDefault();
      keyboardFocus.current = true;
      openMenu();
    }
  };

  // ---- Menu: keyboard ----------------------------------------------------------------------------

  const onMenuKeyDown = (e: ReactKeyboardEvent<HTMLDivElement>) => {
    const entries = Array.from(
      menuRef.current?.querySelectorAll<HTMLElement>('[role="menuitem"]') ?? [],
    );
    if (entries.length === 0) return;
    const index = entries.indexOf(document.activeElement as HTMLElement);
    let next: number | null = null;
    if (e.key === "ArrowDown" || e.key === "ArrowRight") next = (index + 1) % entries.length;
    else if (e.key === "ArrowUp" || e.key === "ArrowLeft")
      next = (index - 1 + entries.length) % entries.length;
    else if (e.key === "Home") next = 0;
    else if (e.key === "End") next = entries.length - 1;
    if (next === null) return;
    e.preventDefault();
    entries[next]?.focus();
  };

  const onRootBlur = (e: ReactFocusEvent<HTMLDivElement>) => {
    const to = e.relatedTarget;
    if (!stateRef.current.open || !(to instanceof Node)) return;
    if (!rootRef.current?.contains(to)) closeMenu();
  };

  // ---- Props -------------------------------------------------------------------------------------

  const rem = frame?.rem ?? 16;
  const chipPx = config.chipSize * rem;
  const animate = !reducedMotion;
  const parents = pathNodes(items, state.path);
  const levelName = parents[parents.length - 1]?.label ?? menuLabel;
  const held = state.open ? chosen : null;

  // False in server-rendered HTML and until hydration: a tap does nothing yet, and says so.
  const live = useSyncExternalStore(subscribeNever, isClient, isServer);

  const entry = (
    item: RadialItem,
    kind: "item" | "hub",
    place: { point: Point; angle: number; labelShift: Point; from: Point; order: number },
  ): RadialEntry => {
    const { point, angle, labelShift, from, order } = place;
    const isHub = kind === "hub";
    const parent = !isHub && hasChildren(item);
    const { anchor: labelAt, shift } = labelPlacement(angle, chipPx / 2, config.labelGap * rem);
    const style: CSSProperties & Record<`--${string}`, string> = {
      ...NO_TOUCH,
      position: "fixed",
      left: `${point.x - chipPx / 2}px`,
      top: `${point.y - chipPx / 2}px`,
      width: `${chipPx}px`,
      height: `${chipPx}px`,
      padding: 0,
      pointerEvents: held ? "none" : "auto",
      "--radial-from-x": `${from.x - point.x}px`,
      "--radial-from-y": `${from.y - point.y}px`,
      ...(animate && !isHub
        ? {
            animation: `radial-menu-sweep ${config.sweepMs}ms ${config.easing} both`,
            animationDelay: `${order * config.staggerMs}ms`,
          }
        : {}),
    };
    return {
      key: `${kind}-${item.id}`,
      item,
      kind,
      label: isHub ? backLabel : item.label,
      point,
      angle,
      buttonProps: {
        type: "button",
        role: "menuitem",
        "data-radial": kind,
        "data-radial-id": item.id,
        "data-current": item.current ? "true" : "false",
        "data-pending": item.pending || held === item.id ? "true" : "false",
        "data-hover": state.hover === item.id ? "true" : "false",
        "data-parent": parent ? "true" : "false",
        "aria-current": item.current && !isHub ? "page" : undefined,
        "aria-haspopup": parent ? "menu" : undefined,
        "aria-label": isHub ? backLabel : undefined,
        style,
        onContextMenu: (e) => e.preventDefault(),
        onPointerDown: releaseClickSuppression,
        onClick: (e) => activateEntry(item, kind, e.detail),
      },
      labelProps: {
        "data-radial": "label",
        style: {
          position: "absolute",
          left: `calc(50% + ${labelAt.x}px)`,
          top: `calc(50% + ${labelAt.y}px)`,
          transform: `translate(calc(${shift.x}% + ${labelShift.x}px), calc(${shift.y}% + ${labelShift.y}px))`,
          whiteSpace: "nowrap",
          // Only when the ring was shrunk to fit a short screen; otherwise CSS decides.
          ...(frame?.scaled
            ? { fontSize: `${config.labelFontSize * rem}px`, lineHeight: 1.3 }
            : {}),
          pointerEvents: "none",
        },
      },
    };
  };

  const entries: RadialEntry[] = [];
  if (state.open && level) {
    level.items.forEach((item, i) => {
      entries.push(
        entry(item, "item", {
          point: level.points[i] ?? level.ring.center,
          angle: level.ring.angles[i] ?? 90,
          labelShift: level.labelShifts[i] ?? NO_SHIFT,
          from: level.ring.center,
          order: i,
        }),
      );
    });
    if (level.hub) {
      entries.push(
        entry(level.hub.item, "hub", {
          point: level.hub.point,
          angle: level.hub.labelAngle,
          labelShift: level.hub.labelShift,
          from: level.hub.point,
          order: 0,
        }),
      );
    }
  }

  return {
    isOpen: state.open,
    path: state.path,
    entries,
    reducedMotion,
    open: openMenu,
    close: closeMenu,
    rootProps: {
      ref: rootRef,
      "data-radial": "root",
      "data-placement": placement,
      onBlur: onRootBlur,
      onContextMenu: (e) => e.preventDefault(),
    },
    dialProps: {
      ref: dialRef,
      type: "button",
      "data-radial": "dial",
      "data-open": state.open ? "true" : "false",
      "data-busy": busy ? "true" : "false",
      "data-live": live ? "true" : "false",
      "aria-label": label,
      "aria-haspopup": "menu",
      "aria-expanded": state.open,
      "aria-busy": busy || undefined,
      "aria-disabled": live ? undefined : true,
      "aria-controls": state.open ? menuId : undefined,
      style: {
        ...NO_TOUCH,
        position: "fixed",
        ...placementAnchor(placement, config.dialSize),
        ...anchor,
        width: `${config.dialSize}rem`,
        height: `${config.dialSize}rem`,
        zIndex: config.zIndex + 2,
      },
      onPointerDown: onDialPointerDown,
      onPointerMove: onDialPointerMove,
      onPointerUp: onDialPointerUp,
      onPointerCancel: onDialPointerCancel,
      onClick: onDialClick,
      onKeyDown: onDialKeyDown,
    },
    backdropProps: {
      "data-radial": "backdrop",
      "aria-hidden": true,
      style: {
        ...NO_TOUCH,
        position: "fixed",
        inset: 0,
        zIndex: config.zIndex,
        ...(animate ? { animation: "radial-menu-fade 160ms ease-out both" } : {}),
      },
      onPointerDown: releaseClickSuppression,
      onClick: onBackdropClick,
    },
    menuProps: {
      ref: menuRef,
      id: menuId,
      role: "menu",
      "aria-label": levelName,
      "data-radial": "menu",
      "data-level": state.path.length,
      // A full-screen layer that lets taps through to the backdrop; the entries take them.
      style: { position: "fixed", inset: 0, pointerEvents: "none", zIndex: config.zIndex + 1 },
      onKeyDown: onMenuKeyDown,
    },
  };
}
