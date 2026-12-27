// The whole-figure framing of the worn look viewer (engine.ts). The figure
// turns around its own upright axis (a drag, the sway, the spin), so the
// camera is fitted to what the figure sweeps through in a full turn, not to
// how it stands at one angle: a Minigun, a rocket launcher or a tall hat that
// points away from the camera at rest still fits when it swings round.

import {
	type Group,
	type Object3D,
	type PerspectiveCamera,
	Vector3,
} from "three";
import { effectRoom } from "./effect-room";
import { isMesh } from "./engine-materials";
import { type AttachedEffect, FEET, HEAD } from "./look";

/** Room around the turning figure, as a share of the picture (10%). */
const FIT_MARGIN = 1.1;
/** Moments of an animated clip that the framing measures. */
const CLIP_SAMPLES = 6;
/** Lower than this share of its width, a figure is only its edge from the
 * side: the Control Point pet. */
const FLAT = 0.2;
/** How far the camera looks down on a flat figure, in radians (30 degrees). */
const LOOK_DOWN = Math.PI / 6;

/**
 * What the turning figure sweeps through: a solid around the turn axis.
 * `reach` is the furthest any point gets from the axis; `rise` is, per
 * point, its distance from the axis plus its height off the middle divided
 * by the vertical view, so the nearest a point can come to the camera with
 * its height is covered (see fitDistance).
 */
export interface Sweep {
	/** Middle height of the figure: where the camera looks. */
	centerY: number;
	/** Every measured point: distance from the axis and height. */
	points: { r: number; y: number }[];
	/** Furthest any point gets from the turn axis. */
	reach: number;
	/** How far the camera looks down on it, in radians; level without it. */
	tilt?: number;
}

/**
 * How far back the camera stands so the figure stays inside the picture at
 * every angle of its turn. The camera looks level at the middle of the
 * figure along the view axis. A point at distance r from the axis comes as
 * close as `distance - r`, so its height off the middle needs
 * `distance >= r + |y - centerY| / tan(vertical / 2)`; sideways it is widest
 * on the line that grazes its circle, which needs
 * `distance >= reach * sqrt(1 + 1 / tan(horizontal / 2)^2)`.
 * With a `tilt` the camera looks down at that middle: a point's height and its
 * distance from the axis then both count for how near and how high it comes.
 * `fovDegrees` is the camera's vertical field of view; `aspect` is width
 * over height.
 */
export function fitDistance(
	sweep: Sweep,
	fovDegrees: number,
	aspect: number
): number {
	const tanV = Math.tan(((fovDegrees / 2) * Math.PI) / 180) / FIT_MARGIN;
	const tanH = tanV * aspect;
	const cos = Math.cos(sweep.tilt ?? 0);
	const sin = Math.sin(sweep.tilt ?? 0);
	const wide = sweep.reach * Math.sqrt(1 + 1 / (tanH * tanH));
	let distance = wide;
	for (const { r, y } of sweep.points) {
		const off = Math.abs(y - sweep.centerY);
		distance = Math.max(
			distance,
			wide + off * sin,
			r * cos + off * sin + (off * cos + r * sin) / tanV
		);
	}
	return distance;
}

/** Drawn: neither it nor a parent is hidden (bodygroups hide a parent). */
function isShown(o: Object3D): boolean {
	for (let at: Object3D | null = o; at; at = at.parent) {
		if (!at.visible) {
			return false;
		}
	}
	return true;
}

/**
 * Measures the figure (class model, weapon, hats, cosmetics) as posed at a
 * few moments of its clip, around the group's turn axis. For each height
 * band only the point furthest from the axis matters, so the points are
 * kept per centimetre of height. `room` is what a worn effect needs above it
 * (effect-room.ts), 0 without one.
 */
export function measureSweep(
	group: Group,
	moveTo: (time: number) => void,
	duration: number,
	room: number
): Sweep | null {
	const bands = new Map<number, number>();
	const v = new Vector3();
	let minY = Number.POSITIVE_INFINITY;
	let maxY = Number.NEGATIVE_INFINITY;
	const times =
		duration > 0
			? Array.from(
					{ length: CLIP_SAMPLES },
					(_, i) => (duration * i) / CLIP_SAMPLES
				)
			: [0];
	for (const time of times) {
		moveTo(time);
		group.updateMatrixWorld(true);
		group.traverse((o) => {
			const positions = isMesh(o) ? o.geometry.getAttribute("position") : null;
			if (!(isMesh(o) && positions && isShown(o))) {
				return;
			}
			for (let i = 0; i < positions.count; i += 1) {
				// Skinned meshes give their posed position here.
				o.getVertexPosition(i, v).applyMatrix4(o.matrixWorld);
				group.worldToLocal(v);
				const band = Math.round(v.y * 100);
				const r = Math.hypot(v.x, v.z);
				if (r > (bands.get(band) ?? -1)) {
					bands.set(band, r);
				}
				minY = Math.min(minY, v.y);
				maxY = Math.max(maxY, v.y);
			}
		});
	}
	moveTo(0);
	group.updateMatrixWorld(true);
	if (bands.size === 0) {
		return null;
	}
	const points = [...bands].map(([band, r]) => ({ r, y: band / 100 }));
	const reach = Math.max(...points.map((p) => p.r));
	const flat = maxY - minY < FLAT * 2 * reach;
	if (room > 0) {
		maxY += room;
		points.push({ r: 0, y: maxY });
	}
	return {
		centerY: (minY + maxY) / 2,
		points,
		reach,
		...(flat ? { tilt: LOOK_DOWN } : {}),
	};
}

/**
 * What an effect at the feet fills, from the respawn effects' own particle
 * data: nine in ten stay below 2.2 m and within about 1 m of the player.
 */
const FEET_EFFECT = { height: 2.3, reach: 1 };

/** The sweep with room for an effect that stands around the figure. */
export function withFeetEffect(sweep: Sweep): Sweep {
	const points = [
		...sweep.points,
		{ r: FEET_EFFECT.reach, y: 0 },
		{ r: FEET_EFFECT.reach, y: FEET_EFFECT.height },
	];
	const heights = points.map((p) => p.y);
	return {
		centerY: (Math.min(...heights) + Math.max(...heights)) / 2,
		points,
		reach: Math.max(sweep.reach, FEET_EFFECT.reach),
	};
}

/** The sweep with room above the head, as a worn hat's effect has. */
function withHeadRoom(sweep: Sweep, room: number): Sweep {
	const heights = sweep.points.map((p) => p.y);
	const top = Math.max(...heights) + room;
	return {
		...sweep,
		centerY: (Math.min(...heights) + top) / 2,
		points: [...sweep.points, { r: 0, y: top }],
	};
}

/**
 * The sweep with the room its effects need: they can change while the figure
 * stays on screen, so this starts from the figure alone each time.
 */
export function withEffects(
	sweep: Sweep,
	effects: readonly AttachedEffect[] = []
): Sweep {
	const rooms = effects
		.filter((effect) => effect.attachment === HEAD)
		.map((effect) => effectRoom(effect.id));
	const headed =
		rooms.length > 0 ? withHeadRoom(sweep, Math.max(...rooms)) : sweep;
	return effects.some((effect) => effect.attachment === FEET)
		? withFeetEffect(headed)
		: headed;
}

/** Stands the camera back on the view axis, level with the figure's middle, or
 * above it to look down on a flat one. */
export function aimSweep(
	camera: PerspectiveCamera,
	group: Group,
	sweep: Sweep
): void {
	const axis = group.getWorldPosition(new Vector3());
	const centerY = axis.y + sweep.centerY;
	const distance = fitDistance(sweep, camera.fov, camera.aspect || 1);
	const tilt = sweep.tilt ?? 0;
	camera.position.set(
		axis.x,
		centerY + distance * Math.sin(tilt),
		axis.z + distance * Math.cos(tilt)
	);
	camera.lookAt(axis.x, centerY, axis.z);
	camera.far = Math.max(camera.far, distance + sweep.reach + 1);
	camera.updateProjectionMatrix();
}
