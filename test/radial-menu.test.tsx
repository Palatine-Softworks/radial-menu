import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { userEvent } from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { polarToPoint } from "../src/core/geometry.js";
import { RadialMenu, type RadialItem } from "../src/index.js";

const ITEMS: RadialItem[] = [
  { id: "today", label: "Today", current: true },
  { id: "tasks", label: "Tasks" },
  { id: "bids", label: "Bids" },
  { id: "jobs", label: "Jobs" },
  {
    id: "more",
    label: "More",
    children: [
      { id: "overview", label: "Overview" },
      { id: "settings", label: "Settings" },
    ],
  },
];

// A 393 x 852 phone with the 56 px dial 16 px in from the bottom right corner.
const DIAL = { left: 321, top: 752, width: 56, height: 56 };
const DIAL_CENTRE = { x: 349, y: 780 };

function setReducedMotion(reduce: boolean) {
  window.matchMedia = vi.fn((query: string) => ({
    matches: reduce && query.includes("reduce"),
    media: query,
    onchange: null,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
    addListener: vi.fn(),
    removeListener: vi.fn(),
    dispatchEvent: vi.fn(() => false),
  }));
}

beforeEach(() => {
  setReducedMotion(false);
  vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function (
    this: HTMLElement,
  ) {
    const r = this.dataset.radial === "dial" ? DIAL : { left: 0, top: 0, width: 0, height: 0 };
    return {
      ...r,
      x: r.left,
      y: r.top,
      right: r.left + r.width,
      bottom: r.top + r.height,
      toJSON: () => r,
    } as DOMRect;
  });
  Object.defineProperty(window, "innerWidth", { configurable: true, value: 393 });
  Object.defineProperty(window, "innerHeight", { configurable: true, value: 852 });
  Object.defineProperty(document.documentElement, "clientWidth", { configurable: true, value: 393 });
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
});

function setup(props: Partial<Parameters<typeof RadialMenu>[0]> = {}) {
  const onSelect = vi.fn();
  const onOpenChange = vi.fn();
  const utils = render(
    <RadialMenu
      items={ITEMS}
      onSelect={onSelect}
      onOpenChange={onOpenChange}
      label="Menu"
      menuLabel="Navigation"
      closeOnBack={false}
      haptics={false}
      {...props}
    />,
  );
  const dial = screen.getByRole("button", { name: "Menu" });
  return { ...utils, onSelect, onOpenChange, dial };
}

describe("RadialMenu: tapping", () => {
  it("starts closed, and a tap opens the first ring in order with labels", async () => {
    const user = userEvent.setup();
    const { dial, onOpenChange } = setup();
    expect(dial).toHaveAttribute("aria-expanded", "false");
    expect(dial).toHaveAttribute("aria-haspopup", "menu");
    expect(screen.queryByRole("menu")).toBeNull();

    await user.click(dial);
    const menu = screen.getByRole("menu", { name: "Navigation" });
    expect(dial).toHaveAttribute("aria-expanded", "true");
    expect(within(menu).getAllByRole("menuitem").map((el) => el.textContent)).toEqual([
      "Today",
      "Tasks",
      "Bids",
      "Jobs",
      "More",
    ]);
    expect(within(menu).getByRole("menuitem", { name: "Today" })).toHaveAttribute("aria-current", "page");
    expect(within(menu).getByRole("menuitem", { name: "More" })).toHaveAttribute("aria-haspopup", "menu");
    expect(onOpenChange).toHaveBeenLastCalledWith(true);
    // A finger keeps focus on the dial (the keyboard tests cover focus moving into the menu).
    expect(dial).toHaveFocus();
  });

  it("places the first ring on a quarter arc up and left of the dial", async () => {
    const user = userEvent.setup();
    const { dial } = setup();
    await user.click(dial);
    const centre = (name: string) => {
      const el = screen.getByRole("menuitem", { name });
      return { x: parseFloat(el.style.left) + 24, y: parseFloat(el.style.top) + 24 };
    };
    // 9.5rem radius at 16 px: Today straight left, More straight up.
    const today = polarToPoint(DIAL_CENTRE, 152, 180);
    const more = polarToPoint(DIAL_CENTRE, 152, 90);
    expect(centre("Today").x).toBeCloseTo(today.x);
    expect(centre("Today").y).toBeCloseTo(today.y);
    expect(centre("More").x).toBeCloseTo(more.x);
    expect(centre("More").y).toBeCloseTo(more.y);
  });

  it("a parent replaces the ring with its children around it; the hub steps back", async () => {
    const user = userEvent.setup();
    const { dial } = setup();
    await user.click(dial);
    await user.click(screen.getByRole("menuitem", { name: "More" }));

    const sub = screen.getByRole("menu", { name: "More" });
    expect(within(sub).getAllByRole("menuitem").map((el) => el.getAttribute("aria-label") ?? el.textContent)).toEqual([
      "Overview",
      "Settings",
      "Back",
    ]);
    // The first ring's other entries are gone.
    expect(screen.queryByRole("menuitem", { name: "Today" })).toBeNull();
    // The hub sits where More was.
    const hub = within(sub).getByRole("menuitem", { name: "Back" });
    expect(parseFloat(hub.style.left) + 24).toBeCloseTo(DIAL_CENTRE.x);

    await user.click(hub);
    expect(screen.getByRole("menu", { name: "Navigation" })).toBeInTheDocument();
    expect(screen.getByRole("menuitem", { name: "Today" })).toBeInTheDocument();
  });

  it("keeps every child of a sub-ring on screen and clear of the dial", async () => {
    const user = userEvent.setup();
    const { dial } = setup();
    await user.click(dial);
    await user.click(screen.getByRole("menuitem", { name: "More" }));
    for (const name of ["Overview", "Settings"]) {
      const el = screen.getByRole("menuitem", { name });
      const x = parseFloat(el.style.left);
      const y = parseFloat(el.style.top);
      expect(x).toBeGreaterThanOrEqual(8);
      expect(x + 48).toBeLessThanOrEqual(393 - 8);
      expect(y + 48).toBeLessThanOrEqual(808);
      expect(Math.hypot(x + 24 - DIAL_CENTRE.x, y + 24 - DIAL_CENTRE.y)).toBeGreaterThanOrEqual(28 + 24);
    }
  });

  it("a leaf selects and closes; a nested leaf too", async () => {
    const user = userEvent.setup();
    const { dial, onSelect } = setup();
    await user.click(dial);
    await user.click(screen.getByRole("menuitem", { name: "Bids" }));
    expect(onSelect).toHaveBeenCalledTimes(1);
    expect(onSelect.mock.calls[0]?.[0]).toMatchObject({ id: "bids" });
    expect(onSelect.mock.calls[0]?.[1]).toMatchObject({ replace: false });
    // The chosen chip shows its pressed look for an instant, then the ring closes.
    expect(screen.getByRole("menuitem", { name: "Bids" })).toHaveAttribute("data-pending", "true");
    await waitFor(() => expect(screen.queryByRole("menu")).toBeNull());
    expect(dial).toHaveFocus();

    await user.click(dial);
    await user.click(screen.getByRole("menuitem", { name: "More" }));
    await user.click(screen.getByRole("menuitem", { name: "Settings" }));
    expect(onSelect.mock.calls[1]?.[0]).toMatchObject({ id: "settings" });
    await waitFor(() => expect(screen.queryByRole("menu")).toBeNull());
  });

  it("holds the pressed look for selectHoldMs and takes no more taps; reduced motion closes at once", async () => {
    const user = userEvent.setup();
    const first = setup({ config: { selectHoldMs: 140 } });
    await user.click(first.dial);
    await user.click(screen.getByRole("menuitem", { name: "Jobs" }));
    const jobs = screen.getByRole("menuitem", { name: "Jobs" });
    expect(jobs).toHaveAttribute("data-pending", "true");
    expect(jobs.style.pointerEvents).toBe("none");
    expect(first.onSelect).toHaveBeenCalledTimes(1);
    await waitFor(() => expect(screen.queryByRole("menu")).toBeNull());
    first.unmount();

    setReducedMotion(true);
    const second = setup({ config: { selectHoldMs: 140 } });
    await user.click(second.dial);
    await user.click(screen.getByRole("menuitem", { name: "Jobs" }));
    expect(screen.queryByRole("menu")).toBeNull();
  });

  it("closes on a second dial tap, a tap outside and Escape, without selecting", async () => {
    const user = userEvent.setup();
    const { dial, onSelect } = setup();
    await user.click(dial);
    await user.click(dial);
    expect(screen.queryByRole("menu")).toBeNull();

    await user.click(dial);
    const backdrop = document.querySelector<HTMLElement>('[data-radial="backdrop"]');
    expect(backdrop).not.toBeNull();
    if (backdrop) await user.click(backdrop);
    expect(screen.queryByRole("menu")).toBeNull();

    await user.click(dial);
    await user.click(screen.getByRole("menuitem", { name: "More" }));
    await user.keyboard("{Escape}");
    expect(screen.queryByRole("menu")).toBeNull();
    expect(dial).toHaveFocus();
    expect(onSelect).not.toHaveBeenCalled();
  });
});

describe("RadialMenu: keyboard", () => {
  it("opens from the keyboard and moves with arrows, Home and End; Tab reaches every entry", async () => {
    const user = userEvent.setup();
    const { dial, onSelect } = setup();
    dial.focus();
    await user.keyboard("{Enter}");
    const items = () => screen.getAllByRole("menuitem");
    expect(items()[0]).toHaveFocus();
    await user.keyboard("{ArrowDown}");
    expect(items()[1]).toHaveFocus();
    await user.keyboard("{ArrowUp}{ArrowUp}");
    expect(items()[4]).toHaveFocus();
    await user.keyboard("{Home}");
    expect(items()[0]).toHaveFocus();
    await user.keyboard("{End}");
    expect(items()[4]).toHaveFocus();
    await user.tab({ shift: true });
    expect(items()[3]).toHaveFocus();
    await user.keyboard("{Enter}");
    expect(onSelect.mock.calls[0]?.[0]).toMatchObject({ id: "jobs" });
  });

  it("enters a sub-ring with Enter and focuses its first entry", async () => {
    const user = userEvent.setup();
    const { dial } = setup();
    dial.focus();
    await user.keyboard("{Enter}");
    await user.keyboard("{End}{Enter}");
    expect(screen.getByRole("menuitem", { name: "Overview" })).toHaveFocus();
  });
});

describe("RadialMenu: press, slide, release", () => {
  const point = (angle: number, r: number, from = DIAL_CENTRE) => polarToPoint(from, r, angle);
  const down = (el: HTMLElement, p = DIAL_CENTRE) =>
    fireEvent.pointerDown(el, { pointerId: 1, isPrimary: true, button: 0, pointerType: "touch", clientX: p.x, clientY: p.y });
  const move = (el: HTMLElement, p: { x: number; y: number }) =>
    fireEvent.pointerMove(el, { pointerId: 1, isPrimary: true, pointerType: "touch", clientX: p.x, clientY: p.y });
  const up = (el: HTMLElement, p: { x: number; y: number }) =>
    fireEvent.pointerUp(el, { pointerId: 1, isPrimary: true, pointerType: "touch", clientX: p.x, clientY: p.y });

  it("opens on press, highlights what the finger is over and selects it on release", async () => {
    const { dial, onSelect } = setup();
    down(dial);
    expect(screen.getByRole("menu", { name: "Navigation" })).toBeInTheDocument();
    // Bids is the middle of the quarter arc (135 degrees).
    move(dial, point(135, 80));
    move(dial, point(135, 150));
    expect(screen.getByRole("menuitem", { name: "Bids" })).toHaveAttribute("data-hover", "true");
    up(dial, point(135, 150));
    expect(onSelect).toHaveBeenCalledTimes(1);
    expect(onSelect.mock.calls[0]?.[0]).toMatchObject({ id: "bids" });
    await waitFor(() => expect(screen.queryByRole("menu")).toBeNull());
  });

  it("dwelling on a parent opens its sub-ring around it; sliding on and releasing selects", () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "performance"] });
    const { dial, onSelect } = setup();
    down(dial);
    const more = point(90, 152);
    move(dial, point(90, 60));
    move(dial, more);
    expect(screen.getByRole("menuitem", { name: "More" })).toHaveAttribute("data-hover", "true");
    act(() => {
      vi.advanceTimersByTime(400);
    });
    const sub = screen.getByRole("menu", { name: "More" });
    const settings = within(sub).getByRole("menuitem", { name: "Settings" });
    const target = {
      x: parseFloat(settings.style.left) + 24,
      y: parseFloat(settings.style.top) + 24,
    };
    move(dial, { x: (more.x + target.x) / 2, y: (more.y + target.y) / 2 });
    move(dial, target);
    expect(settings).toHaveAttribute("data-hover", "true");
    up(dial, target);
    expect(onSelect.mock.calls[0]?.[0]).toMatchObject({ id: "settings" });
  });

  it("releasing outside every entry closes without selecting", () => {
    const { dial, onSelect, onOpenChange } = setup();
    down(dial);
    const away = point(270, 10, { x: 100, y: 300 });
    move(dial, away);
    up(dial, away);
    expect(onSelect).not.toHaveBeenCalled();
    expect(screen.queryByRole("menu")).toBeNull();
    expect(onOpenChange).toHaveBeenLastCalledWith(false);
  });

  it("releasing on the dial after sliding out cancels; a press that never leaves the dial is a tap", () => {
    const { dial, onSelect } = setup();
    down(dial);
    up(dial, DIAL_CENTRE);
    expect(screen.getByRole("menu")).toBeInTheDocument();
    // The same press while open: the follow-up click is swallowed and the release closes it.
    fireEvent.click(dial);
    expect(screen.getByRole("menu")).toBeInTheDocument();
    down(dial);
    move(dial, point(135, 150));
    move(dial, DIAL_CENTRE);
    up(dial, DIAL_CENTRE);
    expect(screen.queryByRole("menu")).toBeNull();
    expect(onSelect).not.toHaveBeenCalled();
  });

  it("releasing on a parent before the dwell opens its sub-ring and stays open", () => {
    const { dial } = setup();
    down(dial);
    move(dial, point(90, 152));
    up(dial, point(90, 152));
    expect(screen.getByRole("menu", { name: "More" })).toBeInTheDocument();
  });

  it("blocks the long-press context menu and page panning on the dial", () => {
    const { dial } = setup();
    expect(dial.style.touchAction).toBe("none");
    expect(dial.style.userSelect).toBe("none");
    const event = new MouseEvent("contextmenu", { bubbles: true, cancelable: true });
    dial.dispatchEvent(event);
    expect(event.defaultPrevented).toBe(true);
  });
});

describe("RadialMenu: motion and history", () => {
  it("sweeps entries in, and skips the sweep under reduced motion", async () => {
    const user = userEvent.setup();
    const first = setup();
    await user.click(first.dial);
    expect(screen.getByRole("menuitem", { name: "Tasks" }).style.animation).toContain("radial-menu-sweep");
    first.unmount();

    setReducedMotion(true);
    const second = setup();
    await user.click(second.dial);
    expect(screen.getByRole("menuitem", { name: "Tasks" }).style.animation).toBe("");
  });

  it("untags a menu history entry left over from a refresh, on mount", () => {
    window.history.replaceState({ radialMenu: "stale", keep: 1 }, "");
    const replace = vi.spyOn(window.history, "replaceState");
    setup({ closeOnBack: true });
    expect(replace).toHaveBeenCalledWith({ keep: 1 }, "");
    expect(window.history.state).toEqual({ keep: 1 });
    replace.mockRestore();
    window.history.replaceState(null, "");
  });

  it("pushes a history entry while open; Back closes; a selection asks for replace", async () => {
    const user = userEvent.setup();
    const push = vi.spyOn(window.history, "pushState");
    const back = vi.spyOn(window.history, "back").mockImplementation(() => {});
    const { dial, onSelect } = setup({ closeOnBack: true });

    await user.click(dial);
    expect(push).toHaveBeenCalledTimes(1);
    act(() => {
      window.dispatchEvent(new PopStateEvent("popstate"));
    });
    expect(screen.queryByRole("menu")).toBeNull();
    expect(back).not.toHaveBeenCalled();

    await user.click(dial);
    await user.keyboard("{Escape}");
    expect(back).toHaveBeenCalledTimes(1);
    // The popstate that back() causes is expected and ignored.
    act(() => {
      window.dispatchEvent(new PopStateEvent("popstate"));
    });

    await user.click(dial);
    await user.click(screen.getByRole("menuitem", { name: "Jobs" }));
    expect(onSelect.mock.calls[0]?.[1]).toMatchObject({ replace: true });
    expect(back).toHaveBeenCalledTimes(1);
  });
});

describe("RadialMenu: history after a navigation committed underneath", () => {
  afterEach(() => {
    window.history.replaceState(null, "", "/");
  });

  /** Opens the menu, then stands in for a router commit that replaces the menu's history entry. */
  async function openThenCommit(user: ReturnType<typeof userEvent.setup>) {
    const back = vi.spyOn(window.history, "back").mockImplementation(() => {});
    const view = setup({ closeOnBack: true });
    await user.click(view.dial);
    expect(screen.getByRole("menu")).toBeInTheDocument();
    window.history.replaceState({ __NA: true }, "", "/other");
    return { ...view, back };
  }

  it("a tap outside closes without going back", async () => {
    const user = userEvent.setup();
    const { back } = await openThenCommit(user);
    const backdrop = document.querySelector<HTMLElement>('[data-radial="backdrop"]');
    if (backdrop) await user.click(backdrop);
    expect(screen.queryByRole("menu")).toBeNull();
    expect(back).not.toHaveBeenCalled();
    expect(window.location.pathname).toBe("/other");
  });

  it("Escape closes without going back", async () => {
    const user = userEvent.setup();
    const { back } = await openThenCommit(user);
    await user.keyboard("{Escape}");
    expect(screen.queryByRole("menu")).toBeNull();
    expect(back).not.toHaveBeenCalled();
    expect(window.location.pathname).toBe("/other");
  });

  it("a second dial tap closes without going back", async () => {
    const user = userEvent.setup();
    const { back, dial } = await openThenCommit(user);
    await user.click(dial);
    expect(screen.queryByRole("menu")).toBeNull();
    expect(back).not.toHaveBeenCalled();
    expect(window.location.pathname).toBe("/other");
  });

  it("the system Back (popstate) closes without a second back", async () => {
    const user = userEvent.setup();
    const { back } = await openThenCommit(user);
    act(() => {
      window.dispatchEvent(new PopStateEvent("popstate"));
    });
    expect(screen.queryByRole("menu")).toBeNull();
    expect(back).not.toHaveBeenCalled();
    expect(window.location.pathname).toBe("/other");
  });

  it("a selection after the commit does not ask for replace", async () => {
    const user = userEvent.setup();
    const { onSelect } = await openThenCommit(user);
    await user.click(screen.getByRole("menuitem", { name: "Jobs" }));
    expect(onSelect.mock.calls[0]?.[1]).toMatchObject({ replace: false });
  });

  it("still goes back when its own entry is current", async () => {
    const user = userEvent.setup();
    const back = vi.spyOn(window.history, "back").mockImplementation(() => {});
    const { dial } = setup({ closeOnBack: true });
    await user.click(dial);
    expect((window.history.state as { radialMenu?: unknown } | null)?.radialMenu).toEqual(expect.any(String));
    await user.keyboard("{Escape}");
    expect(back).toHaveBeenCalledTimes(1);
  });

  it("a resetKey change (the host navigated) closes without going back", async () => {
    const user = userEvent.setup();
    const back = vi.spyOn(window.history, "back").mockImplementation(() => {});
    const onSelect = vi.fn();
    const props = { items: ITEMS, onSelect, label: "Menu", haptics: false } as const;
    const { rerender } = render(<RadialMenu {...props} resetKey="/today" />);
    await user.click(screen.getByRole("button", { name: "Menu" }));
    expect(screen.getByRole("menu")).toBeInTheDocument();
    rerender(<RadialMenu {...props} resetKey="/bids" />);
    expect(screen.queryByRole("menu")).toBeNull();
    expect(back).not.toHaveBeenCalled();
  });

  it("marks a pending entry and a busy dial", async () => {
    const user = userEvent.setup();
    const items = ITEMS.map((i) => (i.id === "bids" ? { ...i, pending: true } : i));
    render(<RadialMenu items={items} onSelect={vi.fn()} label="Menu" busy closeOnBack={false} haptics={false} />);
    const dial = screen.getByRole("button", { name: "Menu" });
    expect(dial).toHaveAttribute("aria-busy", "true");
    await user.click(dial);
    expect(screen.getByRole("menuitem", { name: "Bids" })).toHaveAttribute("data-pending", "true");
    expect(screen.getByRole("menuitem", { name: "Jobs" })).toHaveAttribute("data-pending", "false");
  });
});
