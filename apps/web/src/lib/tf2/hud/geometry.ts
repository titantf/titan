// Where a panel sits on the board: TF2's default xpos, ypos, wide and tall,
// or the layout's own placement, resolved against the panel's parent for the
// chosen ratio with the engine's coordinate maths. Also the other way: a
// moved or resized box back into a placement anchored as a HUD author would.

import type {
	AxisAlign,
	AxisPos,
	ElementDef,
	PlacementChange,
	ScreenDef,
	ScreenRect,
} from "@hype/tf-hud";
import {
	formatPos,
	fromAbsolute,
	GRID_HEIGHT,
	nearestAlign,
	parsePos,
	resolvePos,
	resolveSize,
	screenWidth,
	toAbsolute,
} from "@hype/tf-hud";
import type { PanelDefaults } from "@hype/tf-hud/server";

export interface Extent {
	tall: number;
	wide: number;
}

/** A size TF2 leaves out takes the parent's full extent, as vgui panels do. */
const MISSING_SIZE = "f0";
const MISSING_POS = "0";

function readSize(text: string | undefined, extent: number, other: number) {
	try {
		return Math.max(0, resolveSize(text ?? MISSING_SIZE, extent, other));
	} catch {
		return 0;
	}
}

function readPos(text: string | undefined, size: number, extent: number) {
	try {
		return resolvePos(text ?? MISSING_POS, size, extent);
	} catch {
		return 0;
	}
}

/** A panel's box inside its parent, in 480 units. */
export function panelRect(
	defaults: PanelDefaults | undefined,
	placement: PlacementChange | undefined,
	parent: Extent
): ScreenRect {
	const wide =
		placement?.wide ?? readSize(defaults?.wide, parent.wide, parent.tall);
	const tall =
		placement?.tall ?? readSize(defaults?.tall, parent.tall, parent.wide);
	const left = placement?.x
		? toAbsolute(placement.x, parent.wide)
		: readPos(defaults?.xpos, wide, parent.wide);
	const top = placement?.y
		? toAbsolute(placement.y, parent.tall)
		: readPos(defaults?.ypos, tall, parent.tall);
	return { left, tall, top, wide };
}

export function screenExtent(ratio: number): Extent {
	return { tall: GRID_HEIGHT, wide: screenWidth(ratio) };
}

function samePath(a: readonly string[], b: readonly string[]): boolean {
	return (
		a.length === b.length &&
		a.every((key, index) => key.toLowerCase() === b[index]?.toLowerCase())
	);
}

/**
 * The element a nested element sits in: the main menu's buttons are inside
 * its top bar, so their xpos counts from the bar.
 */
export function parentElement(
	screen: ScreenDef,
	def: ElementDef
): ElementDef | undefined {
	if (def.panel.length < 2) {
		return;
	}
	const path = def.panel.slice(0, -1);
	return screen.elements.find(
		(entry) => entry.file === def.file && samePath(entry.panel, path)
	);
}

/** An element's box on the screen and the parent box it is read against. */
export interface Frame extends ScreenRect {
	parent: Extent;
	/** Where the parent starts on the screen. */
	parentLeft: number;
	parentTop: number;
}

export type PanelLookup = (def: ElementDef) => {
	defaults: PanelDefaults | undefined;
	placement: PlacementChange | undefined;
};

export function elementFrame(
	screen: ScreenDef,
	def: ElementDef,
	ratio: number,
	lookup: PanelLookup
): Frame {
	const parentDef = parentElement(screen, def);
	const outer = parentDef
		? elementFrame(screen, parentDef, ratio, lookup)
		: { left: 0, top: 0, ...screenExtent(ratio) };
	const parent = { tall: outer.tall, wide: outer.wide };
	const { defaults, placement } = lookup(def);
	const rect = panelRect(defaults, placement, parent);
	return {
		left: outer.left + rect.left,
		parent,
		parentLeft: outer.left,
		parentTop: outer.top,
		tall: rect.tall,
		top: outer.top + rect.top,
		wide: rect.wide,
	};
}

/** Keeps a start edge so the box stays inside its parent where it can. */
export function clampStart(start: number, size: number, extent: number) {
	const low = Math.min(0, extent - size);
	const high = Math.max(0, extent - size);
	return Math.round(Math.min(high, Math.max(low, start)));
}

function snapped(value: number, step: number): number {
	return step > 1 ? Math.round(value / step) * step : Math.round(value);
}

/** The anchors a placement keeps; undefined picks the nearest edge. */
export interface Anchors {
	x?: AxisAlign;
	y?: AxisAlign;
}

function anchored(
	start: number,
	size: number,
	extent: number,
	align: AxisAlign | undefined,
	step: number
): AxisPos {
	const centre = extent > 0 ? (start + size / 2) / extent : 0;
	const pos = fromAbsolute(start, align ?? nearestAlign(centre), extent);
	return { align: pos.align, offset: snapped(pos.offset, step) };
}

/** The placement of a box at its left and top inside its parent. */
export function placeAt(
	rect: ScreenRect,
	parent: Extent,
	anchors: Anchors = {},
	step = 1
): PlacementChange {
	return {
		tall: Math.max(0, Math.round(rect.tall)),
		wide: Math.max(0, Math.round(rect.wide)),
		x: anchored(rect.left, rect.wide, parent.wide, anchors.x, step),
		y: anchored(rect.top, rect.tall, parent.tall, anchors.y, step),
	};
}

/** A box moved by a delta, kept inside its parent. */
export function movedRect(
	rect: ScreenRect,
	dx: number,
	dy: number,
	parent: Extent
): ScreenRect {
	return {
		...rect,
		left: clampStart(rect.left + dx, rect.wide, parent.wide),
		top: clampStart(rect.top + dy, rect.tall, parent.tall),
	};
}

/** Which edges a resize handle drags. */
export interface Edges {
	bottom?: boolean;
	left?: boolean;
	right?: boolean;
	top?: boolean;
}

const MIN_SIZE = 2;

/** A box with the given edges dragged by a delta, never smaller than 2. */
export function resizedRect(
	rect: ScreenRect,
	edges: Edges,
	dx: number,
	dy: number,
	step = 1
): ScreenRect {
	let { left, top, wide, tall } = rect;
	if (edges.left) {
		const moved = Math.min(snapped(left + dx, step), left + wide - MIN_SIZE);
		wide += left - moved;
		left = moved;
	}
	if (edges.right) {
		wide = Math.max(MIN_SIZE, snapped(wide + dx, step));
	}
	if (edges.top) {
		const moved = Math.min(snapped(top + dy, step), top + tall - MIN_SIZE);
		tall += top - moved;
		top = moved;
	}
	if (edges.bottom) {
		tall = Math.max(MIN_SIZE, snapped(tall + dy, step));
	}
	return { left, tall, top, wide };
}

/** The anchors a panel already has: its own, or its default's. */
export function currentAnchors(
	defaults: PanelDefaults | undefined,
	placement: PlacementChange | undefined
): Anchors {
	const x = placement?.x?.align ?? parsePos(defaults?.xpos ?? "")?.align;
	const y = placement?.y?.align ?? parsePos(defaults?.ypos ?? "")?.align;
	return { ...(x ? { x } : {}), ...(y ? { y } : {}) };
}

export interface PlacementText {
	tall: string;
	wide: string;
	xpos: string;
	ypos: string;
}

/** The four keys as the .res file will hold them. */
export function placementText(
	defaults: PanelDefaults | undefined,
	placement: PlacementChange | undefined
): PlacementText {
	return {
		tall: placement?.tall?.toString() ?? defaults?.tall ?? MISSING_SIZE,
		wide: placement?.wide?.toString() ?? defaults?.wide ?? MISSING_SIZE,
		xpos: placement?.x ? formatPos(placement.x) : (defaults?.xpos ?? "0"),
		ypos: placement?.y ? formatPos(placement.y) : (defaults?.ypos ?? "0"),
	};
}

export type PlacementKey = keyof PlacementText;

/**
 * A typed xpos, ypos, wide or tall as a placement change, or the reason it
 * cannot be one. Positions are TF2's plain forms ("12", "c-100", "r50");
 * sizes may also be "f0", "p0.5" or "o1", read against the parent.
 */
export function parsePlacement(
	key: PlacementKey,
	text: string,
	parent: Extent
): PlacementChange | string {
	if (key === "xpos" || key === "ypos") {
		const pos = parsePos(text);
		if (!pos) {
			return "Use a whole number, c-100 or r50";
		}
		return key === "xpos" ? { x: pos } : { y: pos };
	}
	const extent = key === "wide" ? parent.wide : parent.tall;
	const other = key === "wide" ? parent.tall : parent.wide;
	let size: number;
	try {
		size = Math.round(resolveSize(text, extent, other));
	} catch {
		return "Use a whole number, f0, p0.5 or o1";
	}
	if (size < 0) {
		return "A size cannot be below 0";
	}
	return key === "wide" ? { wide: size } : { tall: size };
}
