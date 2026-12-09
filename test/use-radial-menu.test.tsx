import { act, render, screen } from "@testing-library/react";
import { userEvent } from "@testing-library/user-event";
import { StrictMode } from "react";
import { renderToString } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { RadialMenu, useRadialMenu, type RadialItem, type UseRadialMenuOptions } from "../src/index.js";

const ITEMS: RadialItem[] = [
  { id: "a", label: "Alpha" },
  { id: "b", label: "Beta", children: [{ id: "c", label: "Gamma" }] },
];

function Custom(props: Partial<UseRadialMenuOptions>) {
  const menu = useRadialMenu({ items: ITEMS, onSelect: () => {}, label: "Menu", closeOnBack: false, haptics: false, ...props });
  return (
    <section>
      <output>{menu.isOpen ? `open:${menu.path.join("/")}` : "closed"}</output>
      <button onClick={menu.open}>Open it</button>
      <div {...menu.rootProps}>
        <button {...menu.dialProps}>dial</button>
        {menu.isOpen ? (
          <div {...menu.menuProps}>
            {menu.entries.map((entry) => (
              <button key={entry.key} {...entry.buttonProps}>
                <b {...entry.labelProps}>{entry.label}</b>
              </button>
            ))}
          </div>
        ) : null}
      </div>
    </section>
  );
}

describe("useRadialMenu with custom markup", () => {
  it("opens, nests and selects", async () => {
    const user = userEvent.setup();
    const onSelect = vi.fn();
    render(<Custom onSelect={onSelect} config={{ selectHoldMs: 0 }} />);
    expect(screen.getByRole("status")).toHaveTextContent("closed");
    await user.click(screen.getByRole("button", { name: "Menu" }));
    await user.click(screen.getByRole("menuitem", { name: "Beta" }));
    expect(screen.getByRole("status")).toHaveTextContent("open:b");
    await user.click(screen.getByRole("menuitem", { name: "Gamma" }));
    expect(onSelect.mock.calls[0]?.[0]).toMatchObject({ id: "c" });
    expect(screen.getByRole("status")).toHaveTextContent("closed");
  });

  it("can be opened from the host's own control", async () => {
    render(<Custom />);
    await userEvent.click(screen.getByRole("button", { name: "Open it" }));
    expect(screen.getByRole("menu")).toBeInTheDocument();
  });
});

describe("RadialMenu as a library component", () => {
  it("reports opening and closing but nothing on mount, in StrictMode too", async () => {
    const user = userEvent.setup();
    const onOpenChange = vi.fn();
    render(
      <StrictMode>
        <RadialMenu items={ITEMS} onSelect={vi.fn()} label="Menu" closeOnBack={false} onOpenChange={onOpenChange} />
      </StrictMode>,
    );
    act(() => {});
    expect(onOpenChange).not.toHaveBeenCalled();
    await user.click(screen.getByRole("button", { name: "Menu" }));
    await user.keyboard("{Escape}");
    expect(onOpenChange.mock.calls).toEqual([[true], [false]]);
  });

  it("server-renders a closed dial that says it is not live yet", () => {
    const html = renderToString(<RadialMenu items={ITEMS} onSelect={() => {}} label="Menu" placement="top-left" />);
    expect(html).toContain('data-live="false"');
    expect(html).toContain('aria-disabled="true"');
    expect(html).toContain('data-placement="top-left"');
    expect(html).not.toContain('role="menu"');
  });
});
