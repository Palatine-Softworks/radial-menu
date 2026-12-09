/*
 * Radial menu geometry: pure functions, no DOM, no React.
 *
 * Coordinates are screen pixels (x right, y DOWN). Angles are degrees measured the maths way on
 * the screen: 0 = right, 90 = up, 180 = left, 270 = down. Every function here is deterministic so
 * the whole layout and the hit-testing can be unit tested.
 */

export interface Point {
  readonly x: number;
  readonly y: number;
}

export interface Rect {
  readonly left: number;
  readonly top: number;
  readonly right: number;
  readonly bottom: number;
}

export interface Size {
  readonly width: number;
  readonly height: number;
}

export interface Circle {
  readonly center: Point;
  readonly radius: number;
}

export const toRadians = (deg: number): number => (deg * Math.PI) / 180;
export const toDegrees = (rad: number): number => (rad * 180) / Math.PI;

/** Any angle folded into [0, 360). */
export function normalizeAngle(deg: number): number {
  const a = deg % 360;
  return a < 0 ? a + 360 : a;
}

/** Smallest absolute difference between two angles, in [0, 180]. */
export function angleDistance(a: number, b: number): number {
  const d = Math.abs(normalizeAngle(a) - normalizeAngle(b));
  return d > 180 ? 360 - d : d;
}

export function distance(a: Point, b: Point): number {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

/** The point `radius` away from `center` in direction `deg`. */
export function polarToPoint(center: Point, radius: number, deg: number): Point {
  const r = toRadians(deg);
  return { x: center.x + radius * Math.cos(r), y: center.y - radius * Math.sin(r) };
}

/** Distance and direction of `point` seen from `center` (angle in [0, 360)). */
export function pointToPolar(
  center: Point,
  point: Point,
): { readonly distance: number; readonly angle: number } {
  const dx = point.x - center.x;
  const dy = center.y - point.y;
  return {
    distance: Math.hypot(dx, dy),
    angle: normalizeAngle(toDegrees(Math.atan2(dy, dx))),
  };
}

/** Unit vector pointing in direction `deg` (screen coordinates, so y is negated). */
export function unitVector(deg: number): Point {
  const r = toRadians(deg);
  return { x: Math.cos(r), y: -Math.sin(r) };
}

/**
 * `count` angles evenly spread from `start` to `end`, both included, in that order (the sweep goes
 * the short or long way exactly as the numbers say: 180 -> 90 runs clockwise through up-left).
 * One entry sits in the middle of the arc. A span of 360 degrees or more is a full circle: the
 * entries are spread all the way round from `start`, without the last landing on the first.
 */
export function arcAngles(count: number, start: number, end: number): number[] {
  if (count <= 0) return [];
  if (Math.abs(end - start) >= 360) {
    const turn = (end > start ? 360 : -360) / count;
    return Array.from({ length: count }, (_, i) => normalizeAngle(start + turn * i));
  }
  if (count === 1) return [normalizeAngle((start + end) / 2)];
  const step = (end - start) / (count - 1);
  return Array.from({ length: count }, (_, i) => normalizeAngle(start + step * i));
}

/** `count` angles centred on `center`, `step` degrees apart (positive step = counter-clockwise). */
export function centeredAngles(count: number, center: number, step: number): number[] {
  if (count <= 0) return [];
  const first = center - ((count - 1) * step) / 2;
  return Array.from({ length: count }, (_, i) => normalizeAngle(first + step * i));
}

/** Smallest angle (degrees) between two points on a circle of `radius` that are `chord` apart. */
export function minStepForChord(radius: number, chord: number): number {
  if (radius <= 0) return 180;
  return toDegrees(2 * Math.asin(Math.min(1, chord / (2 * radius))));
}

/**
 * Where an entry's label goes: just outside its chip, on the side facing away from the ring's
 * centre. `anchor` is the label's offset from the chip centre; `shift` is the CSS translate (in
 * percent of the label's own size) that makes the label grow outward from that point, so a label
 * left of the ring grows left and one above grows up. `labelRect` returns the same box in pixels.
 */
export function labelPlacement(
  angle: number,
  chipRadius: number,
  gap: number,
): { readonly anchor: Point; readonly shift: Point } {
  const u = unitVector(angle);
  // Rounded to 1/100 so float noise (sin 180 = 1e-16) never reaches the CSS.
  const r = (n: number) => Math.round(n * 100) / 100 + 0;
  return {
    anchor: { x: r(u.x * (chipRadius + gap)), y: r(u.y * (chipRadius + gap)) },
    shift: { x: r(-50 + 50 * u.x), y: r(-50 + 50 * u.y) },
  };
}

export function labelRect(
  chipCenter: Point,
  angle: number,
  chipRadius: number,
  gap: number,
  size: Size,
): Rect {
  const { anchor, shift } = labelPlacement(angle, chipRadius, gap);
  const left = chipCenter.x + anchor.x + (shift.x / 100) * size.width;
  const top = chipCenter.y + anchor.y + (shift.y / 100) * size.height;
  return { left, top, right: left + size.width, bottom: top + size.height };
}

export function circleRect(c: Circle): Rect {
  return {
    left: c.center.x - c.radius,
    top: c.center.y - c.radius,
    right: c.center.x + c.radius,
    bottom: c.center.y + c.radius,
  };
}

/** The smallest move (px) that brings `rect` inside `bounds` (left/top win when it cannot fit). */
export function labelShiftInto(rect: Rect, bounds: Rect): Point {
  let dx = 0;
  let dy = 0;
  if (rect.right > bounds.right) dx = bounds.right - rect.right;
  if (rect.left + dx < bounds.left) dx = bounds.left - rect.left;
  if (rect.bottom > bounds.bottom) dy = bounds.bottom - rect.bottom;
  if (rect.top + dy < bounds.top) dy = bounds.top - rect.top;
  return { x: dx, y: dy };
}

/** How many pixels of `rect` stick out of `bounds` (sum over the four sides; 0 = inside). */
export function rectOverflow(rect: Rect, bounds: Rect): number {
  return (
    Math.max(0, bounds.left - rect.left) +
    Math.max(0, bounds.top - rect.top) +
    Math.max(0, rect.right - bounds.right) +
    Math.max(0, rect.bottom - bounds.bottom)
  );
}

/** Penetration depth (px) of `rect` into `circle`; 0 when they do not touch. */
export function rectCircleOverlap(rect: Rect, circle: Circle): number {
  const nx = Math.max(rect.left, Math.min(circle.center.x, rect.right));
  const ny = Math.max(rect.top, Math.min(circle.center.y, rect.bottom));
  const d = Math.hypot(circle.center.x - nx, circle.center.y - ny);
  return Math.max(0, circle.radius - d);
}

export interface RingLayout {
  /** The point the ring is arranged around (the dial, or the parent entry of a sub-ring). */
  readonly center: Point;
  readonly radius: number;
  /** One angle per entry, in entry order. */
  readonly angles: readonly number[];
}

/** Entry centres of a ring, in entry order. */
export function ringPoints(layout: RingLayout): Point[] {
  return layout.angles.map((a) => polarToPoint(layout.center, layout.radius, a));
}

export interface FitRingInput {
  /** Centre of the sub-ring (the chosen parent entry). */
  readonly hub: Point;
  readonly count: number;
  /** Preferred radius; larger ones (`radiusSteps`) are tried when it cannot fit. */
  readonly radius: number;
  /** Direction the ring should face when everything fits (usually away from the dial). */
  readonly preferredAngle: number;
  /** Chip radius in px. */
  readonly chipRadius: number;
  /** Minimum free space between two neighbouring chips, px. */
  readonly chipGap: number;
  /** Estimated size of each entry's label (same order as the entries). */
  readonly labels: readonly Size[];
  readonly labelGap: number;
  /** The area every chip and label must stay inside. */
  readonly bounds: Rect;
  /** Areas no chip or label may cover (the dial). */
  readonly avoid: readonly Circle[];
  /** Radius multipliers to try, in order. Default [1, 1.15, 0.85, 1.3, 1.5]. */
  readonly radiusSteps?: readonly number[];
  /** Rotation search granularity in degrees. Default 2.5. */
  readonly angleStep?: number;
}

export interface FitRingResult extends RingLayout {
  /** Total pixels outside the bounds or inside an avoided area; 0 = a clean fit. */
  readonly overflow: number;
}

/**
 * How badly a candidate ring breaks the rules, split by severity:
 * `dial` = pixels of chips inside an avoided area (a chip under the dial cannot be reached by
 * sliding: the finger returns to the first ring there), `rest` = label overlap with avoided areas
 * plus everything outside the bounds.
 */
export function ringPenalty(
  layout: RingLayout,
  input: Pick<FitRingInput, "chipRadius" | "labels" | "labelGap" | "bounds" | "avoid">,
): { readonly dial: number; readonly rest: number } {
  let dial = 0;
  let rest = 0;
  layout.angles.forEach((angle, i) => {
    const center = polarToPoint(layout.center, layout.radius, angle);
    const chip = circleRect({ center, radius: input.chipRadius });
    const size = input.labels[i] ?? { width: 0, height: 0 };
    const label = labelRect(center, angle, input.chipRadius, input.labelGap, size);
    rest += rectOverflow(chip, input.bounds) + rectOverflow(label, input.bounds);
    for (const zone of input.avoid) {
      dial += Math.max(0, zone.radius + input.chipRadius - distance(zone.center, center));
      rest += rectCircleOverlap(label, zone);
    }
  });
  return { dial, rest };
}

/** Total of `ringPenalty` (0 = a clean fit). */
export function ringOverflow(
  layout: RingLayout,
  input: Pick<FitRingInput, "chipRadius" | "labels" | "labelGap" | "bounds" | "avoid">,
): number {
  const { dial, rest } = ringPenalty(layout, input);
  return dial + rest;
}

/**
 * Arranges `count` entries around `hub` so that every chip and label stays on screen and clear of
 * the dial. Entries are spaced so neighbouring chips never touch; the arc faces `preferredAngle`
 * when that fits and otherwise turns, in `angleStep` steps alternating either side, until it does.
 * When no rotation fits at the preferred radius the other radii are tried (`radiusSteps`). When
 * nothing fits cleanly, a chip on the dial disqualifies a candidate before anything else: the
 * least-overflowing layout with no chip on the dial wins, and only if every candidate has one is
 * the least bad of those returned (`overflow` says by how much).
 */
export function fitRing(input: FitRingInput): FitRingResult {
  const steps = input.radiusSteps ?? [1, 1.15, 0.85, 1.3, 1.5];
  const angleStep = input.angleStep ?? 2.5;
  let best: (FitRingResult & { readonly dial: number; readonly rest: number }) | null = null;
  const better = (dial: number, rest: number) => {
    if (!best) return true;
    if (Math.abs(dial - best.dial) > 1e-6) return dial < best.dial;
    return rest < best.rest;
  };
  for (const factor of steps) {
    const radius = input.radius * factor;
    const step = minStepForChord(radius, input.chipRadius * 2 + input.chipGap);
    for (let k = 0; k * angleStep <= 180; k += 1) {
      const offsets = k === 0 ? [0] : [k * angleStep, -k * angleStep];
      for (const offset of offsets) {
        const center = normalizeAngle(input.preferredAngle + offset);
        const layout: RingLayout = {
          center: input.hub,
          radius,
          angles: centeredAngles(input.count, center, step),
        };
        const { dial, rest } = ringPenalty(layout, input);
        if (dial === 0 && rest === 0) return { ...layout, overflow: 0 };
        if (better(dial, rest)) best = { ...layout, overflow: dial + rest, dial, rest };
      }
    }
  }
  if (!best) return { center: input.hub, radius: input.radius, angles: [], overflow: 0 };
  return { center: best.center, radius: best.radius, angles: best.angles, overflow: best.overflow };
}

export interface HitOptions {
  /** Closer than this to the ring centre hits nothing (the dead zone over the dial or hub). */
  readonly innerRadius: number;
  /** Farther than this from the ring centre hits nothing (released "outside the menu"). */
  readonly outerRadius: number;
  /**
   * Largest angular miss that still counts, in degrees. Default: half the smallest gap between
   * neighbouring entries, and never less than 12 degrees.
   */
  readonly maxAngle?: number;
}

/** Half the smallest angular gap between neighbours (the natural "slice" of each entry). */
export function sliceHalfWidth(angles: readonly number[]): number {
  if (angles.length < 2) return 45;
  let min = 360;
  for (let i = 1; i < angles.length; i += 1) {
    min = Math.min(min, angleDistance(angles[i - 1] ?? 0, angles[i] ?? 0));
  }
  return min / 2;
}

/**
 * Hit-test by angle and distance: which entry of `layout` the pointer is aiming at, or null.
 * The pointer must be in the band between `innerRadius` and `outerRadius` from the ring centre,
 * and its direction within `maxAngle` of an entry's direction; the nearest direction wins.
 */
export function hitTest(point: Point, layout: RingLayout, options: HitOptions): number | null {
  const { distance: d, angle } = pointToPolar(layout.center, point);
  if (d < options.innerRadius || d > options.outerRadius) return null;
  const tolerance = options.maxAngle ?? Math.max(12, sliceHalfWidth(layout.angles));
  let bestIndex: number | null = null;
  let bestMiss = Infinity;
  layout.angles.forEach((a, i) => {
    const miss = angleDistance(a, angle);
    if (miss <= tolerance && miss < bestMiss) {
      bestMiss = miss;
      bestIndex = i;
    }
  });
  return bestIndex;
}

/**
 * A rough label box for layout before anything is measured: `chars` x average glyph width plus
 * horizontal padding. Deliberately generous so the fit errs on the side of staying on screen.
 */
export function estimateLabelSize(
  text: string,
  fontPx: number,
  paddingX: number,
  paddingY: number,
): Size {
  return {
    width: Math.ceil(text.length * fontPx * 0.62 + paddingX * 2),
    height: Math.ceil(fontPx * 1.3 + paddingY * 2),
  };
}
