// Skeleton helpers for the worn look viewer (engine.ts): cosmetics bound to
// the player's bones, bone lookup and the best moment for a still picture.

import type { AnimationMixer, Bone, Object3D, SkinnedMesh } from "three";
import { Quaternion, Skeleton, Vector3 } from "three";
import type { GLTF } from "three/addons/loaders/GLTFLoader.js";
import type { ModelExtras } from "./engine-materials";

const HAND_BONE = /^bip_hand_[LR]$/u;

const isBone = (o: Object3D): o is Bone => (o as Bone).isBone === true;
export const isSkinned = (o: Object3D): o is SkinnedMesh =>
	(o as SkinnedMesh).isSkinnedMesh === true;

/**
 * What the game does with cosmetics ("bonemerge"): item bones follow the
 * player bones of the same name; bones only the item has hang off the
 * matching player bone.
 */
export function bonemerge(player: Object3D, item: Object3D): void {
	const byName = new Map<string, Bone>();
	player.traverse((o) => {
		if (isBone(o)) {
			byName.set(o.name, o);
		}
	});
	const mapped = new Map<Object3D, Bone>();
	item.traverse((o) => {
		const target = isBone(o) ? byName.get(o.name) : undefined;
		if (target) {
			mapped.set(o, target);
		}
	});
	const loose: Bone[] = [];
	item.traverse((o) => {
		if (isBone(o) && !mapped.has(o) && o.parent && mapped.has(o.parent)) {
			loose.push(o);
		}
	});
	for (const bone of loose) {
		const parent = bone.parent ? mapped.get(bone.parent) : undefined;
		parent?.add(bone);
	}
	item.traverse((o) => {
		if (!isSkinned(o)) {
			return;
		}
		const bones = o.skeleton.bones.map((b) => mapped.get(b) ?? b);
		o.bind(new Skeleton(bones, o.skeleton.boneInverses), o.bindMatrix);
	});
}

export function findBone(root: Object3D, name: string): Bone | null {
	let found: Bone | null = null;
	root.traverse((o) => {
		if (isBone(o) && o.name === name) {
			found = o;
		}
	});
	return found;
}

/**
 * For a still picture: the moment of the standing loop where the head is
 * highest and looks most at the camera, with no hand before the face.
 */
export function bestStillTime(
	player: GLTF,
	mixer: AnimationMixer,
	duration: number
): number {
	const head = findBone(player.scene, "bip_head");
	if (!head) {
		return 0;
	}
	const extras = (player.parser.json.extras ?? {}) as ModelExtras;
	const eyes = extras.attachments?.find((a) => a.name === "eyes");
	const forward = eyes
		? new Vector3(eyes.local[0], eyes.local[4], eyes.local[8])
		: new Vector3(0, 0, 1);
	const hands: Bone[] = [];
	player.scene.traverse((o) => {
		if (isBone(o) && HAND_BONE.test(o.name)) {
			hands.push(o);
		}
	});
	const at = new Vector3();
	const facing = new Vector3();
	const hand = new Vector3();
	const turn = new Quaternion();
	let best = Number.NEGATIVE_INFINITY;
	let bestTime = 0;
	for (let t = 0; t < duration; t += 0.2) {
		mixer.setTime(t);
		player.scene.updateMatrixWorld(true);
		head.getWorldPosition(at);
		facing
			.copy(forward)
			.applyQuaternion(head.getWorldQuaternion(turn))
			.normalize();
		let score =
			facing.z -
			Math.abs(facing.y) * 1.5 -
			Math.abs(facing.x) * 0.4 +
			at.y * 1.5;
		for (const h of hands) {
			if (h.getWorldPosition(hand).y > at.y - 0.3) {
				score -= 1;
			}
		}
		if (score > best) {
			best = score;
			bestTime = t;
		}
	}
	return bestTime;
}
