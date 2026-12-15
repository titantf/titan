// Where the camera stands: named shots framed on the cast (a wide, a
// three-quarter, a close-up...), and a path of keyed shots the camera
// glides along. Plain numbers, so every frame of a video is the same shot
// as a still at that second.

import { keepInFrame } from "./framing";

export type Vec3 = readonly [number, number, number];

export const CAMERA_PRESETS = [
	"wide",
	"front",
	"three-quarter",
	"side",
	"close-up",
	"low-hero",
	"high",
] as const;

export type CameraPreset = (typeof CAMERA_PRESETS)[number];

/** One shot: where the camera is, what it looks at, its vertical field of
 * view in degrees. */
export interface Shot {
	fov: number;
	position: Vec3;
	target: Vec3;
}

/** A shot on the path at a scene second. Smooth keys ease in and out of
 * the shot; linear ones pass through it. */
export interface CameraKey extends Shot {
	ease: "linear" | "smooth";
	t: number;
}

/** What a shot frames: the cast's middle on the floor, how tall the
 * tallest stands, and how wide the cast stands. `head` holds where their
 * heads go as they play their clips (the crown and the chin, stage space):
 * a framed shot keeps every one of them in the picture. */
export interface Focus {
	center: Vec3;
	head?: readonly Vec3[];
	height: number;
	width: number;
}

/** Per preset: the angle around the cast (0 is in front, positive turns to
 * the cast's left), the camera's height and the look point's height as
 * shares of the tallest merc, how much of the cast's height fills the
 * frame, and the field of view. */
const PRESETS: Readonly<
	Record<
		CameraPreset,
		{ angle: number; eye: number; fill: number; fov: number; look: number }
	>
> = {
	"close-up": { angle: 0.35, eye: 0.88, fill: 0.42, fov: 24, look: 0.86 },
	front: { angle: 0, eye: 0.58, fill: 1.25, fov: 26, look: 0.5 },
	high: { angle: 0.5, eye: 2.2, fill: 1.5, fov: 30, look: 0.35 },
	"low-hero": { angle: 0.3, eye: 0.12, fill: 1.25, fov: 32, look: 0.6 },
	side: { angle: Math.PI / 2, eye: 0.58, fill: 1.25, fov: 26, look: 0.5 },
	"three-quarter": { angle: 0.6, eye: 0.6, fill: 1.2, fov: 26, look: 0.5 },
	wide: { angle: 0.25, eye: 0.7, fill: 2, fov: 30, look: 0.45 },
};

const DEG = Math.PI / 180;

/** The shot a preset makes of the cast, for a frame of this aspect
 * (width over height). The whole cast stays in the frame side to side. */
export function presetShot(
	preset: CameraPreset,
	focus: Focus,
	aspect: number
): Shot {
	const { angle, eye, fill, fov, look } = PRESETS[preset];
	const [cx, cy, cz] = focus.center;
	const half = (fov * DEG) / 2;
	const tall = focus.height * fill;
	let distance = tall / 2 / Math.tan(half);
	if (preset !== "close-up") {
		const halfWide = Math.atan(Math.tan(half) * aspect);
		distance = Math.max(distance, (focus.width * 0.6) / Math.tan(halfWide));
	}
	return {
		fov,
		position: [
			cx + Math.sin(angle) * distance,
			cy + focus.height * eye,
			cz + Math.cos(angle) * distance,
		],
		target: [cx, cy + focus.height * look, cz],
	};
}

function catmullRom(
	p0: number,
	p1: number,
	p2: number,
	p3: number,
	u: number
): number {
	const u2 = u * u;
	const u3 = u2 * u;
	return (
		0.5 *
		(2 * p1 +
			(p2 - p0) * u +
			(2 * p0 - 5 * p1 + 4 * p2 - p3) * u2 +
			(3 * p1 - p0 - 3 * p2 + p3) * u3)
	);
}

function spline(
	a: Vec3,
	b: Vec3,
	c: Vec3,
	d: Vec3,
	u: number
): [number, number, number] {
	return [
		catmullRom(a[0], b[0], c[0], d[0], u),
		catmullRom(a[1], b[1], c[1], d[1], u),
		catmullRom(a[2], b[2], c[2], d[2], u),
	];
}

/** `point` mirrored through `about`: the path's end goes on straight. */
function mirror(point: Vec3, about: Vec3): Vec3 {
	return [
		2 * about[0] - point[0],
		2 * about[1] - point[1],
		2 * about[2] - point[2],
	];
}

/** How far between two keys the camera is, by the keys' easing. */
function progress(from: CameraKey, to: CameraKey, t: number): number {
	const span = to.t - from.t;
	const x = span > 0 ? Math.min(1, Math.max(0, (t - from.t) / span)) : 1;
	const easeOut = from.ease === "smooth";
	const easeIn = to.ease === "smooth";
	if (easeOut && easeIn) {
		return x * x * (3 - 2 * x);
	}
	if (easeIn) {
		return Math.sin((x * Math.PI) / 2);
	}
	if (easeOut) {
		return 1 - Math.cos((x * Math.PI) / 2);
	}
	return x;
}

/** The shot at scene second `t` along keys sorted by time: held before the
 * first and after the last, a smooth curve through the keys between. */
export function shotAt(keys: readonly CameraKey[], t: number): Shot {
	const [first] = keys;
	if (!first) {
		throw new Error("a camera path needs a key");
	}
	if (keys.length === 1 || t <= first.t) {
		return first;
	}
	const last = keys.at(-1) as CameraKey;
	if (t >= last.t) {
		return last;
	}
	let index = 0;
	while (index < keys.length - 2 && (keys[index + 1] as CameraKey).t <= t) {
		index += 1;
	}
	const from = keys[index] as CameraKey;
	const to = keys[index + 1] as CameraKey;
	const before = keys[index - 1];
	const after = keys[index + 2];
	const u = progress(from, to, t);
	const along = (pick: (key: CameraKey) => Vec3) =>
		spline(
			before ? pick(before) : mirror(pick(to), pick(from)),
			pick(from),
			pick(to),
			after ? pick(after) : mirror(pick(from), pick(to)),
			u
		);
	return {
		fov: from.fov + (to.fov - from.fov) * u,
		position: along((key) => key.position),
		target: along((key) => key.target),
	};
}

/** A key as a scene writes it: a preset framed on the cast (or on one merc
 * of it, its `subject`), or a camera placed by hand (position and target),
 * with its time and easing. */
export interface CameraKeyInput {
	ease: CameraKey["ease"];
	fov?: number;
	position?: Vec3;
	preset?: CameraPreset;
	/** The id of the merc a preset frames; the whole cast when left out. */
	subject?: string;
	t: number;
	target?: Vec3;
	/** Times as close as the shot stands; 1 when left out. */
	zoom?: number;
}

/** The field of view of a key placed by hand without one. */
const HAND_FOV = 30;

/** A shot `zoom` times as close to what it looks at. */
export function zoomed(shot: Shot, zoom: number): Shot {
	if (!(zoom > 0) || zoom === 1) {
		return shot;
	}
	const { position, target } = shot;
	return {
		...shot,
		position: [
			target[0] + (position[0] - target[0]) / zoom,
			target[1] + (position[1] - target[1]) / zoom,
			target[2] + (position[2] - target[2]) / zoom,
		],
	};
}

/** The narrowest and widest lens a camera takes, in degrees of view. */
export const MIN_LENS = 5;
export const MAX_LENS = 100;

/** A lens kept between MIN_LENS and MAX_LENS. */
export function clampLens(fov: number): number {
	return Math.min(MAX_LENS, Math.max(MIN_LENS, fov));
}

/** How many times closer a camera stands when its lens goes from `from` to
 * `to` degrees, so what it looks at stays the same size: a wider lens
 * stands closer, a longer one further back. */
export function lensZoom(from: number, to: number): number {
	const half = (fov: number) => Math.tan((clampLens(fov) * DEG) / 2);
	return half(to) / half(from);
}

/** The shot through another lens, what it looks at as big as before. */
export function withLens(shot: Shot, fov: number): Shot {
	const lens = clampLens(fov);
	return { ...zoomed(shot, lensZoom(shot.fov, lens)), fov: lens };
}

/** Closest a cleared camera comes to what it looks at, in metres. */
const CLEAR_NEAREST = 0.6;
/** How far in front of a wall a cleared camera stops, in metres. */
const CLEAR_MARGIN = 0.2;
/** Widest a cleared camera's lens opens to keep its framing, in degrees. */
const CLEAR_WIDEST = 80;

/**
 * The shot with its camera pulled in front of the first wall between it
 * and what it looks at, so a map never fills the frame. `hit` answers how
 * far from `from` towards `to` the first wall is, or null for none. The
 * lens opens as the camera comes in, so the subject stays as big.
 */
export function clearShot(
	shot: Shot,
	hit: (from: Vec3, to: Vec3) => number | null
): Shot {
	const { position, target } = shot;
	const away = [0, 1, 2].map((k) => (position[k] ?? 0) - (target[k] ?? 0));
	const distance = Math.hypot(...away);
	const wall = distance > CLEAR_NEAREST ? hit(target, position) : null;
	if (wall === null || wall >= distance) {
		return shot;
	}
	const kept = Math.max(CLEAR_NEAREST, wall - CLEAR_MARGIN);
	if (kept >= distance) {
		return shot;
	}
	const half = (shot.fov * Math.PI) / 360;
	const fov = Math.min(
		CLEAR_WIDEST,
		(Math.atan((Math.tan(half) * distance) / kept) * 360) / Math.PI
	);
	const at = (k: number) =>
		(target[k] ?? 0) + ((away[k] ?? 0) * kept) / distance;
	return { fov, position: [at(0), at(1), at(2)], target };
}

/** Every key as a shot in a frame of this aspect. `focus` answers what a
 * preset frames: the merc of that id, or the whole cast. A preset, and a
 * hand camera zoomed from where it was put, slide to keep the heads in the
 * picture at any zoom and through any lens (keepInFrame); a hand camera
 * as it was put stays exactly there. */
export function resolvePath(
	keys: readonly CameraKeyInput[],
	focus: (subject?: string) => Focus,
	aspect: number
): CameraKey[] {
	return keys.map((key) => {
		const framing = focus(key.subject);
		const byHand = Boolean(key.position && key.target);
		const framed: Shot =
			key.position && key.target
				? { fov: HAND_FOV, position: key.position, target: key.target }
				: presetShot(key.preset ?? "three-quarter", framing, aspect);
		const zoom = key.zoom ?? 1;
		const zoomedShot = zoomed(framed, zoom);
		const shot = { ...zoomedShot, fov: key.fov ?? zoomedShot.fov };
		const kept =
			byHand && zoom === 1
				? shot
				: keepInFrame(shot, framing.head ?? [], aspect);
		return { ...kept, ease: key.ease, t: key.t };
	});
}
