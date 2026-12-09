# radial-menu

A headless radial menu for React, built for thumbs. Tap the dial and pick an entry, or press, slide
and release in one movement. Entries can nest.

- **Two ways to use it.** Tapping and press-slide-release work on the same menu.
- **Nested rings.** A parent's children open in a ring around it. The parent becomes the Back button.
- **Stays on screen.** Rings rotate, resize and shrink to fit the viewport and stay clear of the dial.
- **Accessible.** Menu roles, arrow keys, Home, End and Escape, focus handling, reduced motion.
- **Back closes it.** The system Back button closes an open menu instead of leaving the page.
- **No runtime dependencies.** React 18 or later is the only peer dependency.

## Install

```sh
npm install @palatine-softworks/radial-menu
```

The package is ESM only.

## Use

```tsx
import { RadialMenu } from "@palatine-softworks/radial-menu";
import "@palatine-softworks/radial-menu/styles.css"; // optional default look

const items = [
  { id: "home", label: "Home", icon: <HomeIcon aria-hidden />, current: true },
  { id: "search", label: "Search", icon: <SearchIcon aria-hidden /> },
  {
    id: "more",
    label: "More",
    icon: <MoreIcon aria-hidden />,
    children: [{ id: "settings", label: "Settings", icon: <GearIcon aria-hidden /> }],
  },
];

<RadialMenu
  items={items}
  label="Menu"
  dialIcon={<GridIcon aria-hidden />}
  closeIcon={<CloseIcon aria-hidden />}
  onSelect={(item, meta) => {
    runAction(item.id);
    meta.restoreHistory();
  }}
/>;
```

Ids must be unique within a ring. In a corner placement the last entry sits straight above or below
the dial, where a nested ring has the most room, so put your largest parent last.

### History and navigation

While open, the menu keeps one entry in the browser history so that Back closes it. What to do with
that entry when something is selected depends on your handler:

- **It navigates:** use *replace* when `meta.replace` is true, so Back returns to the page the menu
  was opened on.
- **It does not navigate:** call `meta.restoreHistory()`.

Pass the current path as `resetKey` so an open menu closes when the location changes. With the
Next.js App Router:

```tsx
const router = useRouter();
const pathname = usePathname();

<RadialMenu
  resetKey={pathname}
  onSelect={(item, meta) => {
    const href = hrefs[item.id];
    if (href === pathname) meta.restoreHistory();
    else if (meta.replace) router.replace(href);
    else router.push(href);
  }}
  {...rest}
/>;
```

Set `closeOnBack={false}` to leave the history alone.

## Props

| Prop | Default | |
| --- | --- | --- |
| `items` | required | The entries: `id`, `label`, and optional `icon`, `current`, `pending`, `children`. |
| `onSelect` | required | `(item, meta) => void`, called for entries without children. |
| `label` | required | Accessible name of the dial. |
| `menuLabel` | `"Menu"` | Accessible name of the first ring. |
| `backLabel` | `"Back"` | Text of the button that leaves a nested ring. |
| `dialIcon`, `closeIcon` | | Dial contents while closed and open. |
| `placement` | `"bottom-right"` | Also `bottom-left`, `bottom`, `top-right`, `top-left`, `top`, `center`. |
| `anchor` | from `placement` | CSS lengths (`top`, `right`, `bottom`, `left`) for the dial. |
| `config` | | Sizes, arcs and timings; see `RadialConfig`. |
| `classNames` | | `dial`, `backdrop`, `item`, `chip`, `label`. |
| `onOpenChange` | | `(open) => void` |
| `closeOnBack` | `true` | Close on the system Back button. |
| `haptics` | `true` | Short vibrations where the device supports them. |
| `resetKey` | | Closes the menu when it changes. |
| `busy` | `false` | Marks the dial busy while your app handles the last selection. |

Sizes in `config` are in rem, times in milliseconds and angles in degrees (0 is right, 90 is up).
If your labels do not use the default font size and padding, set `labelFontSize`, `labelPaddingX`
and `labelPaddingY` to match: the layout uses them to keep labels on screen.

## Styling

The component sets position and behaviour only. Choose one:

- **Default stylesheet.** Import `styles.css` and set its custom properties, such as
  `--radial-accent`, `--radial-surface` and `--radial-foreground`.
- **Your own classes.** Pass `classNames` and skip the stylesheet. Works with Tailwind.
- **Data attributes.** Every part has `data-radial` (`dial`, `backdrop`, `menu`, `item`, `hub`,
  `chip`, `label`). Entries also have `data-current`, `data-hover`, `data-pending` and `data-parent`.

Without any styles the backdrop is transparent.

## Your own markup

`useRadialMenu` takes the same options as the component, without the icons and class names, and
returns props to spread onto your elements:

```tsx
import { RADIAL_KEYFRAMES, useRadialMenu } from "@palatine-softworks/radial-menu";

function MyMenu() {
  const menu = useRadialMenu({ items, onSelect, label: "Menu" });
  return (
    <div {...menu.rootProps}>
      <style>{RADIAL_KEYFRAMES}</style>
      <button {...menu.dialProps}>Menu</button>
      {menu.isOpen && (
        <>
          <div {...menu.backdropProps} />
          <div {...menu.menuProps}>
            {menu.entries.map((entry) => (
              <button key={entry.key} {...entry.buttonProps}>
                {entry.item.icon}
                <span {...entry.labelProps}>{entry.label}</span>
              </button>
            ))}
          </div>
        </>
      )}
    </div>
  );
}
```

The props carry positioning in `style`, so merge your own styles with them instead of replacing them.

The geometry, layout and gesture rules are pure functions with no React or DOM, exported from
`@palatine-softworks/radial-menu/core` for use with other frameworks.

## Good to know

- Entries use `position: fixed`, so do not place the menu inside an element with a `transform`,
  `filter` or `contain`.
- `<RadialMenu>` adds an inline `<style>` element for its animations. Under a strict Content
  Security Policy, use the hook and put `RADIAL_KEYFRAMES` in your own stylesheet.

## Develop

```sh
pnpm install
pnpm dev     # demo
pnpm check   # types, tests, package build, demo build
```

## License

[MIT](LICENSE)
