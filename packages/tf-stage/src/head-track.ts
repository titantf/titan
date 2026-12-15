// Where a merc's head goes while he plays his clip: his head bone looked
// at through the clip, with the crown over it and the chin under it, so a
// camera can keep the whole head in the picture however he moves (a Heavy
// crouching, a Soldier in the conga line, a Demoman throwing his head back).

import type * as Three from "three";

import type { Vec3 } from "./camera";

/** How far the top of the head (a hat's brim) stands over the head bone, and
 * the chin under it, as shares of his height. TF2's head bone sits where
 * the skull meets the neck. */
export const CROWN = 0.15;
export const CHIN = 0.05;
/** How many times through his clip his head is looked at. */
export const HEAD_SAMPLES = 16;

/**
 * The crown and chin of his head at each of `samples` poses, in the space of
 * `space` (his mark's group, so the points follow him when he is moved).
 * `poseAt` poses him at a share of his clip, from 0 to 1.
 */
export function trackHead(
	THREE: typeof Three,
	input: {
		head: Three.Object3D;
		height: number;
		poseAt: (share: number) => void;
		samples: number;
		space: Three.Object3D;
	}
): Vec3[] {
	const { head, height, poseAt, samples, space } = input;
	const at = new THREE.Vector3();
	const points: Vec3[] = [];
	for (let i = 0; i < samples; i += 1) {
		poseAt(samples > 1 ? i / (samples - 1) : 0);
		space.updateMatrixWorld(true);
		head.getWorldPosition(at);
		space.worldToLocal(at);
		points.push(
			[at.x, at.y + height * CROWN, at.z],
			[at.x, at.y - height * CHIN, at.z]
		);
	}
	return points;
}

/** Points in `space` as stage (world) points, `space` where it stands now. */
export function toStage(
	THREE: typeof Three,
	space: Three.Object3D,
	points: readonly Vec3[]
): Vec3[] {
	space.updateMatrixWorld(true);
	const at = new THREE.Vector3();
	return points.map((point) => {
		space.localToWorld(at.set(...point));
		return [at.x, at.y, at.z];
	});
}
