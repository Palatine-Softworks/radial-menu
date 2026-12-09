import type { RadialConfig } from "./layout.js";

/** Where the dial sits on the screen. */
export type RadialPlacement =
  | "bottom-right"
  | "bottom-left"
  | "bottom"
  | "top-right"
  | "top-left"
  | "top"
  | "center";

export type RadialPlacementConfig = Pick<RadialConfig, "ringStart" | "ringEnd" | "dialEdge">;

/**
 * The arc each placement opens into: the free quarter for a corner, the free half for an edge, the
 * full circle for the centre. In a corner the last entry always sits straight above or below the
 * dial, where a sub-ring has the most room, so put your biggest parent last.
 */
export const PLACEMENT_CONFIG: Readonly<Record<RadialPlacement, RadialPlacementConfig>> = {
  "bottom-right": { ringStart: 180, ringEnd: 90, dialEdge: "bottom" },
  "bottom-left": { ringStart: 0, ringEnd: 90, dialEdge: "bottom" },
  bottom: { ringStart: 180, ringEnd: 0, dialEdge: "bottom" },
  "top-right": { ringStart: 180, ringEnd: 270, dialEdge: "top" },
  "top-left": { ringStart: 0, ringEnd: -90, dialEdge: "top" },
  top: { ringStart: 180, ringEnd: 360, dialEdge: "top" },
  center: { ringStart: 90, ringEnd: -270, dialEdge: "none" },
};

export interface RadialAnchor {
  readonly top?: string;
  readonly right?: string;
  readonly bottom?: string;
  readonly left?: string;
}

const edge = (side: "top" | "right" | "bottom" | "left") =>
  `calc(env(safe-area-inset-${side}, 0px) + 1rem)`;

/** CSS lengths for the dial's fixed position: 1rem in from the safe area, or centred. */
export function placementAnchor(placement: RadialPlacement, dialSize: number): RadialAnchor {
  const centred = `calc(50% - ${dialSize / 2}rem)`;
  switch (placement) {
    case "bottom-right":
      return { right: edge("right"), bottom: edge("bottom") };
    case "bottom-left":
      return { left: edge("left"), bottom: edge("bottom") };
    case "bottom":
      return { left: centred, bottom: edge("bottom") };
    case "top-right":
      return { right: edge("right"), top: edge("top") };
    case "top-left":
      return { left: edge("left"), top: edge("top") };
    case "top":
      return { left: centred, top: edge("top") };
    case "center":
      return { left: centred, top: centred };
  }
}
