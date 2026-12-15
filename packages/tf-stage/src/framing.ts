// Keeps what matters in the frame: a shot slides sideways and up or down,
// as a camera on a dolly and a crane, just far enough that every point it
// must show sits inside the picture. Its distance, its angle and its lens
// stay, so a close-up stays a close-up. Plain numbers, no three.js.

import type { Shot, Vec3 } from "./camera";

const DEG = Math.PI / 180;
const UP: Vec3 = [0, 1, 0];

/** How far out from the middle a kept point may sit, as a share of half the
 * picture: 0.86 leaves a little room over the top of his head. */
export const FRAME_SAFE = 0.86;
/** Points nearer the camera than this (or behind it) are not framed. */
const NEAREST = 0.05;

const sub = (a: Vec3, b: Vec3): Vec3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const dot = (a: Vec3, b: Vec3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a: Vec3, b: Vec3): Vec3 => [
	a[1] * b[2] - a[2] * b[1],
	a[2] * b[0] - a[0] * b[2],
	a[0] * b[1] - a[1] * b[0],
];
const scale = (a: Vec3, k: number): Vec3 => [a[0] * k, a[1] * k, a[2] * k];
const unit = (a: Vec3): Vec3 => {
	const length = Math.hypot(...a);
	return length > 0 ? scale(a, 1 / length) : [0, 0, 0];
};

/** The camera's own axes: where it looks, its right and its up, as three's
 * lookAt makes them (the world's up kept up). */
export function shotAxes(shot: Shot): { forward: Vec3; right: Vec3; up: Vec3 } {
	const forward = unit(sub(shot.target, shot.position));
	let right = unit(cross(forward, UP));
	if (Math.hypot(...right) === 0) {
		// Straight down or up: any right will do.
		right = [1, 0, 0];
	}
	return { forward, right, up: cross(right, forward) };
}

/** The slide (in metres along the camera's right or up) that keeps every
 * point within `reach` of the middle. Each point gives a range the slide
 * must be in; the smallest slide in all of them wins. Where the ranges do
 * not meet, `tight` picks one. */
function slide(
	ranges: readonly (readonly [number, number])[],
	tight: (low: number, high: number) => number
): number {
	if (ranges.length === 0) {
		return 0;
	}
	const low = Math.max(...ranges.map((range) => range[0]));
	const high = Math.min(...ranges.map((range) => range[1]));
	if (low > high) {
		return tight(low, high);
	}
	return Math.min(high, Math.max(low, 0));
}

/**
 * The shot slid just enough that every point shows inside the frame (of
 * this aspect, width over height), at most `safe` of the way from the
 * middle to an edge. When the points are too far apart for the frame, the
 * highest one wins up and down (the top of his head stays in), the middle
 * of them side to side.
 */
export function keepInFrame(
	shot: Shot,
	points: readonly Vec3[],
	aspect: number,
	safe = FRAME_SAFE
): Shot {
	const { forward, right, up } = shotAxes(shot);
	const tall = Math.tan((shot.fov * DEG) / 2) * safe;
	const wide = tall * aspect;
	const across: [number, number][] = [];
	const upright: [number, number][] = [];
	for (const point of points) {
		const away = sub(point, shot.position);
		const depth = dot(away, forward);
		if (depth <= NEAREST) {
			continue;
		}
		const x = dot(away, right);
		const y = dot(away, up);
		across.push([x - depth * wide, x + depth * wide]);
		upright.push([y - depth * tall, y + depth * tall]);
	}
	const sideways = slide(across, (low, high) => (low + high) / 2);
	// The lower end is what keeps the highest point under the top edge.
	const lift = slide(upright, (low) => low);
	if (sideways === 0 && lift === 0) {
		return shot;
	}
	const move: Vec3 = [
		right[0] * sideways + up[0] * lift,
		right[1] * sideways + up[1] * lift,
		right[2] * sideways + up[2] * lift,
	];
	const along = (at: Vec3): Vec3 => [
		at[0] + move[0],
		at[1] + move[1],
		at[2] + move[2],
	];
	return {
		...shot,
		position: along(shot.position),
		target: along(shot.target),
	};
}

/** A move by hand that frames anew (a zoom, a lens, a swing round) and so
 * keeps the heads in; a slide or a lift goes where it is sent. */
export function reframes(move: {
	lens?: number;
	orbit?: readonly [number, number];
	zoom?: number;
}): boolean {
	return (
		move.lens !== undefined ||
		(move.zoom !== undefined && move.zoom !== 1) ||
		move.orbit !== undefined
	);
}
