// A move or a resize of a board panel as the placement the layout keeps:
// the box is taken inside its parent, moved (kept inside the parent and,
// with the grid on, snapped to it) or resized by its edges, and written
// back anchored the way the panel already is.

import type { PlacementChange, ScreenRect } from "@hype/tf-hud";

import type { BoardPanel } from "./frames";
import type { Edges } from "./geometry";
import {
	clampStart,
	currentAnchors,
	movedRect,
	placeAt,
	resizedRect,
} from "./geometry";

/** The board's grid, in TF2's units: lines are drawn and boxes snap every 10. */
export const GRID_STEP = 10;

/** A panel's box inside its parent. */
export function localRect(panel: BoardPanel): ScreenRect {
	const { frame } = panel;
	return {
		left: frame.left - frame.parentLeft,
		tall: frame.tall,
		top: frame.top - frame.parentTop,
		wide: frame.wide,
	};
}

function anchorsOf(panel: BoardPanel) {
	return currentAnchors(panel.defaults, panel.style?.placement);
}

/** The panel moved by a delta in units, snapped to the step when it is over 1. */
export function movePlacement(
	panel: BoardPanel,
	dx: number,
	dy: number,
	step = 1
): PlacementChange {
	const { parent } = panel.frame;
	const moved = movedRect(localRect(panel), dx, dy, parent);
	const rect =
		step > 1
			? {
					...moved,
					left: clampStart(
						Math.round(moved.left / step) * step,
						moved.wide,
						parent.wide
					),
					top: clampStart(
						Math.round(moved.top / step) * step,
						moved.tall,
						parent.tall
					),
				}
			: moved;
	return placeAt(rect, parent, anchorsOf(panel));
}

/** The panel with some edges dragged by a delta in units. */
export function resizePlacement(
	panel: BoardPanel,
	edges: Edges,
	dx: number,
	dy: number,
	step = 1
): PlacementChange {
	const rect = resizedRect(localRect(panel), edges, dx, dy, step);
	return placeAt(rect, panel.frame.parent, anchorsOf(panel));
}

/** The edges a resize handle names, as "left top" in its data attribute. */
export function edgesOf(text: string): Edges {
	const words = new Set(text.split(" "));
	return {
		bottom: words.has("bottom"),
		left: words.has("left"),
		right: words.has("right"),
		top: words.has("top"),
	};
}

/** The eight handles of a picked panel, by the edges each drags. */
export const HANDLES = [
	"left top",
	"top",
	"right top",
	"right",
	"right bottom",
	"bottom",
	"left bottom",
	"left",
] as const;
