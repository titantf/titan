// The shadow under a merc who moves. His clip takes his feet away from the
// point under his hips, up in a jump or out from under him when he sits or
// lies down, so where the shadow lies, how large it is and how much of it
// shows are read off his bones each frame.

import type * as Three from "three";

import type { Vec3 } from "./camera";
import { type FloorSpot, floorSpot } from "./merc-frame";
import { eachBone } from "./tree";

const FOOT_BONE = /^bip_(foot|toe)_[lr]$/i;

/** Hips lower than this, over his height, start to pull the shadow under
 * them (a deep crouch); at the second share he sits or lies on the floor. */
const HIPS_LOW = 0.4;
const HIPS_DOWN = 0.15;
/** How far his feet leave the floor before the shadow is gone, over his
 * height. */
const LIFT_GONE = 0.5;

export interface MovingSpot extends FloorSpot {
	/** How much of the shadow shows, 0 to 1: less as he leaves the floor. */
	strength: number;
}

const share = (value: number) => Math.min(1, Math.max(0, value));

/** His foot and toe bones. */
export function footBones(root: Three.Object3D): Three.Bone[] {
	const found: Three.Bone[] = [];
	eachBone(root, (bone) => {
		if (FOOT_BONE.test(bone.name)) {
			found.push(bone);
		}
	});
	return found;
}

/**
 * The shadow for one pose. `rest` is how high his lowest foot bone is when
 * he stands. Null without foot bones.
 */
export function movingSpot(pose: {
	feet: readonly Vec3[];
	height: number;
	hips: Vec3 | null;
	rest: number;
}): MovingSpot | null {
	const { feet, height, hips, rest } = pose;
	const stood = floorSpot(feet, height);
	if (!stood) {
		return null;
	}
	const lift = Math.min(...feet.map((foot) => foot[1])) - rest;
	const onFeet = 1 - share(lift / (height * LIFT_GONE));
	if (!hips) {
		return { ...stood, strength: onFeet };
	}
	const [x, y, z] = hips;
	const down = share(
		(height * HIPS_LOW - y) / (height * (HIPS_LOW - HIPS_DOWN))
	);
	// From between his feet out to his hips, so the shadow grows smoothly.
	const seat: Vec3 = [
		stood.x + (x - stood.x) * down,
		0,
		stood.z + (z - stood.z) * down,
	];
	return {
		...(floorSpot([...feet, seat], height) ?? stood),
		strength: Math.max(onFeet, down),
	};
}

/**
 * Follows the feet of a merc who stands now: the answer gives his shadow as
 * he is posed when asked, in the space of `space` (his mark's group, so it
 * moves, turns and scales with him).
 */
export function trackFeet(
	THREE: typeof Three,
	merc: { height: number; root: Three.Object3D; space: Three.Object3D }
): () => MovingSpot | null {
	const { height, root, space } = merc;
	const bones = footBones(root);
	const pelvis = root.getObjectByName("bip_pelvis");
	const at = new THREE.Vector3();
	const where = (bone: Three.Object3D): Vec3 => {
		space.worldToLocal(bone.getWorldPosition(at));
		return [at.x, at.y, at.z];
	};
	const rest = Math.min(...bones.map((bone) => where(bone)[1]));
	return () =>
		movingSpot({
			feet: bones.map(where),
			height,
			hips: pelvis ? where(pelvis) : null,
			rest,
		});
}
