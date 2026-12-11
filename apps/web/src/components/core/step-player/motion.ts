/*
 * Step player: the motion maths, with no React in it so it can be tested.
 *
 * Adapted from the Step Player block by Bencho
 * (https://bencho.dev/blocks/step-player), published under the MIT licence.
 * The feel is theirs and is kept as published: every dot is a pill with two
 * edges, the current step is the dot whose slot is wide, a change of step
 * eases every edge to its new slot, and a small wave runs through the dots
 * the bar crossed, the landing bar answering last.
 *
 * What changed for this site: the owner of the carousel holds the step and
 * the play state (the slides and the dots must agree), two steps are allowed,
 * the row wraps around, and there is a small size for cards.
 */

export const MIN_STEPS = 2;
export const MAX_STEPS = 8;

/** One frame at sixty a second, the unit the spring is tuned in. */
export const FRAME_MS = 1000 / 60;
/** The slide from one step to the next. */
export const MOVE_MS = 520;
/** The wave: when it starts after the move does. */
export const LEAD_MS = 60;
/** The wave: how long one dot takes to stand up and settle. */
export const RISE_MS = 300;

export type StepSize = "md" | "sm";

/** A dot, the bar it becomes, the air between them, the pill's inset. */
export interface Metrics {
	bar: number;
	dot: number;
	gap: number;
	pad: number;
}

export const METRICS: Record<StepSize, Metrics> = {
	md: { bar: 36, dot: 8, gap: 8, pad: 14 },
	sm: { bar: 26, dot: 6, gap: 6, pad: 9 },
};

export const clamp = (value: number, low: number, high: number) =>
	Math.min(high, Math.max(low, value));
export const mix = (from: number, to: number, t: number) =>
	from + (to - from) * t;
/** Out, not in-out: the bar leaves at speed and slows on arrival. */
export const easeOut = (u: number) => 1 - (1 - u) ** 3;

/** How many dots a player draws for `steps` slides. */
export function clampSteps(steps: number): number {
	return clamp(Math.round(steps), MIN_STEPS, MAX_STEPS);
}

/** The step after `at`, or null when the row ends there and does not loop. */
export function nextStep(
	at: number,
	count: number,
	loop: boolean
): number | null {
	if (count < 2) {
		return null;
	}
	if (at < count - 1) {
		return at + 1;
	}
	return loop ? 0 : null;
}

/** The step before `at`, or null at the start of a row that does not loop. */
export function previousStep(
	at: number,
	count: number,
	loop: boolean
): number | null {
	if (count < 2) {
		return null;
	}
	if (at > 0) {
		return at - 1;
	}
	return loop ? count - 1 : null;
}

export type Slot = readonly [left: number, right: number];

/** Where each dot's two edges belong when `at` is the current step. */
export function layout(m: Metrics, count: number, at: number): Slot[] {
	const out: Slot[] = [];
	let x = 0;
	for (let i = 0; i < count; i += 1) {
		const width = i === at ? m.bar : m.dot;
		out.push([x, x + width]);
		x += width + m.gap;
	}
	return out;
}

/** Width of the whole row: one bar, the other dots, the gaps. */
export function trackWidth(m: Metrics, count: number): number {
	return m.bar + (count - 1) * (m.dot + m.gap);
}

/**
 * The wake, from the knob (0..1). `amp` is how far a dot stands up, `reach`
 * how many crossed dots back from the landing still answer, `self` the landing
 * bar's share (positive lifts, negative squashes).
 */
export function wakeOf(w: number) {
	return {
		amp: mix(0.26, 0.34, w),
		reach: 1 + Math.round(w * 7),
		self: mix(-0.7, 0.3, w),
		stagger: mix(70, 55, w),
	};
}

export type Wake = ReturnType<typeof wakeOf>;

interface Tween {
	from: number;
	t0: number;
	to: number;
}

export interface Edge {
	tw?: Tween;
	v: number;
	x: number;
}

export interface Dot {
	ink: number;
	l: Edge;
	r: Edge;
}

/** The wave running through the row, and where it came from. */
export interface Wave {
	from: number;
	origin: number;
	t0: number;
}

/** Dots at rest for `at`: visited ones full of ink, the rest empty. */
export function makeDots(m: Metrics, count: number, at: number): Dot[] {
	return layout(m, count, at).map(([left, right], i) => ({
		ink: i < at ? 1 : 0,
		l: { v: 0, x: left },
		r: { v: 0, x: right },
	}));
}

/**
 * Changing step: every edge gets one timed move to its new place, and the
 * wave starts from where the bar left.
 */
export function startMove(
	dots: Dot[],
	m: Metrics,
	from: number,
	to: number,
	now: number
): Wave {
	const will = layout(m, dots.length, to);
	for (const [i, dot] of dots.entries()) {
		const slot = will[i];
		if (slot) {
			dot.l.tw = { from: dot.l.x, t0: now, to: slot[0] };
			dot.r.tw = { from: dot.r.x, t0: now, to: slot[1] };
		}
	}
	return { from, origin: to, t0: now };
}

/* A spring for the edge with no timed move to follow (the count changed). */
const SPRING_K = 0.16;
const SPRING_D = 1 - 2 * Math.sqrt(SPRING_K);
const AT_REST = 0.02;

/** Moves one edge a frame on. True while it still has somewhere to go. */
function settleEdge(
	edge: Edge,
	target: number,
	dt: number,
	now: number,
	still: boolean
): boolean {
	if (still) {
		edge.x = target;
		edge.v = 0;
		edge.tw = undefined;
		return false;
	}
	if (edge.tw) {
		const u = clamp((now - edge.tw.t0) / MOVE_MS, 0, 1);
		edge.x = mix(edge.tw.from, edge.tw.to, easeOut(u));
		if (u >= 1) {
			edge.tw = undefined;
		}
		return true;
	}
	edge.v += (target - edge.x) * SPRING_K * dt;
	edge.v *= SPRING_D ** dt;
	edge.x += edge.v * dt;
	if (Math.abs(target - edge.x) < AT_REST && Math.abs(edge.v) < AT_REST) {
		edge.x = target;
		edge.v = 0;
		return false;
	}
	return true;
}

/** Ink a dot should hold: visited is full, the current one is the fill. */
export function inkTarget(i: number, at: number, progress: number): number {
	if (i < at) {
		return 1;
	}
	return i === at ? progress : 0;
}

/**
 * One frame for the whole row. `dt` is in frames (sixtieths of a second),
 * `now` the frame's timestamp. True while anything is still moving. Ink is
 * eased toward its target, so a wrap to the first step drains the row
 * instead of blinking it.
 */
export function settleFrame(
	dots: Dot[],
	m: Metrics,
	at: number,
	progress: number,
	dt: number,
	now: number,
	still: boolean
): boolean {
	const slots = layout(m, dots.length, at);
	let busy = false;
	for (const [i, dot] of dots.entries()) {
		const [left, right] = slots[i] ?? [0, 0];
		const leftBusy = settleEdge(dot.l, left, dt, now, still);
		const rightBusy = settleEdge(dot.r, right, dt, now, still);
		const want = inkTarget(i, at, progress);
		const next = still
			? want
			: dot.ink + (want - dot.ink) * Math.min(1, 0.22 * dt);
		dot.ink = Math.abs(want - next) < 0.002 ? want : next;
		if (leftBusy || rightBusy || dot.ink !== want) {
			busy = true;
		}
	}
	return busy;
}

/** True while the wave still has a dot to lift. */
export function waveAlive(wave: Wave, wake: Wake, now: number): boolean {
	return now - wave.t0 < LEAD_MS + (wake.reach + 1) * wake.stagger + RISE_MS;
}

/** When dot `i` answers the wave, in ms after it starts, and how strongly. */
function waveTurn(
	wave: Wave,
	wake: Wake,
	i: number
): { delay: number; share: number } | null {
	const span = Math.abs(wave.origin - wave.from);
	if (i === wave.origin) {
		return {
			delay: Math.min(span, wake.reach) * wake.stagger,
			share: wake.self,
		};
	}
	const low = Math.min(wave.from, wave.origin);
	const high = Math.max(wave.from, wave.origin);
	if (i < low || i > high) {
		return null;
	}
	// Its place in the crossing, and whether it is near enough the landing.
	const crossed = Math.abs(i - wave.from);
	if (span - crossed > wake.reach) {
		return null;
	}
	const skipped = Math.max(0, span - wake.reach);
	return { delay: (crossed - skipped) * wake.stagger, share: 1 };
}

/**
 * How tall dot `i` stands this frame (a scale on its height, 1 at rest): only
 * the dots the bar crossed, in the order it crossed them.
 */
export function waveScale(
	wave: Wave | null,
	wake: Wake,
	i: number,
	now: number
): number {
	if (!wave) {
		return 1;
	}
	const turn = waveTurn(wave, wake, i);
	if (!turn) {
		return 1;
	}
	const u = (now - wave.t0 - LEAD_MS - turn.delay) / RISE_MS;
	if (u <= 0 || u >= 1) {
		return 1;
	}
	return 1 + Math.sin(Math.PI * u) * wake.amp * turn.share;
}

/**
 * Width of the ink in a dot `width` wide: never narrower than a dot, so a
 * fill starting is a dot of ink and not a sliver.
 */
export function inkWidth(m: Metrics, width: number, ink: number): number {
	if (ink <= 0.001) {
		return 0;
	}
	return Math.max(Math.min(m.dot, width), width * ink);
}
