// The film's shots as data: each shot is a named angle, zoomed in or out,
// through a lens, or a camera placed by hand on one set. A hand camera is
// kept relative to the merc's mark, so it follows him when he is moved.
// No React here.

import {
	type CameraPreset,
	lensZoom,
	MAX_ZOOM,
	MIN_ZOOM,
	presetShot,
	type Shot,
} from "@hype/tf-stage";

import type { Mark } from "./sfm-mark";

type Vec3 = [number, number, number];

/** The named angles, in the order a shot offers them. */
export const ANGLES: readonly { id: CameraPreset; name: string }[] = [
	{ id: "three-quarter", name: "Three-quarter" },
	{ id: "close-up", name: "Close-up" },
	{ id: "wide", name: "Wide" },
	{ id: "low-hero", name: "Low hero" },
	{ id: "front", name: "Front" },
	{ id: "side", name: "Side" },
	{ id: "high", name: "From above" },
];

/** Lenses keep him the same size in the frame and change the look round
 * him: a wide lens stands close and stretches the set, a long one stands
 * back and flattens it. "own" is the angle's own lens. */
export const LENSES = [
	{ fov: 52, id: "wide", name: "Wide" },
	{ fov: 0, id: "own", name: "Normal" },
	{ fov: 15, id: "long", name: "Long" },
] as const;

export type LensId = (typeof LENSES)[number]["id"];

/** A camera put somewhere by hand on one set, from his mark. */
export interface HandCamera {
	fov: number;
	/** From his mark to the camera, metres. */
	from: Vec3;
	/** The set it was placed on; on another set the shot is its angle. */
	stand: string;
	/** From his mark to what the camera looks at, metres. */
	to: Vec3;
}

export interface ReelShot {
	angle: CameraPreset;
	hand: HandCamera | null;
	lens: LensId;
	/** Times as close as the shot stands: 2 halves the way to him. */
	zoom: number;
}

export const MAX_REEL = 5;
/** The zoom a shot opens at, and how far one press of + or - goes. */
export const ZOOM_STEP = 1.25;

export function freshShot(angle: CameraPreset): ReelShot {
	return { angle, hand: null, lens: "own", zoom: 1 };
}

export function angleName(id: CameraPreset): string {
	return ANGLES.find((angle) => angle.id === id)?.name ?? id;
}

/** The next angle a reel does not have yet, or the first one. */
export function nextShot(reel: readonly ReelShot[]): ReelShot {
	const unused = ANGLES.find(
		(angle) => !reel.some((shot) => shot.angle === angle.id)
	);
	return freshShot((unused ?? ANGLES[0]).id);
}

/** The hand camera that counts on this set, or null. */
export function handOn(shot: ReelShot, standId: string): HandCamera | null {
	return shot.hand?.stand === standId ? shot.hand : null;
}

/** "Close-up", or "Your camera" for one placed by hand on this set. */
export function shotLabel(shot: ReelShot, standId: string): string {
	return handOn(shot, standId) ? "Your camera" : angleName(shot.angle);
}

/** True while the shot is its angle as it opened. */
export function isPlainShot(shot: ReelShot, standId: string): boolean {
	return !handOn(shot, standId) && shot.zoom === 1 && shot.lens === "own";
}

export function clampZoom(zoom: number): number {
	return Math.round(Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, zoom)) * 100) / 100;
}

/** The field of view of each angle, read once off the engine's framing. */
const angleFov = (angle: CameraPreset) =>
	presetShot(angle, { center: [0, 0, 0], height: 1, width: 1 }, 16 / 9).fov;

/** The field of view a lens gives a shot: its own for a long or wide lens,
 * the angle's own for the normal one. */
export function lensFov(shot: ReelShot, lens: LensId): number {
	const own = LENSES.find((entry) => entry.id === lens)?.fov;
	return own ? own : angleFov(shot.angle);
}

const add = (a: readonly number[], b: readonly number[]): Vec3 => [
	a[0] + b[0],
	a[1] + b[1],
	a[2] + b[2],
];
const sub = (a: readonly number[], b: readonly number[]): Vec3 => [
	a[0] - b[0],
	a[1] - b[1],
	a[2] - b[2],
];
const round = (v: Vec3): Vec3 =>
	v.map((n) => Math.round(n * 1000) / 1000) as Vec3;

/** The camera key a shot makes at second `t`, with him on `mark`. */
export function shotKey(
	shot: ReelShot,
	standId: string,
	mark: Mark,
	t: number
) {
	const hand = handOn(shot, standId);
	// A hand camera keeps the lens it was put through (the stage's
	// moveCamera stepped it in or back); an angle steps in or back here,
	// by the stage's own lens rule, so he stays the same size.
	const ownFov = hand ? hand.fov : angleFov(shot.angle);
	const fov = hand ? hand.fov : lensFov(shot, shot.lens);
	const zoom = clampZoom(shot.zoom * lensZoom(ownFov, fov));
	const framing = hand
		? {
				position: round(add(mark.position, hand.from)),
				target: round(add(mark.position, hand.to)),
			}
		: { preset: shot.angle };
	return {
		ease: "smooth" as const,
		...framing,
		...(fov === ownFov && !hand ? {} : { fov: Math.round(fov * 10) / 10 }),
		...(zoom === 1 ? {} : { zoom }),
		t,
	};
}

/** The shot after its camera was put where `kept` is by hand, through
 * `lens` (the shot's own unless a lens was picked). The lens and zoom are
 * already in `kept`, so the zoom starts again from there. */
export function keptShot(
	shot: ReelShot,
	kept: Shot,
	standId: string,
	mark: Mark,
	lens: LensId = shot.lens
): ReelShot {
	return {
		...shot,
		hand: {
			fov: kept.fov,
			from: round(sub(kept.position, mark.position)),
			stand: standId,
			to: round(sub(kept.target, mark.position)),
		},
		lens,
		zoom: 1,
	};
}

/** The way round the merc a shot's camera stands, in radians: a merc
 * facing this way looks into its lens. */
export function shotSide(shot: ReelShot, standId: string): number {
	const hand = handOn(shot, standId);
	const position = hand
		? hand.from
		: presetShot(shot.angle, { center: [0, 0, 0], height: 1, width: 1 }, 1)
				.position;
	return Math.atan2(position[0], position[2]);
}
