// What is under a point of the canvas: which merc, and which spot of the
// floor. A merc is hit on his own meshes as he is posed now (skinned meshes
// are measured through their bones before the test, so a merc mid taunt is
// hit where he is drawn); the floor is the map's walkable floor, or the
// stage's y = 0 plane with no map.

import type * as Three from "three";

import type { Actor } from "./actor";
import { eachMesh, isSkinnedMesh } from "./tree";

type Point = [number, number, number];

/** Points `ray` from `camera` through the canvas point (client pixels). */
export function aimRay(
	ray: Three.Raycaster,
	camera: Three.Camera,
	canvas: HTMLCanvasElement,
	clientX: number,
	clientY: number
): void {
	const box = canvas.getBoundingClientRect();
	const x = ((clientX - box.left) / Math.max(1, box.width)) * 2 - 1;
	const y = -((clientY - box.top) / Math.max(1, box.height)) * 2 + 1;
	ray.setFromCamera({ x, y } as Three.Vector2, camera);
}

/** Where a stage point shows on the canvas, in client pixels: aimRay's
 * way back. Null when it is behind the camera. */
export function screenPoint(
	camera: Three.Camera,
	canvas: HTMLCanvasElement,
	point: {
		project: (camera: Three.Camera) => { x: number; y: number; z: number };
	}
): [number, number] | null {
	const at = point.project(camera);
	if (at.z > 1) {
		return null;
	}
	const box = canvas.getBoundingClientRect();
	return [
		box.left + ((at.x + 1) / 2) * box.width,
		box.top + ((1 - at.y) / 2) * box.height,
	];
}

/** Where a ray meets the floor plane y = `height` in front of it, or null
 * when it runs parallel to it or away from it. */
export function floorPoint(
	origin: { x: number; y: number; z: number },
	direction: { x: number; y: number; z: number },
	height = 0
): Point | null {
	if (Math.abs(direction.y) < 1e-9) {
		return null;
	}
	const t = (height - origin.y) / direction.y;
	if (t <= 0) {
		return null;
	}
	return [origin.x + direction.x * t, height, origin.z + direction.z * t];
}

/** The id of the nearest merc the ray hits, or null. Only his body and
 * what he wears count, not his shadow or his effect. */
export function pickActor(
	ray: Three.Raycaster,
	actors: readonly Actor[]
): string | null {
	let nearest: { distance: number; id: string } | null = null;
	for (const actor of actors) {
		const meshes: Three.Mesh[] = [];
		eachMesh(actor.built.root, (mesh) => {
			if (!mesh.visible) {
				return;
			}
			if (isSkinnedMesh(mesh)) {
				// Its bounds as posed now: three keeps the ones of the pose it
				// first measured and skips the mesh when the ray misses those.
				mesh.computeBoundingSphere();
			}
			meshes.push(mesh);
		});
		const [hit] = ray.intersectObjects(meshes, false);
		if (hit && (!nearest || hit.distance < nearest.distance)) {
			nearest = { distance: hit.distance, id: actor.merc.id };
		}
	}
	return nearest?.id ?? null;
}
