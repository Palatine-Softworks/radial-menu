import { describe, expect, it } from "vitest";
import { arcAngles, distance, hitTest, rectOverflow } from "../src/core/geometry.js";
import { computeLayouts, DEFAULT_RADIAL_CONFIG, frameFrom, type RadialConfig } from "../src/core/layout.js";
import { PLACEMENT_CONFIG, placementAnchor, type RadialPlacement } from "../src/core/placement.js";

const SIZE = { width: 393, height: 852 };
const REM = 16;
const DIAL = 3.5 * REM;
const NEAR = REM;
const FAR_X = SIZE.width - REM - DIAL;
const FAR_Y = SIZE.height - REM - DIAL;
const MID_X = (SIZE.width - DIAL) / 2;
const MID_Y = (SIZE.height - DIAL) / 2;

const DIAL_AT: Record<RadialPlacement, { left: number; top: number }> = {
  "bottom-right": { left: FAR_X, top: FAR_Y },
  "bottom-left": { left: NEAR, top: FAR_Y },
  bottom: { left: MID_X, top: FAR_Y },
  "top-right": { left: FAR_X, top: NEAR },
  "top-left": { left: NEAR, top: NEAR },
  top: { left: MID_X, top: NEAR },
  center: { left: MID_X, top: MID_Y },
};

const ITEMS = [
  { id: "home", label: "Home" },
  { id: "search", label: "Search" },
  { id: "inbox", label: "Inbox" },
  { id: "files", label: "Files" },
  {
    id: "more",
    label: "More",
    children: ["Profile", "Teams", "Reports", "Settings"].map((label) => ({ id: label, label })),
  },
];

describe("arcAngles over a full circle", () => {
  it("spreads entries all the way round without doubling up", () => {
    expect(arcAngles(4, 90, -270)).toEqual([90, 0, 270, 180]);
    expect(arcAngles(1, 90, -270)).toEqual([90]);
  });
});

describe("placements", () => {
  it.each(Object.keys(DIAL_AT) as RadialPlacement[])(
    "%s: both rings are on screen, clear of the dial and hit-test to themselves",
    (placement) => {
      const config: RadialConfig = { ...DEFAULT_RADIAL_CONFIG, ...PLACEMENT_CONFIG[placement] };
      const frame = frameFrom({ ...DIAL_AT[placement], width: DIAL, height: DIAL }, SIZE, REM, config);
      const r = (config.chipSize * REM) / 2;
      const levels = computeLayouts(ITEMS, ["more"], frame, config, "Back");
      expect(levels).toHaveLength(2);
      for (const level of levels) {
        level.points.forEach((p, i) => {
          expect(rectOverflow({ left: p.x - r, top: p.y - r, right: p.x + r, bottom: p.y + r }, frame.bounds)).toBeLessThan(1e-6);
          expect(distance(p, frame.dial)).toBeGreaterThanOrEqual(frame.dialRadius + r);
          expect(hitTest(p, level.ring, { innerRadius: level.inner, outerRadius: level.outer })).toBe(i);
          level.points.slice(i + 1).forEach((q) => expect(distance(p, q)).toBeGreaterThanOrEqual(2 * r));
        });
      }
    },
  );

  it("anchors a corner to its own two sides and centres the rest", () => {
    expect(Object.keys(placementAnchor("top-left", 3.5)).sort()).toEqual(["left", "top"]);
    expect(placementAnchor("center", 3.5)).toEqual({ left: "calc(50% - 1.75rem)", top: "calc(50% - 1.75rem)" });
  });
});
