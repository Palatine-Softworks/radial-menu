import { StrictMode, useState } from "react";
import { createRoot } from "react-dom/client";
import { RadialMenu, type RadialItem, type RadialPlacement } from "../src/index.js";
import "../styles.css";
import "./demo.css";

const PLACEMENTS: RadialPlacement[] = [
  "bottom-right",
  "bottom-left",
  "bottom",
  "top-right",
  "top-left",
  "top",
  "center",
];

const icon = (d: string) => (
  <svg viewBox="0 0 24 24" aria-hidden="true">
    <path d={d} />
  </svg>
);

const ITEMS: RadialItem[] = [
  { id: "home", label: "Home", icon: icon("M3 11 12 4l9 7v9h-6v-6H9v6H3z") },
  { id: "search", label: "Search", icon: icon("M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14zM16 16l5 5") },
  { id: "inbox", label: "Inbox", icon: icon("M3 6h18v12H3zM3 7l9 7 9-7") },
  { id: "files", label: "Files", icon: icon("M3 6h6l2 2h10v11H3z") },
  {
    id: "more",
    label: "More",
    icon: icon("M5 12h.01M12 12h.01M19 12h.01"),
    children: [
      { id: "profile", label: "Profile", icon: icon("M12 4a4 4 0 1 0 0 8 4 4 0 0 0 0-8zM4 21a8 8 0 0 1 16 0") },
      { id: "reports", label: "Reports", icon: icon("M5 20v-8M12 20V4M19 20v-5") },
      { id: "alerts", label: "Alerts", icon: icon("M6 16V10a6 6 0 0 1 12 0v6l2 2H4zM10 21h4") },
      { id: "settings", label: "Settings", icon: icon("M4 7h10M18 7h2M4 17h2M10 17h10M16 5v4M8 15v4") },
    ],
  },
];

function Demo() {
  const [placement, setPlacement] = useState<RadialPlacement>("bottom-right");
  const [current, setCurrent] = useState("home");
  const items = ITEMS.map((item) => ({
    ...item,
    current: item.id === current || item.children?.some((child) => child.id === current),
    children: item.children?.map((child) => ({ ...child, current: child.id === current })),
  }));
  return (
    <main>
      <h1>radial-menu</h1>
      <p>
        Tap the dial, or press it, slide onto an entry and let go. Rest on More while sliding to open
        its ring.
      </p>
      <label>
        Placement
        <select value={placement} onChange={(e) => setPlacement(e.target.value as RadialPlacement)}>
          {PLACEMENTS.map((p) => (
            <option key={p}>{p}</option>
          ))}
        </select>
      </label>
      <p role="status">
        Selected: <strong>{current}</strong>
      </p>
      <RadialMenu
        key={placement}
        placement={placement}
        items={items}
        label="Menu"
        menuLabel="Navigation"
        dialIcon={icon("M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h6v6h-6z")}
        closeIcon={icon("M6 6l12 12M18 6 6 18")}
        onSelect={(item, meta) => {
          setCurrent(item.id);
          // Nothing navigates here, so drop the history entry the open menu added.
          meta.restoreHistory();
        }}
      />
    </main>
  );
}

const root = document.getElementById("root");
if (root)
  createRoot(root).render(
    <StrictMode>
      <Demo />
    </StrictMode>,
  );
