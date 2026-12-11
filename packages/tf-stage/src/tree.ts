// Walking and freeing a three.js scene tree: the mesh and bone visits and
// the dispose helpers every part of the stage shares.

import type * as Three from "three";

function isMesh(object: Three.Object3D): object is Three.Mesh {
	return (object as Partial<Three.Mesh>).isMesh === true;
}

export function isSkinnedMesh(
	object: Three.Object3D
): object is Three.SkinnedMesh {
	return (object as Partial<Three.SkinnedMesh>).isSkinnedMesh === true;
}

function isBone(object: Three.Object3D): object is Three.Bone {
	return (object as Partial<Three.Bone>).isBone === true;
}

/** Calls `visit` for every mesh under root, root included. */
export function eachMesh(
	root: Three.Object3D,
	visit: (mesh: Three.Mesh) => void
): void {
	root.traverse((child) => {
		if (isMesh(child)) {
			visit(child);
		}
	});
}

/** A mesh's bounds in world space as drawn now: a skinned mesh's through
 * its bones, since it keeps its own in its skeleton's rest. World matrices
 * must be up to date. */
export function drawnBounds(THREE: typeof Three, mesh: Three.Mesh): Three.Box3 {
	if (isSkinnedMesh(mesh)) {
		mesh.computeBoundingBox();
		return (mesh.boundingBox ?? new THREE.Box3())
			.clone()
			.applyMatrix4(mesh.matrixWorld);
	}
	return new THREE.Box3().setFromObject(mesh);
}

/** Every skinned mesh under root, root included. */
export function skinnedMeshes(root: Three.Object3D): Three.SkinnedMesh[] {
	const found: Three.SkinnedMesh[] = [];
	root.traverse((child) => {
		if (isSkinnedMesh(child)) {
			found.push(child);
		}
	});
	return found;
}

/** Calls `visit` for every bone under root, root included. */
export function eachBone(
	root: Three.Object3D,
	visit: (bone: Three.Bone) => void
): void {
	root.traverse((child) => {
		if (isBone(child)) {
			visit(child);
		}
	});
}

export function materialsOf(mesh: Three.Mesh): Three.Material[] {
	return Array.isArray(mesh.material) ? mesh.material : [mesh.material];
}

function disposeMaterial(THREE: typeof Three, material: Three.Material) {
	for (const value of Object.values(material)) {
		if (value instanceof THREE.Texture) {
			value.dispose();
		}
	}
	material.dispose();
}

/** Frees every mesh's geometry, materials and textures under root. */
export function disposeTree(THREE: typeof Three, root: Three.Object3D): void {
	eachMesh(root, (mesh) => {
		mesh.geometry.dispose();
		for (const material of materialsOf(mesh)) {
			disposeMaterial(THREE, material);
		}
	});
}

/** Every texture the meshes under root draw with, each once. */
export function texturesOf(
	THREE: typeof Three,
	root: Three.Object3D
): Three.Texture[] {
	const found = new Set<Three.Texture>();
	eachMesh(root, (mesh) => {
		for (const material of materialsOf(mesh)) {
			for (const value of Object.values(material)) {
				if (value instanceof THREE.Texture) {
					found.add(value);
				}
			}
		}
	});
	return [...found];
}

/** `disposeTree` as small jobs (one geometry, material or texture each),
 * for freeing a big tree a slice at a time (idle.ts). */
export function disposalJobs(
	THREE: typeof Three,
	root: Three.Object3D
): (() => void)[] {
	const geometries = new Set<Three.BufferGeometry>();
	const materials = new Set<Three.Material>();
	eachMesh(root, (mesh) => {
		geometries.add(mesh.geometry);
		for (const material of materialsOf(mesh)) {
			materials.add(material);
		}
	});
	return [
		...texturesOf(THREE, root).map((texture) => () => texture.dispose()),
		...[...materials].map((material) => () => material.dispose()),
		...[...geometries].map((geometry) => () => geometry.dispose()),
	];
}

/** The nearest of `from` and its ancestors that passes `test`. */
export function findUp(
	from: Three.Object3D | null,
	test: (object: Three.Object3D) => boolean
): Three.Object3D | undefined {
	for (let at = from; at; at = at.parent) {
		if (test(at)) {
			return at;
		}
	}
}
