// A jump on the spot: TF2's own jump and landing clips for the weapon in the
// merc's hands, over the pose he stands in, and how high he is at each
// moment. The clips keep him where he stands (in the game the player is moved
// up), so the stage lifts him.

import type * as Three from "three";

import type { ClipLibrary } from "./clips";
import type { BuiltMerc, MercPose } from "./merc-build";
import { createPoser } from "./poser";

/** Seconds in the air. */
export const JUMP_AIR = 0.6;
/** The top of the jump, over his height: lower than TF2's, so his hat stays
 * in the view. */
export const JUMP_HEIGHT = 0.2;

/** Seconds from the stand pose into the jump, and from the jump into the
 * landing. */
const LEAP = 0.08;
const TOUCH = 0.07;
/** Seconds from the landing back into the stand pose, at its end. */
const SETTLE = 0.25;

export interface JumpClips {
	land: Three.AnimationClip;
	start: Three.AnimationClip;
}

export interface JumpMoment {
	done: boolean;
	/** How much of the landing shows, 0 to 1, and its own second. */
	land: { time: number; weight: number };
	/** How high he is, over his height. */
	lift: number;
	/** How much of the jump shows, 0 to 1, and its own second. */
	start: { time: number; weight: number };
}

const share = (value: number) => Math.min(1, Math.max(0, value));

/** Where a jump is after `seconds`, with a landing clip of `land` seconds. */
export function jumpAt(seconds: number, land: number): JumpMoment {
	const air = share(seconds / JUMP_AIR);
	const lift = JUMP_HEIGHT * 4 * air * (1 - air);
	const down = seconds - JUMP_AIR;
	if (down < 0) {
		return {
			done: false,
			land: { time: 0, weight: 0 },
			lift,
			start: { time: seconds, weight: share(seconds / LEAP) },
		};
	}
	const landed = share(down / TOUCH);
	return {
		// Not `down >= land`: taking the air time off again loses a rounding step.
		done: seconds >= JUMP_AIR + land,
		land: {
			time: Math.min(down, land),
			weight: landed * share((land - down) / SETTLE),
		},
		lift: 0,
		start: { time: seconds, weight: 1 - landed },
	};
}

/**
 * The jump for a pose: the clips of the slot he stands for, or the melee ones
 * for a merc with empty hands (a pose or clip of no weapon slot, or a slot
 * his class has no pose for). Null when his class has no jump.
 */
export async function loadJump(
	library: ClipLibrary,
	cls: string,
	pose: MercPose
): Promise<JumpClips | null> {
	const clipsOf = async (slot: string): Promise<JumpClips | null> => {
		const [start, land] = await Promise.all([
			library.clip(cls, `jump_start_${slot}`),
			library.clip(cls, `jump_land_${slot}`),
		]);
		return start && land ? { land: land.clip, start: start.clip } : null;
	};
	const own = await clipsOf(pose);
	return own || pose === "melee" ? own : clipsOf("melee");
}

export interface MercJump {
	/** Moves the jump on; answers how high he is over his height, or null
	 * once he stands again. */
	step: (delta: number) => number | null;
	/** Puts him back as he stood. */
	stop: () => void;
}

/**
 * The class model's own clips (idle, proud) turn the skeleton's top bone and
 * the hips the other way; TF2's clips leave the top bone as it was. Straightens
 * it with the merc looking the same, so a jump starts from any pose, and
 * answers how to turn it back for his clip.
 */
export function levelSkeleton(root: Three.Object3D): () => void {
	const top = root.getObjectByName("source_root");
	if (!top) {
		return () => undefined;
	}
	const turned = top.quaternion.clone();
	const before = top.children.map((bone) => ({
		bone,
		position: bone.position.clone(),
		quaternion: bone.quaternion.clone(),
	}));
	top.quaternion.identity();
	for (const { bone } of before) {
		bone.position.applyQuaternion(turned);
		bone.quaternion.premultiply(turned);
	}
	return () => {
		top.quaternion.copy(turned);
		for (const { bone, position, quaternion } of before) {
			bone.position.copy(position);
			bone.quaternion.copy(quaternion);
		}
	};
}

export function startJump(
	THREE: typeof Three,
	built: Pick<BuiltMerc, "height" | "root">,
	clips: JumpClips
): MercJump {
	const { height, root } = built;
	const turnBack = levelSkeleton(root);
	const poser = createPoser(THREE, root);
	const floor = root.position.y;
	let seconds = 0;
	const stop = () => {
		poser.dispose();
		turnBack();
		root.position.y = floor;
	};
	return {
		step(delta) {
			seconds += delta;
			const { done, land, lift, start } = jumpAt(seconds, clips.land.duration);
			if (done) {
				stop();
				return null;
			}
			poser.pose([
				{ clip: clips.start, ...start },
				{ clip: clips.land, ...land },
			]);
			root.position.y = floor + lift * height;
			return lift;
		},
		stop,
	};
}
