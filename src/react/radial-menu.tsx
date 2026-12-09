"use client";

import type { CSSProperties, ReactNode } from "react";
import { RADIAL_KEYFRAMES, useRadialMenu, type UseRadialMenuOptions } from "./use-radial-menu.js";

export interface RadialClassNames {
  readonly dial?: string;
  readonly backdrop?: string;
  /** The menuitem button (a chip-sized box; put focus styles here). */
  readonly item?: string;
  /** The round chip inside an item and inside the hub. */
  readonly chip?: string;
  /** The label beside each chip. */
  readonly label?: string;
}

export interface RadialMenuProps extends UseRadialMenuOptions {
  readonly dialIcon?: ReactNode;
  /** Shown on the dial while the menu is open (defaults to `dialIcon`). */
  readonly closeIcon?: ReactNode;
  readonly classNames?: RadialClassNames;
}

const CHIP: CSSProperties = {
  display: "flex",
  alignItems: "center",
  justifyContent: "center",
  width: "100%",
  height: "100%",
  borderRadius: "9999px",
};

/**
 * A radial (pie) menu anchored to a round dial button, with nested rings. It sets position and
 * behaviour only: colours come from `classNames`, from the data attributes on each part, or from
 * the optional stylesheet (`styles.css`).
 */
export function RadialMenu({
  dialIcon,
  closeIcon,
  classNames = {},
  ...options
}: RadialMenuProps) {
  const { isOpen, entries, rootProps, dialProps, backdropProps, menuProps } =
    useRadialMenu(options);
  return (
    <div {...rootProps}>
      <style>{RADIAL_KEYFRAMES}</style>
      <button {...dialProps} className={classNames.dial}>
        {isOpen ? (closeIcon ?? dialIcon) : dialIcon}
      </button>
      {isOpen && entries.length > 0 ? (
        <>
          <div {...backdropProps} className={classNames.backdrop} />
          <div {...menuProps}>
            {entries.map(({ key, item, label, buttonProps, labelProps }) => (
              <button key={key} {...buttonProps} className={classNames.item}>
                <span data-radial="chip" className={classNames.chip} style={CHIP}>
                  {item.icon}
                </span>
                <span {...labelProps} className={classNames.label}>
                  {label}
                </span>
              </button>
            ))}
          </div>
        </>
      ) : null}
    </div>
  );
}
