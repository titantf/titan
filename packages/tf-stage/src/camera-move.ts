// A move of the camera by hand as plain numbers: the one rule every button
// of the camera bar goes through (moveCamera), from a shot to the next.
// Swing round, step in or back, a lens, a slide across the picture and a
// lift up or down, in that order. No three.js, so it is tested as is.

import { clampLens, lensZoom, type Shot, type Vec3 } from "./camera";
import { shotAxes } from "./framing";

/** A move of the work camera by hand; what is left out stays. */
export interface FreeMove {
	/** Up (or down, below 0) in metres: the camera and its look point go
	 * up together, as a camera on a crane. */
	height?: number;
	/** Through this lens, as a vertical field of view in degrees; the camera
	 * steps in or back so what it looks at stays as big (withLens). */
	lens?: number;
	/** Puts the look point here; the camera keeps its side and distance. */
	lookAt?: Vec3;
	/** Round the look point: radians to the camera's right and up. */
	orbit?: readonly [number, number];
	/** Across the picture: shares of its height to the right and up. */
	pan?: readonly [number, number];
	/** Times closer: 2 halves the distance, 0.5 doubles it. */
	zoom?: number;
}

export const MIN_DISTANCE = 0.5;
export const MAX_DISTANCE = 120;
/** The nearest the camera comes to looking straight down or up, radians. */
export const POLE = 0.05;

const DEG = Math.PI / 180;

function clamp(value: number, low: number, high: number): number {
	return Math.min(high, Math.max(low, value));
}

/** The shot after `move`: the camera round its look point as three's
 * OrbitControls hold it (its side from +z, its tilt from straight up). */
export function moveShot(shot: Shot, move: FreeMove): Shot {
	const dx = shot.position[0] - shot.target[0];
	const dy = shot.position[1] - shot.target[1];
	const dz = shot.position[2] - shot.target[2];
	let radius = Math.hypot(dx, dy, dz);
	let theta = Math.atan2(dx, dz);
	let phi = radius > 0 ? Math.acos(clamp(dy / radius, -1, 1)) : Math.PI / 2;
	if (move.orbit) {
		theta += move.orbit[0];
		phi = clamp(phi - move.orbit[1], POLE, Math.PI - POLE);
	}
	// A lens is a zoom by its own share, so the subject keeps its size.
	const lensStep = move.lens === undefined ? 1 : lensZoom(shot.fov, move.lens);
	const zoom = (move.zoom && move.zoom > 0 ? move.zoom : 1) * lensStep;
	if (zoom !== 1) {
		radius = clamp(radius / zoom, MIN_DISTANCE, MAX_DISTANCE);
	}
	const fov = move.lens === undefined ? shot.fov : clampLens(move.lens);
	const around: Vec3 = [
		radius * Math.sin(phi) * Math.sin(theta),
		radius * Math.cos(phi),
		radius * Math.sin(phi) * Math.cos(theta),
	];
	const [x, y, z] = move.lookAt ?? shot.target;
	const target: [number, number, number] = [x, y, z];
	if (move.pan) {
		const { right, up } = shotAxes({
			fov,
			position: [
				target[0] + around[0],
				target[1] + around[1],
				target[2] + around[2],
			],
			target,
		});
		const tall = 2 * radius * Math.tan((fov * DEG) / 2);
		for (const axis of [0, 1, 2] as const) {
			target[axis] +=
				right[axis] * move.pan[0] * tall + up[axis] * move.pan[1] * tall;
		}
	}
	if (move.height) {
		target[1] += move.height;
	}
	return {
		fov,
		position: [
			target[0] + around[0],
			target[1] + around[1],
			target[2] + around[2],
		],
		target,
	};
}
