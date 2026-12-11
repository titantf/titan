// Where a merc looks: into the camera, at another merc, at a point of the
// stage, or his head turned by hand from where his clip has it. Plain
// numbers, no three.js: the head's turn for a frame comes from the pose of
// that frame alone, so a still, a scrub and every frame of a video agree.

import type { Vec3 } from "./camera";
import type { SceneGaze } from "./scene-schema";

/** How far a head turns from the chest's front to either side, and up or
 * down from level, in radians (75 and 43 degrees). */
export const GAZE_YAW = 1.3;
export const GAZE_PITCH = 0.75;

/** A thing this far round behind him he starts to let go of, and from here
 * on he does not look for it at all: his head is his clip's again. */
const BEHIND_FROM = 2.2;
const BEHIND_BY = 2.9;

/** A direction as a turn about the upright (0 looks along +z, positive
 * towards +x, a merc's own left) and a lift over level. Radians. */
export interface Aim {
	pitch: number;
	yaw: number;
}

/** The pose a gaze starts from, read off the merc as his clip has him. */
export interface GazeFrame {
	/** Where his chest faces. */
	chestYaw: number;
	/** His eyes, in stage space. */
	eyes: Vec3;
	/** Where his clip has his head looking. */
	head: Aim;
}

/** What a merc can see in a frame. */
export interface GazeSight {
	/** Where the camera stands. */
	camera: Vec3;
	/** Another merc's eyes by his id, or null when he is not on stage. */
	eyesOf: (id: string) => Vec3 | null;
}

/** How a head turns for a frame: where it looks, and how much of the turn
 * shows over the clip's own head (1 all of it, 0 none). */
export interface HeadAim {
	aim: Aim;
	weight: number;
}

function clamp(value: number, limit: number): number {
	return Math.min(limit, Math.max(-limit, value));
}

/** The shortest turn from yaw `from` to yaw `to`, in (-pi, pi]. */
export function yawBetween(from: number, to: number): number {
	const turn = (to - from) % (2 * Math.PI);
	if (turn > Math.PI) {
		return turn - 2 * Math.PI;
	}
	return turn <= -Math.PI ? turn + 2 * Math.PI : turn;
}

/** The way a direction points; level and along +z when it has no length. */
export function aimOf(direction: Vec3): Aim {
	const [x, y, z] = direction;
	const level = Math.hypot(x, z);
	if (level < 1e-9 && Math.abs(y) < 1e-9) {
		return { pitch: 0, yaw: 0 };
	}
	return { pitch: Math.atan2(y, level), yaw: Math.atan2(x, z) };
}

/** The way from one point to another. */
export function aimAt(from: Vec3, to: Vec3): Aim {
	return aimOf([to[0] - from[0], to[1] - from[1], to[2] - from[2]]);
}

/** The unit direction an aim points. */
export function aimDirection(aim: Aim): [number, number, number] {
	const level = Math.cos(aim.pitch);
	return [
		Math.sin(aim.yaw) * level,
		Math.sin(aim.pitch),
		Math.cos(aim.yaw) * level,
	];
}

/** An aim a neck can do: no further round from the chest's front than
 * GAZE_YAW, no further up or down than GAZE_PITCH. */
export function withinReach(wanted: Aim, chestYaw: number): Aim {
	return {
		pitch: clamp(wanted.pitch, GAZE_PITCH),
		yaw: chestYaw + clamp(yawBetween(chestYaw, wanted.yaw), GAZE_YAW),
	};
}

/** How much a merc looks for a thing this far round from his chest's
 * front: all the way while it is in front or beside him, easing to not at
 * all as it goes behind him. A merc spinning in a taunt lets go of the
 * camera and finds it again without a snap from one shoulder to the other. */
export function lookWeight(round: number): number {
	const past = (Math.abs(round) - BEHIND_FROM) / (BEHIND_BY - BEHIND_FROM);
	const t = Math.min(1, Math.max(0, past));
	return 1 - t * t * (3 - 2 * t);
}

/** Where a merc's head turns for a frame, or null when his gaze has
 * nothing to look at (the merc it names is not on stage). */
export function headAim(
	gaze: SceneGaze,
	frame: GazeFrame,
	sight: GazeSight
): HeadAim | null {
	if (gaze.at === "turn") {
		// By hand: so far from where his clip has his head, as far as it goes.
		return {
			aim: withinReach(
				{
					pitch: frame.head.pitch + gaze.pitch,
					yaw: frame.head.yaw + gaze.yaw,
				},
				frame.chestYaw
			),
			weight: 1,
		};
	}
	let target: Vec3 | null;
	if (gaze.at === "camera") {
		target = sight.camera;
	} else if (gaze.at === "merc") {
		target = sight.eyesOf(gaze.id);
	} else {
		target = gaze.point;
	}
	if (!target) {
		return null;
	}
	const wanted = aimAt(frame.eyes, target);
	return {
		aim: withinReach(wanted, frame.chestYaw),
		weight: lookWeight(yawBetween(frame.chestYaw, wanted.yaw)),
	};
}
