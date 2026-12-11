// Turns a merc's head and neck towards an aim, over the pose his clip left
// him in. The bones that carry the turn are measured once, on the class
// model at rest, where every class faces +z with his head straight: that
// tells which way each bone's own axes face, whatever a clip does to them.

import type * as Three from "three";

import type { Vec3 } from "./camera";
import type { Aim, GazeFrame } from "./gaze";

const HEAD = "bip_head";
const NECK = "bip_neck";
const CHEST = "bip_spine_3";

/** How much of a turn the neck takes; the head takes the rest. */
const NECK_SHARE = 0.35;
/** From the head bone (the top of the neck) up to the eyes, in metres. */
const EYE_LIFT = 0.09;
/** A chest lying flatter than this has no front to turn from: the head's
 * own front stands in for it. */
const MIN_LEVEL = 0.35;

/** The bones a gaze turns, and the axis of each that faces front at rest. */
export interface GazeRig {
	chest: Three.Object3D;
	chestFront: Three.Vector3;
	head: Three.Object3D;
	headFront: Three.Vector3;
	/** Between chest and head, or null on a model without one. */
	neck: Three.Object3D | null;
}

/** Measures the rig on a model in its rest pose, or null when it has no
 * head. Call before the model is posed. */
export function measureGazeRig(
	THREE: typeof Three,
	root: Three.Object3D
): GazeRig | null {
	const head = root.getObjectByName(HEAD);
	if (!head?.parent) {
		return null;
	}
	root.updateWorldMatrix(true, true);
	const upright = root.getWorldQuaternion(new THREE.Quaternion()).invert();
	/** The bone's own axis that faces the model's front (+z) now. */
	const front = (bone: Three.Object3D) => {
		const turned = bone.getWorldQuaternion(new THREE.Quaternion());
		return new THREE.Vector3(0, 0, 1).applyQuaternion(
			turned.premultiply(upright).invert()
		);
	};
	const neck = root.getObjectByName(NECK) ?? null;
	const chest = root.getObjectByName(CHEST) ?? head.parent;
	return {
		chest,
		chestFront: front(chest),
		head,
		headFront: front(head),
		neck: neck?.parent && neck !== chest ? neck : null,
	};
}

export interface HeadTurn {
	/** His eyes in stage space, as he is posed now. */
	eyes: () => Vec3;
	/** Reads the pose a gaze starts from. Call after his clip posed him. */
	frame: () => GazeFrame;
	/** Takes the last turn off again, so the next pose starts clean. */
	release: () => void;
	/** Turns head and neck so he looks along `aim`, `weight` of the way
	 * from where the pose has him looking (1 all the way). */
	turn: (aim: Aim, weight?: number) => void;
}

export function createHeadTurn(THREE: typeof Three, rig: GazeRig): HeadTurn {
	const { chest, head, neck } = rig;
	/** What turn() changed, as it was before, for release(). */
	const before: [Three.Object3D, Three.Quaternion][] = [];
	const worldTurn = new THREE.Quaternion();
	const facing = new THREE.Vector3();
	const upright = new THREE.Vector3(0, 1, 0);
	const level = new THREE.Vector3(1, 0, 0);

	function front(bone: Three.Object3D, own: Three.Vector3): Three.Vector3 {
		return facing.copy(own).applyQuaternion(bone.getWorldQuaternion(worldTurn));
	}

	function eyes(): Vec3 {
		const at = head.getWorldPosition(new THREE.Vector3());
		return [at.x, at.y + EYE_LIFT, at.z];
	}

	/** Where the pose has his head looking. */
	function headNow(): Aim {
		head.updateWorldMatrix(true, false);
		const { x, y, z } = front(head, rig.headFront);
		return { pitch: Math.atan2(y, Math.hypot(x, z)), yaw: Math.atan2(x, z) };
	}

	/** Where his chest faces, or null while it lies too flat to say. */
	function chestYaw(): number | null {
		const { x, z } = front(chest, rig.chestFront);
		return Math.hypot(x, z) < MIN_LEVEL ? null : Math.atan2(x, z);
	}

	/** The turn that points +z along an aim without rolling it. */
	function towards(aim: Aim): Three.Quaternion {
		const lift = new THREE.Quaternion().setFromAxisAngle(level, -aim.pitch);
		return new THREE.Quaternion()
			.setFromAxisAngle(upright, aim.yaw)
			.multiply(lift);
	}

	/** Turns a bone by `turn`, a turn in stage space. */
	function turnBone(bone: Three.Object3D, turn: Three.Quaternion) {
		before.push([bone, bone.quaternion.clone()]);
		const above = bone.parent
			? bone.parent.getWorldQuaternion(new THREE.Quaternion())
			: new THREE.Quaternion();
		// Stage space to the bone's parent's: above^-1 * turn * above.
		const own = above.clone().invert().multiply(turn).multiply(above);
		bone.quaternion.premultiply(own);
	}

	return {
		eyes,
		frame() {
			const looking = headNow();
			return {
				chestYaw: chestYaw() ?? looking.yaw,
				eyes: eyes(),
				head: looking,
			};
		},
		release() {
			for (const [bone, quaternion] of before) {
				bone.quaternion.copy(quaternion);
			}
			before.length = 0;
		},
		turn(aim, weight = 1) {
			const now = towards(headNow());
			const whole = towards(aim).multiply(now.invert());
			if (weight < 1) {
				whole.copy(new THREE.Quaternion().slerp(whole, Math.max(0, weight)));
			}
			if (!neck) {
				turnBone(head, whole);
				return;
			}
			const part = new THREE.Quaternion().slerp(whole, NECK_SHARE);
			turnBone(neck, part);
			// The head rides the neck, so it only adds what the neck left.
			turnBone(head, whole.multiply(part.invert()));
		},
	};
}
