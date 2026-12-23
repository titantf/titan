// Where the one-merc stage's camera stands. Far enough back that the
// tallest class fits (and a Heavy's minigun or a Sniper's rifle in a narrow
// canvas), then one of two framings:
// - the loadout's: the camera a little over his middle, looking down a
//   touch, so his feet sit some way above the bottom of the canvas;
// - grounded: a level camera at the height that puts the front of his soles
//   (soleReach) on the bottom edge of the canvas. The stage stands every
//   merc with his soles on the floor (merc-build.ts), so a page that stands
//   the canvas on something (a podium block) has his feet on it, whatever
//   his class, pose, weapon or the canvas size. Not the front of a shadow:
//   that sat his feet a few pixels up, at the back of the block's top.
// Plain numbers, no three.js.

import type { Vec3 } from "./camera";

export interface MercFrameInput {
	/** The canvas's width over its height. */
	aspect: number;
	/** Vertical field of view, in degrees. */
	fov: number;
	/**
	 * Grounded framing: how far his soles reach toward the camera from the
	 * point under his hips (soleReach), in world units. Left out: the
	 * loadout's framing.
	 */
	ground?: { reach: number };
	/** The height the view holds: the tallest class with room over his hat. */
	height: number;
	/** How wide he reaches across (his weapon); 0 before he is in. */
	width: number;
}

export interface MercFrame {
	position: Vec3;
	target: Vec3;
}

/** How far a sole reaches past its toe bone, over his height. */
const SOLE_TIP = 0.05;

/**
 * How far his soles reach out from the point under his hips, whichever way
 * he turns: the farthest foot or toe bone across the floor, plus the bit of
 * sole past it. A grounded frame puts that far edge on the bottom of the
 * canvas, so the soles touch it. Null without foot bones.
 */
export function soleReach(
	feet: readonly Vec3[],
	height: number
): number | null {
	if (feet.length === 0) {
		return null;
	}
	let far = 0;
	for (const [x, , z] of feet) {
		far = Math.max(far, Math.hypot(x, z));
	}
	return far + height * SOLE_TIP;
}

/** Where his feet stand on the floor, for the shadow under them. */
export interface FloorSpot {
	/** The shadow's size, left to right and back to front. */
	across: number;
	deep: number;
	/** Its middle, from the point under his hips. */
	x: number;
	z: number;
}

/** How far the shadow goes past his feet in all, over his height: it fades
 * out toward its edge, so it has to be wider than the soles. */
const SHADOW_ROOM = 0.36;

/**
 * The spot under both his feet, in the space they are given in. A merc who
 * steps forward stands with one foot well in front of his hips; a shadow
 * under the hips leaves that foot in the air. Null without foot bones.
 */
export function floorSpot(
	feet: readonly Vec3[],
	height: number
): FloorSpot | null {
	if (feet.length === 0) {
		return null;
	}
	const xs = feet.map(([x]) => x);
	const zs = feet.map(([, , z]) => z);
	const [left, right] = [Math.min(...xs), Math.max(...xs)];
	const [back, front] = [Math.min(...zs), Math.max(...zs)];
	const room = height * SHADOW_ROOM;
	return {
		across: right - left + room,
		deep: front - back + room,
		x: (left + right) / 2,
		z: (back + front) / 2,
	};
}

export function mercFrame({
	aspect,
	fov,
	ground,
	height,
	width,
}: MercFrameInput): MercFrame {
	const tall = Math.tan((fov * Math.PI) / 360);
	let distance = (height * 0.62) / tall;
	if (width > 0 && aspect > 0) {
		// Wide enough for his weapon, with a little room either side.
		distance = Math.max(
			distance,
			(width * 0.5) / (tall * aspect) + width * 0.3
		);
	}
	if (!ground) {
		return {
			position: [0, height * 0.55, distance],
			target: [0, height * 0.5, 0],
		};
	}
	// Looking level, a floor point `reach` nearer than him shows `eye` below
	// the middle at that depth, which is the bottom edge when
	// eye = (distance - reach) * tan(fov / 2).
	const reach = Math.min(Math.max(ground.reach, 0), distance * 0.5);
	const eye = (distance - reach) * tall;
	return { position: [0, eye, distance], target: [0, eye, 0] };
}
