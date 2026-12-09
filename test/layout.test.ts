import { describe, expect, it } from "vitest";
import { distance, estimateLabelSize, hitTest, labelRect, rectOverflow } from "../src/core/geometry.js";
import { DEFAULT_RADIAL_CONFIG, computeLayouts, frameFrom, type RadialConfig } from "../src/core/layout.js";

/*
 * Layout across screens: portrait phones 300 to 412 px wide, landscape 640x360, 852x393 and
 * 915x412, root font 16, 20 and 24 px, with a fixed top bar.
 */

const CONFIG: RadialConfig = {
  ...DEFAULT_RADIAL_CONFIG,
  dialSize: 3.5,
  chipSize: 3,
  topInset: 4,
  labelFontSize: 0.75,
  labelPaddingX: 0.375,
  labelPaddingY: 0.125,
};
const MORE = ["Overview", "Clients", "Contacts", "Activity", "Notifications", "Settings"].map((label) => ({
  id: label.toLowerCase(),
  label,
}));
const ITEMS = [
  { id: "today", label: "Today" },
  { id: "tasks", label: "Tasks" },
  { id: "bids", label: "Bids" },
  { id: "jobs", label: "Jobs" },
  { id: "more", label: "More", children: MORE },
];

/** The dial as a host app might place it: 1rem in from the right, 1rem + 0.25rem up from the bottom. */
function frameFor(width: number, height: number, rem: number) {
  const dial = 3.5 * rem;
  const bottom = 0.25 * rem + rem;
  return frameFrom(
    { left: width - rem - dial, top: height - bottom - dial, width: dial, height: dial },
    { width, height },
    rem,
    CONFIG,
  );
}

const PORTRAIT: [number, number][] = [
  [300, 650],
  [317, 704],
  [343, 744],
  [360, 640],
  [360, 780],
  [393, 852],
  [412, 915],
];
const LANDSCAPE: [number, number][] = [
  [640, 360],
  [852, 393],
  [915, 412],
];

type Case = { width: number; height: number; rem: number };
const cases = (sizes: [number, number][], rems: number[]): Case[] =>
  sizes.flatMap(([width, height]) => rems.map((rem) => ({ width, height, rem })));

function check({ width, height, rem: pageRem }: Case) {
  const frame = frameFor(width, height, pageRem);
  // The ring is drawn at frame.rem (shrunk on short screens, never chips under 44 px).
  const rem = frame.rem;
  const chipR = (CONFIG.chipSize * rem) / 2;
  let offScreen = 0;
  const problems: string[] = [];
  let overflow = 0;
  for (const path of [[], ["more"]]) {
    const levels = computeLayouts(ITEMS, path, frame, CONFIG, "Back");
    const level = levels[levels.length - 1];
    if (!level) throw new Error("no level");
    level.points.forEach((p, i) => {
      const id = level.items[i]?.id ?? "?";
      if (distance(p, frame.dial) < frame.dialRadius + chipR) problems.push(`${id} overlaps dial`);
      if (hitTest(p, level.ring, { innerRadius: level.inner, outerRadius: level.outer }) !== i) {
        problems.push(`${id} does not hit-test to itself`);
      }
      if (level.hub && distance(p, level.hub.point) < 2 * chipR) problems.push(`${id} overlaps hub`);
      const angle = level.ring.angles[i] ?? 0;
      const size = estimateLabelSize(level.items[i]?.label ?? "", 0.75 * rem, 0.375 * rem, 0.125 * rem);
      const chip = { left: p.x - chipR, top: p.y - chipR, right: p.x + chipR, bottom: p.y + chipR };
      offScreen += rectOverflow(chip, { left: 0, top: 0, right: width, bottom: height });
      overflow += rectOverflow(chip, frame.bounds);
      // Labels may be nudged on screen (they are not hit targets); chips may not.
      const label = labelRect(p, angle, chipR, CONFIG.labelGap * rem, size);
      const shift = level.labelShifts[i] ?? { x: 0, y: 0 };
      overflow += rectOverflow(
        { left: label.left + shift.x, right: label.right + shift.x, top: label.top + shift.y, bottom: label.bottom + shift.y },
        frame.bounds,
      );
    });
    for (let a = 0; a < level.points.length; a += 1) {
      for (let b = a + 1; b < level.points.length; b += 1) {
        const pa = level.points[a];
        const pb = level.points[b];
        if (pa && pb && distance(pa, pb) < 2 * chipR) problems.push(`chips overlap ${a}/${b}`);
      }
    }
  }
  return { problems, overflow, offScreen, frame };
}

describe("computeLayouts across screens", () => {
  it.each(cases(PORTRAIT, [16, 20]))(
    "portrait $width x $height at $rem px: on screen, nothing on the dial, every entry hits itself",
    (c) => {
      const { problems, overflow } = check(c);
      expect(problems).toEqual([]);
      expect(overflow).toBe(0);
    },
  );

  it.each(cases(LANDSCAPE, [16, 20, 24]))(
    "landscape $width x $height at $rem px: no chip on the dial, none overlapping, every entry hits itself",
    (c) => {
      expect(check(c).problems).toEqual([]);
    },
  );

  it.each(cases([[393, 852], [640, 360]], [24]))(
    "large root font $width x $height at $rem px: no chip on the dial",
    (c) => {
      expect(check(c).problems.filter((p) => p.includes("dial"))).toEqual([]);
    },
  );

  it.each(cases(LANDSCAPE, [16, 20, 24]))(
    "landscape $width x $height at $rem px: every chip of both rings is fully on screen, at least 44 px",
    (c) => {
      const { offScreen, frame } = check(c);
      expect(offScreen).toBe(0);
      expect(CONFIG.chipSize * frame.rem).toBeGreaterThanOrEqual(44);
    },
  );

  it("keeps the page's rem where there is room, and shrinks the ring only on short screens", () => {
    expect(frameFor(393, 852, 24).rem).toBe(24);
    expect(frameFor(393, 852, 24).scaled).toBe(false);
    expect(frameFor(640, 360, 24).rem).toBeLessThan(24);
    expect(frameFor(640, 360, 24).scaled).toBe(true);
    expect(frameFor(640, 360, 16).rem).toBe(16);
  });

  it("shrinks the first ring on a short landscape screen instead of running off the top", () => {
    const frame = frameFor(640, 360, 24);
    const [root] = computeLayouts(ITEMS, [], frame, CONFIG, "Back");
    expect(root?.ring.radius).toBeLessThan(CONFIG.ringRadius * 24);
    const tall = computeLayouts(ITEMS, [], frameFor(393, 852, 16), CONFIG, "Back")[0];
    expect(tall?.ring.radius).toBe(CONFIG.ringRadius * 16);
  });
});
