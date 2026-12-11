// TF2's proportional HUD space: 480 units tall, 480 x aspect ratio wide
// (853.33 on 16:9). A position is an offset from the start edge, the centre
// ("c" prefix) or the end edge ("r" prefix), always to the element's
// top left corner, the way vgui's Panel::ComputePos reads xpos and ypos.

export const GRID_HEIGHT = 480;

export const AXIS_ALIGNS = ["start", "center", "end"] as const;
export type AxisAlign = (typeof AXIS_ALIGNS)[number];

export interface AxisPos {
	align: AxisAlign;
	/** Whole units; vgui reads positions with atoi. */
	offset: number;
}

export interface Placement {
	tall: number;
	wide: number;
	x: AxisPos;
	y: AxisPos;
}

/** A box in absolute units from the top left of the screen. */
export interface ScreenRect {
	left: number;
	tall: number;
	top: number;
	wide: number;
}

export function screenWidth(ratio: number): number {
	return GRID_HEIGHT * ratio;
}

const PREFIX: Record<AxisAlign, string> = { center: "c", end: "r", start: "" };
const ALIGN_OF_PREFIX: Record<string, AxisAlign> = {
	"": "start",
	c: "center",
	r: "end",
};

/** The xpos or ypos string for a position: "12", "c-50" or "r95". */
export function formatPos(pos: AxisPos): string {
	return `${PREFIX[pos.align]}${pos.offset}`;
}

const POS_PATTERN =
	/^\s*(?<edge>[rRcC]?)(?<scaled>[sS]?)\s*(?<number>-?\d*\.?\d+)?(?<terms>(?:\s*[+-]\s*\d*\.?\d+)*)\s*$/u;
const TERM_PATTERN = /(?<sign>[+-])\s*(?<number>\d*\.?\d+)/gu;
const PLAIN_POS_PATTERN = /^\s*(?<edge>[rRcC]?)(?<number>-?\d+)\s*$/u;

/** The sum of trailing "+12-3" terms, as in "c-34+273" or "rs1-18". */
function sumTerms(text: string): number {
	let sum = 0;
	for (const [, sign, number = "0"] of text.matchAll(TERM_PATTERN)) {
		sum += (sign === "-" ? -1 : 1) * Number.parseFloat(number);
	}
	return sum;
}

/**
 * Reads an xpos or ypos value the way vgui does, including the size scaled
 * forms "cs-0.5" and "rs1.0" and trailing terms like "c-34+273" or
 * "rs1-18". Returns the absolute start coordinate.
 */
export function resolvePos(text: string, size: number, extent: number): number {
	const match = POS_PATTERN.exec(text);
	if (!match) {
		throw new Error(`Not a position: ${text}`);
	}
	const [, edge = "", scaled = "", number = "0", terms = ""] = match;
	const value = scaled
		? Number.parseFloat(number) * size
		: Number.parseInt(number, 10);
	const extra = sumTerms(terms);
	switch (edge.toLowerCase()) {
		case "r":
			return extent - value + extra;
		case "c":
			return extent / 2 + value + extra;
		default:
			return value + extra;
	}
}

/** Reads a plain position ("12", "c-50", "r95") back into an AxisPos. */
export function parsePos(text: string): AxisPos | undefined {
	const match = PLAIN_POS_PATTERN.exec(text);
	if (!match) {
		return;
	}
	const [, edge = "", number = "0"] = match;
	return {
		align: ALIGN_OF_PREFIX[edge.toLowerCase()] ?? "start",
		offset: Number.parseInt(number, 10),
	};
}

const SIZE_PATTERN = /^\s*(?<kind>[fFpPoO]?)\s*(?<number>-?\d*\.?\d+)\s*$/u;

/**
 * Reads a wide or tall value: a number, "f<n>" (the full extent less n),
 * "p<fraction>" of this axis, or "o<fraction>" of the other axis.
 */
export function resolveSize(
	text: string,
	extent: number,
	otherExtent: number
): number {
	const match = SIZE_PATTERN.exec(text);
	if (!match) {
		throw new Error(`Not a size: ${text}`);
	}
	const [, kind = "", number = "0"] = match;
	const value = Number.parseFloat(number);
	switch (kind.toLowerCase()) {
		case "f":
			return extent - value;
		case "p":
			return extent * value;
		case "o":
			return otherExtent * value;
		default:
			return Math.trunc(value);
	}
}

/** The absolute start coordinate of a position on an axis of this extent. */
export function toAbsolute(pos: AxisPos, extent: number): number {
	switch (pos.align) {
		case "end":
			return extent - pos.offset;
		case "center":
			return extent / 2 + pos.offset;
		default:
			return pos.offset;
	}
}

/** The position, anchored as asked, that puts the start edge at `start`. */
export function fromAbsolute(
	start: number,
	align: AxisAlign,
	extent: number
): AxisPos {
	const origin = toAbsolute({ align, offset: 0 }, extent);
	const offset = align === "end" ? origin - start : start - origin;
	return { align, offset: Math.round(offset) };
}

export function toScreenRect(placement: Placement, ratio: number): ScreenRect {
	return {
		left: toAbsolute(placement.x, screenWidth(ratio)),
		tall: placement.tall,
		top: toAbsolute(placement.y, GRID_HEIGHT),
		wide: placement.wide,
	};
}

/** The anchor a builder picks for a point: near an edge sticks to that edge. */
export function nearestAlign(fraction: number): AxisAlign {
	if (fraction < 1 / 3) {
		return "start";
	}
	return fraction > 2 / 3 ? "end" : "center";
}

/**
 * Moves an element so its centre sits at a percent of the screen, the way the
 * builder canvas drags it; each axis keeps the anchor it is given.
 */
export function placeAtPercent(
	center: { x: number; y: number },
	size: { tall: number; wide: number },
	align: { x: AxisAlign; y: AxisAlign },
	ratio: number
): Placement {
	const width = screenWidth(ratio);
	const left = (center.x / 100) * width - size.wide / 2;
	const top = (center.y / 100) * GRID_HEIGHT - size.tall / 2;
	return {
		tall: size.tall,
		wide: size.wide,
		x: fromAbsolute(left, align.x, width),
		y: fromAbsolute(top, align.y, GRID_HEIGHT),
	};
}

/** The centre of an element as a percent of the screen, for the canvas. */
export function percentCenter(
	placement: Placement,
	ratio: number
): { x: number; y: number } {
	const rect = toScreenRect(placement, ratio);
	return {
		x: ((rect.left + rect.wide / 2) / screenWidth(ratio)) * 100,
		y: ((rect.top + rect.tall / 2) / GRID_HEIGHT) * 100,
	};
}
