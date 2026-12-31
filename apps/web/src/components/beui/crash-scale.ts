// From beUI's Crash with the paper plane (https://beui.dev/casino/crash/plane),
// MIT licence: ./LICENSE. The numbers behind ./crash-graph.tsx, without React:
// axes that grow with the flight, the curve and the ticks. Changed for titan:
// it draws in the pixels of its box, and the page says how fast it climbs.

/** The size of the drawing in pixels. */
export interface Box {
	height: number;
	width: number;
}

/** The labels sit right and below; on the left the parked plane's tail. */
export const PAD = { bottom: 26, left: 20, right: 46, top: 22 } as const;
// The axes start at 8 s and 2.2x, then grow so the plane stays near 82%
// across and 72% up. That keeps them continuous, and a curve that bends up
// never reaches the corner at the top left, where the page writes.
const X_MIN = 8;
const Y_MIN = 2.2;
const HEAD_X = 0.82;
const HEAD_Y = 0.72;
/** Enough that the bend looks smooth at any size. */
const STEPS = 48;
/** The plane eases off the ground in this many seconds. */
const TAKE_OFF = 0.6;
const STEEPEST = -70;
/** Keeps 0.8 / 0.2 from counting as 3. */
const TINY = 1e-9;

export interface Scale {
	/** Where 1x is. */
	base: number;
	/** Multipliers per second on a logarithmic scale. */
	rate: number;
	x: (seconds: number) => number;
	xMax: number;
	y: (multiplier: number) => number;
	yMax: number;
}

export const growthAt = (rate: number, seconds: number): number =>
	Math.exp(rate * seconds);

export const secondsTo = (rate: number, multiplier: number): number =>
	Math.log(Math.max(1, multiplier)) / rate;

const plotOf = ({ height, width }: Box) => ({
	height: height - PAD.top - PAD.bottom,
	width: width - PAD.left - PAD.right,
});

/** The axes `seconds` after the takeoff. */
export function scaleAt(box: Box, rate: number, seconds: number): Scale {
	const plot = plotOf(box);
	const xMax = Math.max(X_MIN, seconds / HEAD_X);
	const yMax = Math.max(Y_MIN, 1 + (growthAt(rate, seconds) - 1) / HEAD_Y);
	const base = box.height - PAD.bottom;
	return {
		base,
		rate,
		x: (at) => PAD.left + (at / xMax) * plot.width,
		xMax,
		y: (multiplier) => base - ((multiplier - 1) / (yMax - 1)) * plot.height,
		yMax,
	};
}

/** The curve between two moments, as an SVG path. */
export function curvePath(scale: Scale, from: number, to: number): string {
	const points = Array.from({ length: STEPS + 1 }, (_, step) => {
		const at = from + ((to - from) * step) / STEPS;
		const y = scale.y(growthAt(scale.rate, at));
		return `${scale.x(at).toFixed(2)},${y.toFixed(2)}`;
	});
	return `M${points.join("L")}`;
}

/** A tick step of 1, 2 or 5 times a power of ten, at least `min`. */
export function niceAtLeast(min: number): number {
	const power = 10 ** Math.floor(Math.log10(min));
	const unit = [1, 2, 5].find((one) => one * power >= min) ?? 10;
	// toPrecision drops float noise (0.30000000000000004): steps add up cleanly.
	return Number((unit * power).toPrecision(12));
}

/** 1x and round multiples of the step (50x, not 51x). */
export function multiplierTicks({ yMax }: Scale): number[] {
	const step = niceAtLeast((yMax - 1) / 4);
	const ticks = [1];
	for (
		let count = Math.ceil(1 / step + TINY);
		count * step <= yMax + TINY;
		count += 1
	) {
		// One too close to the ground would write over 1x.
		if (count * step - 1 >= step / 2) {
			ticks.push(Number((count * step).toFixed(6)));
		}
	}
	return ticks;
}

export function secondTicks({ xMax }: Scale): number[] {
	const step = niceAtLeast(xMax / 4);
	return Array.from({ length: Math.floor(xMax / step + TINY) }, (_, index) =>
		Number(((index + 1) * step).toFixed(6))
	);
}

/**
 * How the plane leans, in degrees: along the curve as it looks on the screen,
 * level on the ground, with a slight bob in the air unless it stays `still`.
 */
export function leanAt(
	box: Box,
	scale: Scale,
	seconds: number,
	still: boolean
): number {
	if (seconds <= 0) {
		return 0;
	}
	const plot = plotOf(box);
	const up =
		(plot.height / (scale.yMax - 1)) *
		scale.rate *
		growthAt(scale.rate, seconds);
	const slope = (Math.atan2(-up, plot.width / scale.xMax) * 180) / Math.PI;
	const lean = Math.max(STEEPEST, slope);
	return still
		? lean
		: lean * Math.min(1, seconds / TAKE_OFF) + Math.sin(seconds * 6) * 3;
}

/** Scenery that streams past, in a loop `span` long. */
export const wrap = (value: number, span: number): number =>
	((value % span) + span) % span;

/** How far the scenery has moved: faster and faster for 20 s, then steady. */
export const travelAt = (seconds: number): number =>
	30 * seconds +
	9 * Math.min(seconds, 20) ** 2 +
	360 * Math.max(0, seconds - 20);
