import { describe, expect, it } from "vitest";
import {
  CLOSED,
  dwellElapsed,
  dwellTarget,
  isSlide,
  levelItems,
  pathNodes,
  radialReducer,
  releaseOutcome,
  type RadialAction,
  type RadialNode,
  type RadialState,
} from "../src/core/state.js";

const TREE: RadialNode[] = [
  { id: "today" },
  { id: "tasks" },
  {
    id: "more",
    children: [{ id: "overview" }, { id: "people", children: [{ id: "clients" }] }, { id: "settings" }],
  },
];

const run = (actions: RadialAction[], from: RadialState = CLOSED) =>
  actions.reduce((s, a) => radialReducer(s, a, TREE), from);

describe("radialReducer", () => {
  it("opens on the first ring and closes to nothing", () => {
    const open = run([{ type: "open" }]);
    expect(open).toEqual({ open: true, path: [], hover: null, hoverSince: null });
    expect(run([{ type: "open" }, { type: "close" }])).toEqual(CLOSED);
  });

  it("enters a parent, and only a parent of the current ring", () => {
    expect(run([{ type: "open" }, { type: "enter", id: "more" }]).path).toEqual(["more"]);
    expect(run([{ type: "open" }, { type: "enter", id: "today" }]).path).toEqual([]);
    // "people" is not on the first ring.
    expect(run([{ type: "open" }, { type: "enter", id: "people" }]).path).toEqual([]);
    expect(
      run([{ type: "open" }, { type: "enter", id: "more" }, { type: "enter", id: "people" }]).path,
    ).toEqual(["more", "people"]);
  });

  it("does nothing while closed", () => {
    expect(run([{ type: "enter", id: "more" }])).toBe(CLOSED);
    expect(run([{ type: "hover", id: "today", now: 1 }])).toBe(CLOSED);
  });

  it("steps back one level, or straight to the first ring", () => {
    const deep = run([{ type: "open" }, { type: "enter", id: "more" }, { type: "enter", id: "people" }]);
    expect(radialReducer(deep, { type: "back" }, TREE).path).toEqual(["more"]);
    expect(radialReducer(deep, { type: "root" }, TREE).path).toEqual([]);
  });

  it("records when the hover changed and ignores a repeat", () => {
    const a = run([{ type: "open" }, { type: "hover", id: "more", now: 100 }]);
    expect(a.hover).toBe("more");
    expect(a.hoverSince).toBe(100);
    const b = radialReducer(a, { type: "hover", id: "more", now: 300 }, TREE);
    expect(b).toBe(a);
    const c = radialReducer(a, { type: "hover", id: null, now: 400 }, TREE);
    expect(c.hoverSince).toBeNull();
  });

  it("clears the hover when the ring changes", () => {
    const s = run([{ type: "open" }, { type: "hover", id: "more", now: 1 }, { type: "enter", id: "more" }]);
    expect(s.hover).toBeNull();
  });
});

describe("tree helpers", () => {
  it("finds the entries of the ring a path points at", () => {
    expect(levelItems(TREE, []).map((n) => n.id)).toEqual(["today", "tasks", "more"]);
    expect(levelItems(TREE, ["more"]).map((n) => n.id)).toEqual(["overview", "people", "settings"]);
    expect(levelItems(TREE, ["more", "people"]).map((n) => n.id)).toEqual(["clients"]);
    // A path through a leaf stops at the last real ring.
    expect(levelItems(TREE, ["today"]).map((n) => n.id)).toEqual(["today", "tasks", "more"]);
  });

  it("lists the opened parents", () => {
    expect(pathNodes(TREE, ["more", "people"]).map((n) => n.id)).toEqual(["more", "people"]);
    expect(pathNodes(TREE, [])).toEqual([]);
  });
});

describe("dwell", () => {
  it("elapses only after the full dwell", () => {
    expect(dwellElapsed(null, 1000, 250)).toBe(false);
    expect(dwellElapsed(100, 349, 250)).toBe(false);
    expect(dwellElapsed(100, 350, 250)).toBe(true);
  });

  it("targets a hovered parent once it has dwelt, never a leaf", () => {
    const onMore = run([{ type: "open" }, { type: "hover", id: "more", now: 0 }]);
    expect(dwellTarget(onMore, TREE, 100, 250)).toBeNull();
    expect(dwellTarget(onMore, TREE, 260, 250)).toBe("more");
    const onLeaf = run([{ type: "open" }, { type: "hover", id: "tasks", now: 0 }]);
    expect(dwellTarget(onLeaf, TREE, 1000, 250)).toBeNull();
    expect(dwellTarget(CLOSED, TREE, 1000, 250)).toBeNull();
  });
});

describe("press, slide and release", () => {
  it("turns a press into a slide only past the dead zone", () => {
    expect(isSlide(10, 40)).toBe(false);
    expect(isSlide(40, 40)).toBe(false);
    expect(isSlide(41, 40)).toBe(true);
  });

  it("a tap on the dial opens the menu, a second tap closes it", () => {
    const open = run([{ type: "open" }]);
    expect(releaseOutcome({ state: open, items: TREE, slid: false, wasOpen: false })).toEqual({ kind: "stay" });
    expect(releaseOutcome({ state: open, items: TREE, slid: false, wasOpen: true })).toEqual({ kind: "close" });
  });

  it("releasing on a leaf selects it", () => {
    const s = run([{ type: "open" }, { type: "hover", id: "tasks", now: 0 }]);
    expect(releaseOutcome({ state: s, items: TREE, slid: true, wasOpen: false })).toEqual({
      kind: "select",
      id: "tasks",
    });
    const nested = run([
      { type: "open" },
      { type: "enter", id: "more" },
      { type: "hover", id: "settings", now: 0 },
    ]);
    expect(releaseOutcome({ state: nested, items: TREE, slid: true, wasOpen: false })).toEqual({
      kind: "select",
      id: "settings",
    });
  });

  it("releasing on a parent before the dwell opens its ring instead", () => {
    const s = run([{ type: "open" }, { type: "hover", id: "more", now: 0 }]);
    expect(releaseOutcome({ state: s, items: TREE, slid: true, wasOpen: false })).toEqual({
      kind: "enter",
      id: "more",
    });
  });

  it("releasing outside every entry cancels", () => {
    const s = run([{ type: "open" }, { type: "hover", id: null, now: 0 }]);
    expect(releaseOutcome({ state: s, items: TREE, slid: true, wasOpen: false })).toEqual({ kind: "close" });
    // A stale hover id that is not on the current ring also cancels.
    const stale = { ...run([{ type: "open" }]), hover: "clients" };
    expect(releaseOutcome({ state: stale, items: TREE, slid: true, wasOpen: false })).toEqual({ kind: "close" });
  });
});
