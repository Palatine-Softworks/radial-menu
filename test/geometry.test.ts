import { describe, expect, it } from "vitest";
import {
  angleDistance,
  arcAngles,
  centeredAngles,
  distance,
  estimateLabelSize,
  fitRing,
  hitTest,
  labelPlacement,
  labelShiftInto,
  labelRect,
  minStepForChord,
  normalizeAngle,
  pointToPolar,
  polarToPoint,
  rectCircleOverlap,
  rectOverflow,
  ringOverflow,
  ringPoints,
  sliceHalfWidth,
} from "../src/core/geometry.js";

const close = (a: number, b: number, eps = 1e-6) => Math.abs(a - b) < eps;

describe("angles", () => {
  it("normalises into [0, 360)", () => {
    expect(normalizeAngle(0)).toBe(0);
    expect(normalizeAngle(360)).toBe(0);
    expect(normalizeAngle(-90)).toBe(270);
    expect(normalizeAngle(450)).toBe(90);
  });

  it("measures the short way round", () => {
    expect(angleDistance(10, 350)).toBe(20);
    expect(angleDistance(350, 10)).toBe(20);
    expect(angleDistance(90, 270)).toBe(180);
    expect(angleDistance(-30, 30)).toBe(60);
  });

  it("spreads entries evenly along an arc, both ends included", () => {
    expect(arcAngles(5, 180, 90)).toEqual([180, 157.5, 135, 112.5, 90]);
    expect(arcAngles(1, 180, 90)).toEqual([135]);
    expect(arcAngles(0, 180, 90)).toEqual([]);
  });

  it("centres a run of angles on a direction", () => {
    expect(centeredAngles(3, 90, 30)).toEqual([60, 90, 120]);
    expect(centeredAngles(2, 0, 40)).toEqual([340, 20]);
  });

  it("finds the step that keeps two chips a chord apart", () => {
    // Two chips 60 px apart on a 60 px radius: an equilateral triangle, 60 degrees.
    expect(close(minStepForChord(60, 60), 60)).toBe(true);
    expect(minStepForChord(10, 100)).toBe(180);
  });
});

describe("points (screen coordinates, y down)", () => {
  const c = { x: 100, y: 100 };

  it("puts 90 degrees straight up and 180 to the left", () => {
    const up = polarToPoint(c, 50, 90);
    expect(close(up.x, 100) && close(up.y, 50)).toBe(true);
    const left = polarToPoint(c, 50, 180);
    expect(close(left.x, 50) && close(left.y, 100)).toBe(true);
  });

  it("round-trips through polar", () => {
    for (const angle of [0, 45, 135, 200, 315]) {
      const p = polarToPoint(c, 80, angle);
      const polar = pointToPolar(c, p);
      expect(close(polar.distance, 80)).toBe(true);
      expect(close(polar.angle, angle, 1e-9)).toBe(true);
    }
  });

  it("returns ring points in entry order", () => {
    const pts = ringPoints({ center: c, radius: 10, angles: [0, 90] });
    expect(close(pts[0]?.x ?? 0, 110)).toBe(true);
    expect(close(pts[1]?.y ?? 0, 90)).toBe(true);
    expect(distance(pts[0] ?? c, c)).toBeCloseTo(10);
  });
});

describe("labels", () => {
  it("grows a label outward from its chip", () => {
    const left = labelPlacement(180, 24, 4);
    expect(left.anchor.x).toBeCloseTo(-28);
    expect(left.shift).toEqual({ x: -100, y: -50 });
    const up = labelPlacement(90, 24, 4);
    expect(up.anchor.y).toBeCloseTo(-28);
    expect(up.shift.x).toBeCloseTo(-50);
    expect(up.shift.y).toBeCloseTo(-100);
  });

  it("matches the CSS placement in pixels", () => {
    const rect = labelRect({ x: 200, y: 200 }, 180, 24, 4, { width: 50, height: 20 });
    expect(rect.right).toBeCloseTo(172);
    expect(rect.left).toBeCloseTo(122);
    expect(rect.top).toBeCloseTo(190);
  });

  it("estimates generously from the text length", () => {
    const short = estimateLabelSize("Jobs", 12, 6, 2);
    const long = estimateLabelSize("Notifications", 12, 6, 2);
    expect(long.width).toBeGreaterThan(short.width);
    expect(short.height).toBe(Math.ceil(12 * 1.3 + 4));
  });
});

describe("overlap maths", () => {
  const bounds = { left: 0, top: 0, right: 100, bottom: 100 };

  it("counts pixels outside the bounds", () => {
    expect(rectOverflow({ left: 10, top: 10, right: 90, bottom: 90 }, bounds)).toBe(0);
    expect(rectOverflow({ left: -5, top: 10, right: 105, bottom: 90 }, bounds)).toBe(10);
  });

  it("measures how deep a box sits in a circle", () => {
    const circle = { center: { x: 50, y: 50 }, radius: 10 };
    expect(rectCircleOverlap({ left: 70, top: 0, right: 80, bottom: 10 }, circle)).toBe(0);
    expect(rectCircleOverlap({ left: 55, top: 45, right: 80, bottom: 55 }, circle)).toBe(5);
  });
});

describe("hitTest (angle and distance)", () => {
  const layout = { center: { x: 300, y: 700 }, radius: 150, angles: arcAngles(5, 180, 90) };
  const opts = { innerRadius: 40, outerRadius: 220 };
  const at = (angle: number, r: number) => polarToPoint(layout.center, r, angle);

  it("picks the entry the pointer is aiming at", () => {
    expect(hitTest(at(180, 150), layout, opts)).toBe(0);
    expect(hitTest(at(135, 120), layout, opts)).toBe(2);
    expect(hitTest(at(92, 200), layout, opts)).toBe(4);
    // Between two entries the nearer direction wins.
    expect(hitTest(at(150, 150), layout, opts)).toBe(1);
  });

  it("hits nothing inside the dead zone or past the outer edge", () => {
    expect(hitTest(at(135, 30), layout, opts)).toBeNull();
    expect(hitTest(at(135, 260), layout, opts)).toBeNull();
  });

  it("hits nothing well outside the arc", () => {
    expect(hitTest(at(270, 150), layout, opts)).toBeNull();
    expect(hitTest(at(30, 150), layout, opts)).toBeNull();
  });

  it("uses half the gap between neighbours as the default tolerance", () => {
    expect(sliceHalfWidth(layout.angles)).toBeCloseTo(11.25);
    expect(sliceHalfWidth([90])).toBe(45);
    // 12 degrees is the floor: just inside it past the last entry still counts.
    expect(hitTest(at(180 + 11.9, 150), layout, opts)).toBe(0);
    expect(hitTest(at(180 + 12.5, 150), layout, opts)).toBeNull();
  });
});

describe("fitRing", () => {
  // A 393 x 852 phone: dial at the bottom right, the More entry straight above it.
  const dial = { x: 349, y: 780 };
  const hub = { x: 349, y: 628 };
  const base = {
    hub,
    count: 6,
    radius: 112,
    preferredAngle: 90,
    chipRadius: 24,
    chipGap: 8,
    labels: Array.from({ length: 6 }, () => ({ width: 70, height: 20 })),
    labelGap: 4,
    bounds: { left: 8, top: 64, right: 385, bottom: 808 },
    avoid: [{ center: dial, radius: 36 }],
  };

  it("keeps every chip and label on screen and off the dial", () => {
    const ring = fitRing(base);
    expect(ring.overflow).toBe(0);
    expect(ring.angles).toHaveLength(6);
    expect(ringOverflow(ring, base)).toBe(0);
    for (const p of ringPoints(ring)) {
      expect(p.x + 24).toBeLessThanOrEqual(385);
      expect(distance(p, dial)).toBeGreaterThanOrEqual(36 + 24);
    }
  });

  it("spaces neighbours so chips never touch", () => {
    const ring = fitRing(base);
    const pts = ringPoints(ring);
    for (let i = 1; i < pts.length; i += 1) {
      expect(distance(pts[i - 1] ?? hub, pts[i] ?? hub)).toBeGreaterThanOrEqual(48 + 8 - 1e-6);
    }
  });

  it("faces the preferred direction when there is room", () => {
    const roomy = fitRing({
      ...base,
      hub: { x: 500, y: 500 },
      bounds: { left: 0, top: 0, right: 1000, bottom: 1000 },
      avoid: [],
    });
    const mid = ((roomy.angles[0] ?? 0) + (roomy.angles[5] ?? 0)) / 2;
    expect(angleDistance(mid, 90)).toBeLessThan(1);
    expect(roomy.radius).toBe(112);
  });

  it("returns the least bad layout when nothing fits", () => {
    const cramped = fitRing({ ...base, bounds: { left: 300, top: 600, right: 360, bottom: 660 } });
    expect(cramped.overflow).toBeGreaterThan(0);
    expect(cramped.angles).toHaveLength(6);
  });
});

describe("labelShiftInto", () => {
  const bounds = { left: 8, top: 64, right: 385, bottom: 808 };
  it("leaves a label that fits alone", () => {
    expect(labelShiftInto({ left: 20, top: 100, right: 80, bottom: 120 }, bounds)).toEqual({ x: 0, y: 0 });
  });
  it("nudges a label back on screen", () => {
    expect(labelShiftInto({ left: -12, top: 100, right: 48, bottom: 120 }, bounds)).toEqual({ x: 20, y: 0 });
    expect(labelShiftInto({ left: 350, top: 50, right: 400, bottom: 70 }, bounds)).toEqual({ x: -15, y: 14 });
  });
});
