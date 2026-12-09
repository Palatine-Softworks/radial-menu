/*
 * Turns the entry tree, the open path and the measured screen into concrete ring layouts.
 * Pure: the component measures the dial and the viewport, this file does the rest.
 */

import {
  arcAngles,
  distance,
  estimateLabelSize,
  fitRing,
  labelRect,
  labelShiftInto,
  pointToPolar,
  rectCircleOverlap,
  rectOverflow,
  ringPenalty,
  ringPoints,
  type Circle,
  type Point,
  type Rect,
  type RingLayout,
  type Size,
} from "./geometry.js";
import type { RadialNode } from "./state.js";

/** Sizes are in rem (the component multiplies by the root font size), times in ms, angles in degrees. */
export interface RadialConfig {
  /** Diameter of the dial button. */
  readonly dialSize: number;
  /** Diameter of each entry's round chip (keep >= 2.75 for a 44 px touch target). */
  readonly chipSize: number;
  /** First ring: distance from the dial centre to each chip centre. */
  readonly ringRadius: number;
  /** Sub-rings: distance from the chosen entry to its children. */
  readonly subRingRadius: number;
  /** First ring arc: the first entry sits at `ringStart`, the last at `ringEnd`. */
  readonly ringStart: number;
  readonly ringEnd: number;
  /** Free space kept between neighbouring chips of a sub-ring. */
  readonly chipGap: number;
  /** Space between a chip and its label. */
  readonly labelGap: number;
  /** Used only to estimate label boxes for the layout (match the label's real font size). */
  readonly labelFontSize: number;
  readonly labelPaddingX: number;
  readonly labelPaddingY: number;
  /** Keep chips and labels this far inside the viewport. */
  readonly viewportMargin: number;
  /** Keep chips and labels below this line (for a fixed top bar). */
  readonly topInset: number;
  /**
   * The screen edge the dial sits on. Nothing is laid out beyond the dial on that side, because the
   * dial already clears the system's gesture area there. "none" for a dial in the open.
   */
  readonly dialEdge: "top" | "bottom" | "none";
  /** A press on the dial becomes a slide once the finger is this far from the dial centre. */
  readonly deadZone: number;
  /** How far past a ring's chips a finger still counts as aiming at them. */
  readonly hitSlop: number;
  /** Rest this long on a parent while sliding and its sub-ring opens. */
  readonly dwellMs: number;
  /** Sweep-in animation (skipped under prefers-reduced-motion). */
  readonly sweepMs: number;
  readonly staggerMs: number;
  readonly easing: string;
  /** Stacking order of the backdrop; the ring and the dial sit 1 and 2 above it. */
  readonly zIndex: number;
  /**
   * The ring is laid out at a smaller rem when the screen is shorter than this many rem (landscape
   * with a large root font): chips, labels and radii shrink together so everything stays on screen.
   * The dial itself keeps its size.
   */
  readonly fitHeight: number;
  /** Chips never shrink below this many px (touch target). */
  readonly minChipPx: number;
  /** Hold the chosen entry's pressed look this long before the ring closes (0 under reduced motion). */
  readonly selectHoldMs: number;
}

export const DEFAULT_RADIAL_CONFIG: RadialConfig = {
  dialSize: 3.5,
  chipSize: 3,
  ringRadius: 9.5,
  subRingRadius: 7,
  ringStart: 180,
  ringEnd: 90,
  chipGap: 0.5,
  labelGap: 0.25,
  labelFontSize: 0.75,
  labelPaddingX: 0.375,
  labelPaddingY: 0.125,
  viewportMargin: 0.5,
  topInset: 0.5,
  dialEdge: "bottom",
  deadZone: 2.5,
  hitSlop: 3,
  dwellMs: 280,
  sweepMs: 260,
  staggerMs: 18,
  easing: "cubic-bezier(0.2, 0.9, 0.3, 1.15)",
  zIndex: 40,
  fitHeight: 22.5,
  minChipPx: 44,
  selectHoldMs: 140,
};

/** What the component measured: the dial and the usable screen, all in px. */
export interface RadialFrame {
  readonly dial: Point;
  readonly dialRadius: number;
  /** px per rem used for the ring's layout (may be below the page's, see `fitHeight`). */
  readonly rem: number;
  /** True when `rem` was shrunk to fit a short screen. */
  readonly scaled: boolean;
  readonly bounds: Rect;
}

export interface LevelLayout<T extends RadialNode & { readonly label: string }> {
  readonly items: readonly T[];
  readonly ring: RingLayout;
  /** Chip centres, in item order. */
  readonly points: readonly Point[];
  /** Hit-test band around `ring.center`. */
  readonly inner: number;
  readonly outer: number;
  /** The chosen parent this ring is arranged around (null on the first ring). */
  readonly hub: {
    readonly item: T;
    readonly point: Point;
    readonly labelAngle: number;
    readonly labelShift: Point;
  } | null;
  /**
   * Per entry, how far (px) its label is nudged to stay on screen. Labels are not hit targets, so
   * this never moves what a slide or a tap reaches; it only matters on very narrow screens with a
   * large font.
   */
  readonly labelShifts: readonly Point[];
}

/** Measured frame for a dial rectangle and a viewport (exported for tests and custom hosts). */
export function frameFrom(
  dialRect: { left: number; top: number; width: number; height: number },
  viewport: { width: number; height: number },
  rem: number,
  config: RadialConfig,
): RadialFrame {
  const margin = config.viewportMargin * rem;
  const dial = { x: dialRect.left + dialRect.width / 2, y: dialRect.top + dialRect.height / 2 };
  const fitted = Math.max(
    config.minChipPx / config.chipSize,
    Math.min(rem, viewport.height / config.fitHeight),
  );
  const layoutRem = Math.min(rem, fitted);
  const top = config.topInset * rem;
  const bottom = viewport.height - margin;
  return {
    dial,
    dialRadius: dialRect.width / 2,
    rem: layoutRem,
    scaled: layoutRem < rem,
    bounds: {
      left: margin,
      top: config.dialEdge === "top" ? Math.max(top, dialRect.top) : top,
      right: viewport.width - margin,
      bottom:
        config.dialEdge === "bottom" ? Math.min(bottom, dialRect.top + dialRect.height) : bottom,
    },
  };
}

/**
 * The best direction for a single label around `center`: the first of `preferred` (then every
 * 15 degrees) whose box stays inside `bounds` and clear of `obstacles`; the least bad otherwise.
 */
export function freeLabelAngle(
  center: Point,
  chipRadius: number,
  gap: number,
  size: Size,
  bounds: Rect,
  obstacles: readonly Circle[],
  preferred: readonly number[],
): number {
  const candidates = [...preferred];
  for (let a = 0; a < 360; a += 15) candidates.push(a);
  let best = candidates[0] ?? 270;
  let bestPenalty = Infinity;
  for (const angle of candidates) {
    const rect = labelRect(center, angle, chipRadius, gap, size);
    let penalty = rectOverflow(rect, bounds);
    for (const o of obstacles) penalty += rectCircleOverlap(rect, o);
    if (penalty === 0) return angle;
    if (penalty < bestPenalty) {
      bestPenalty = penalty;
      best = angle;
    }
  }
  return best;
}

/** One layout per open level: the first ring around the dial, then each sub-ring around its parent. */
export function computeLayouts<T extends RadialNode & { readonly label: string; readonly children?: readonly T[] }>(
  items: readonly T[],
  path: readonly string[],
  frame: RadialFrame,
  config: RadialConfig,
  backLabel: string,
): LevelLayout<T>[] {
  const rem = frame.rem;
  const chipRadius = (config.chipSize * rem) / 2;
  const labelSize = (text: string) =>
    estimateLabelSize(text, config.labelFontSize * rem, config.labelPaddingX * rem, config.labelPaddingY * rem);
  const dialZone: Circle = { center: frame.dial, radius: frame.dialRadius + config.chipGap * rem };
  const shiftsFor = (points: readonly Point[], angles: readonly number[], labels: readonly string[]) =>
    points.map((p, i) =>
      labelShiftInto(
        labelRect(p, angles[i] ?? 0, chipRadius, config.labelGap * rem, labelSize(labels[i] ?? "")),
        frame.bounds,
      ),
    );

  const rootAngles = arcAngles(items.length, config.ringStart, config.ringEnd);
  const rootRing: RingLayout = {
    center: frame.dial,
    radius: clampRootRadius(config.ringRadius * rem, rootAngles, {
      chipRadius,
      chipGap: config.chipGap * rem,
      labels: items.map((item) => labelSize(item.label)),
      labelGap: config.labelGap * rem,
      bounds: frame.bounds,
      dialZone,
    }),
    angles: rootAngles,
  };
  const levels: LevelLayout<T>[] = [
    {
      items,
      ring: rootRing,
      points: ringPoints(rootRing),
      labelShifts: shiftsFor(ringPoints(rootRing), rootRing.angles, items.map((i) => i.label)),
      inner: config.deadZone * rem,
      outer: rootRing.radius + chipRadius + config.hitSlop * rem,
      hub: null,
    },
  ];

  for (const id of path) {
    const prev = levels[levels.length - 1];
    if (!prev) break;
    const index = prev.items.findIndex((item) => item.id === id);
    const parent = prev.items[index];
    const hubPoint = prev.points[index];
    if (!parent?.children?.length || !hubPoint) break;
    const children = parent.children as readonly T[];
    const ring = fitRing({
      hub: hubPoint,
      count: children.length,
      radius: config.subRingRadius * rem,
      // Face away from the dial, so the children open into free space.
      preferredAngle: pointToPolar(frame.dial, hubPoint).angle,
      chipRadius,
      chipGap: config.chipGap * rem,
      labels: children.map((c) => labelSize(c.label)),
      labelGap: config.labelGap * rem,
      bounds: frame.bounds,
      avoid: [dialZone],
    });
    const points = ringPoints(ring);
    // The hub's own label ("Back") goes on the side the children left free.
    const obstacles: Circle[] = [dialZone, ...points.map((p) => ({ center: p, radius: chipRadius }))];
    const awayFromChildren = ring.angles.length ? meanAngle(ring.angles) + 180 : 270;
    const labelAngle = freeLabelAngle(
      hubPoint,
      chipRadius,
      config.labelGap * rem,
      labelSize(backLabel),
      frame.bounds,
      obstacles,
      [awayFromChildren, 270],
    );
    levels.push({
      items: children,
      ring,
      points,
      labelShifts: shiftsFor(points, ring.angles, children.map((c) => c.label)),
      inner: chipRadius,
      outer: ring.radius + chipRadius + config.hitSlop * rem,
      hub: {
        item: parent,
        point: hubPoint,
        labelAngle,
        labelShift: labelShiftInto(
          labelRect(hubPoint, labelAngle, chipRadius, config.labelGap * rem, labelSize(backLabel)),
          frame.bounds,
        ),
      },
    });
  }
  return levels;
}

/**
 * The first ring's radius, shrunk (in 2% steps) until every chip and label is inside the bounds
 * on a short or landscape screen, but never so far that a chip touches the dial or its neighbour.
 */
export function clampRootRadius(
  preferred: number,
  angles: readonly number[],
  opts: {
    readonly chipRadius: number;
    readonly chipGap: number;
    readonly labels: readonly Size[];
    readonly labelGap: number;
    readonly bounds: Rect;
    readonly dialZone: Circle;
  },
): number {
  const spacing = angles.length > 1 ? Math.abs(angleDelta(angles)) : 180;
  // Neighbours may close up to a quarter of the usual gap on a cramped screen, never touch.
  const chord = opts.chipRadius * 2 + opts.chipGap / 4;
  const minimum = Math.max(
    opts.dialZone.radius + opts.chipRadius,
    spacing >= 180 ? 0 : chord / (2 * Math.sin((spacing * Math.PI) / 360)),
  );
  const fits = (radius: number) =>
    ringPenalty({ center: opts.dialZone.center, radius, angles }, {
      chipRadius: opts.chipRadius,
      labels: opts.labels,
      labelGap: opts.labelGap,
      bounds: opts.bounds,
      avoid: [],
    }).rest === 0;
  let radius = preferred;
  while (radius * 0.98 >= minimum && !fits(radius)) radius *= 0.98;
  return Math.max(radius, minimum);
}

/** Smallest gap between neighbouring angles of an evenly spread arc (degrees). */
function angleDelta(angles: readonly number[]): number {
  let min = 360;
  for (let i = 1; i < angles.length; i += 1) {
    const d = Math.abs((angles[i] ?? 0) - (angles[i - 1] ?? 0)) % 360;
    min = Math.min(min, d > 180 ? 360 - d : d);
  }
  return min;
}

/** Circular mean of a set of angles (degrees). */
export function meanAngle(angles: readonly number[]): number {
  let x = 0;
  let y = 0;
  for (const a of angles) {
    x += Math.cos((a * Math.PI) / 180);
    y += Math.sin((a * Math.PI) / 180);
  }
  const deg = (Math.atan2(y, x) * 180) / Math.PI;
  return deg < 0 ? deg + 360 : deg;
}

/** True when `point` is on the dial (used to step back to the first ring while sliding). */
export function onDial(point: Point, frame: RadialFrame): boolean {
  return distance(point, frame.dial) <= frame.dialRadius;
}
