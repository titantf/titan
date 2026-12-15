// Distances on a merc as drawn now, in cm (the models are in metres): from
// a point to the nearest vertex of some meshes, and from each palm to the
// weapon in his hands. The checks that hold the stage to TF2 measure with
// these (worn-fit.ts, worn-check.ts and each repo's grip test).

import type * as Three from "three";

import { isSkinnedMesh } from "./tree";

/** The skinned meshes under root, as drawn now, that `keep` picks. */
export function drawnMeshes(
	root: Three.Object3D,
	keep: (mesh: Three.SkinnedMesh) => boolean
): Three.SkinnedMesh[] {
	const out: Three.SkinnedMesh[] = [];
	root.updateMatrixWorld(true);
	root.traverse((child) => {
		if (isSkinnedMesh(child) && child.visible && keep(child)) {
			child.skeleton.update();
			out.push(child);
		}
	});
	return out;
}

/** Calls `visit` with every vertex of the meshes where it is drawn now, in
 * world space (the vector is reused). */
export function eachDrawnVertex(
	meshes: readonly Three.SkinnedMesh[],
	at: Three.Vector3,
	visit: (at: Three.Vector3, mesh: Three.SkinnedMesh, index: number) => void
): void {
	for (const mesh of meshes) {
		const { count } = mesh.geometry.getAttribute("position");
		for (let index = 0; index < count; index += 1) {
			mesh.getVertexPosition(index, at).applyMatrix4(mesh.matrixWorld);
			visit(at, mesh, index);
		}
	}
}

/** The nearest vertex of these meshes, as drawn now, to any of the points:
 * in cm. Infinity when there is none. */
export function nearestGap(
	meshes: readonly Three.SkinnedMesh[],
	...to: Three.Vector3[]
): number {
	let best = Number.POSITIVE_INFINITY;
	const [first] = to;
	if (!first) {
		return best;
	}
	eachDrawnVertex(meshes, first.clone(), (at) => {
		for (const point of to) {
			best = Math.min(best, at.distanceTo(point));
		}
	});
	return best * 100;
}

/** The palm: the hand bone and its four finger roots, averaged. */
export function palm(
	THREE: typeof Three,
	merc: Three.Object3D,
	side: "L" | "R"
): Three.Vector3 {
	const sum = new THREE.Vector3();
	let count = 0;
	for (const part of ["hand", "index_0", "middle_0", "ring_0", "pinky_0"]) {
		const bone = merc.getObjectByName(`bip_${part}_${side}`);
		if (bone) {
			sum.add(bone.getWorldPosition(new THREE.Vector3()));
			count += 1;
		}
	}
	return sum.divideScalar(Math.max(count, 1));
}

/** The nearest vertex of the held weapon (meshes marked `heldMark`), as
 * drawn now, to a point, in cm. Infinity when no weapon is drawn. */
export function weaponGap(
	merc: Three.Object3D,
	to: Three.Vector3,
	heldMark: string
): number {
	return nearestGap(
		drawnMeshes(merc, (mesh) => Boolean(mesh.userData[heldMark])),
		to
	);
}

export interface Grip {
	/** Left palm to the weapon, cm. */
	left: number;
	/** Right palm to the weapon, cm. */
	right: number;
}

/** How far each palm is from the weapon he holds. */
export function gripOf(
	THREE: typeof Three,
	merc: Three.Object3D,
	heldMark: string
): Grip {
	return {
		left: weaponGap(merc, palm(THREE, merc, "L"), heldMark),
		right: weaponGap(merc, palm(THREE, merc, "R"), heldMark),
	};
}
