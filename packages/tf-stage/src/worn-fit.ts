// Where worn items (hats, coats, shields, boots, packs) sit on a merc built
// by the stage, measured against TF2's own bonemerge, stated here apart
// from dress.ts so the check does not take the stage's word for it: an item
// bone whose name the class model has (TF2 looks names up without regard
// to case) takes that class bone; any other rides its parent by its own
// rest offset in the item model; a root bone with none rides the model
// origin (the player's origin) by its own rest. No file access and no
// renderer: the checks feed it models they loaded.

import type * as Three from "three";
import type { GLTF } from "three/examples/jsm/loaders/GLTFLoader.js";

import { HELD_MARK, ITEM_MARK, ITEM_SPACE_TURN, ORIGIN_BONE } from "./dress";
import { drawnMeshes, eachDrawnVertex, nearestGap } from "./mesh-gap";
import { eachBone } from "./tree";

/** The worn items' meshes on a merc as drawn now: every item mesh but the
 * weapon in his hands. */
export function wornMeshes(root: Three.Object3D): Three.SkinnedMesh[] {
	return drawnMeshes(
		root,
		(mesh) => Boolean(mesh.userData[ITEM_MARK]) && !mesh.userData[HELD_MARK]
	);
}

const byText = (a: string, b: string) => a.localeCompare(b);

/** The names of the bones the meshes ride, sorted, each once. */
export function carrierNames(meshes: readonly Three.SkinnedMesh[]): string[] {
	const names = new Set(
		meshes.flatMap((mesh) => mesh.skeleton.bones.map((bone) => bone.name))
	);
	return [...names].sort(byText);
}

/** Bones the meshes ride that are not in the merc's tree (an item's own
 * copy left behind), by name. */
export function foreignBones(
	root: Three.Object3D,
	meshes: readonly Three.SkinnedMesh[]
): string[] {
	const own = new Set<Three.Object3D>();
	root.traverse((node) => {
		own.add(node);
	});
	return meshes.flatMap((mesh) =>
		mesh.skeleton.bones.filter((bone) => !own.has(bone)).map((b) => b.name)
	);
}

/** The nearest vertex of the meshes to one of the merc's bones, in cm. */
export function gapToBone(
	root: Three.Object3D,
	meshes: readonly Three.SkinnedMesh[],
	bone: string
): number {
	const at = root.getObjectByName(bone);
	if (!at) {
		return Number.POSITIVE_INFINITY;
	}
	return nearestGap(meshes, at.getWorldPosition(at.position.clone()));
}

/** The class's own bones by lower-case name, the first of a name winning
 * (the stage's model origin left out). */
export function classBones(root: Three.Object3D): Map<string, Three.Object3D> {
	const bones = new Map<string, Three.Object3D>();
	eachBone(root, (bone) => {
		const key = bone.name.toLowerCase();
		if (bone.name !== ORIGIN_BONE && !bones.has(key)) {
			bones.set(key, bone);
		}
	});
	return bones;
}

/** How TF2 places one item model's bones on a class model. */
interface EngineBones {
	/** Whether the bone, or one above it, takes a class bone. */
	merged: (bone: Three.Object3D) => boolean;
	/** The bone's world matrix as TF2 sets it. */
	worldOf: (bone: Three.Object3D) => Three.Matrix4;
}

function engineBones(
	THREE: typeof Three,
	root: Three.Object3D,
	item: Three.Object3D
): EngineBones {
	const bones = classBones(root);
	const origin = root.matrixWorld
		.clone()
		.multiply(new THREE.Matrix4().makeRotationX(ITEM_SPACE_TURN));
	const done = new Map<
		Three.Object3D,
		{ merged: boolean; world: Three.Matrix4 }
	>();
	const place = (
		bone: Three.Object3D
	): { merged: boolean; world: Three.Matrix4 } => {
		const known = done.get(bone);
		if (known) {
			return known;
		}
		const carrier = bones.get(bone.name.toLowerCase());
		let found: { merged: boolean; world: Three.Matrix4 };
		if (carrier) {
			found = { merged: true, world: carrier.matrixWorld.clone() };
		} else if (bone.parent && bone.parent !== item) {
			const above = place(bone.parent);
			found = {
				merged: above.merged,
				world: above.world.clone().multiply(bone.matrix),
			};
		} else {
			found = { merged: false, world: origin.clone().multiply(bone.matrix) };
		}
		done.set(bone, found);
		return found;
	};
	return {
		merged: (bone) => place(bone).merged,
		worldOf: (bone) => place(bone).world,
	};
}

export interface EngineMiss {
	/** Vertices checked: every vertex of the model. */
	checked: number;
	/** The farthest any of them is from where TF2 draws it, in cm. */
	miss: number;
	/** The item's skinned bones that reach no class bone and ride the model
	 * origin, by name. */
	rootless: string[];
}

/** A skinned mesh's vertices placed by bone matrices (null for none). */
function skinWith(
	source: Three.SkinnedMesh,
	vertex: number,
	matrices: readonly Three.Matrix4[],
	out: Three.Vector3,
	part: Three.Vector3
): Three.Vector3 {
	const position = source.geometry.getAttribute("position");
	const joints = source.geometry.getAttribute("skinIndex");
	const weights = source.geometry.getAttribute("skinWeight");
	const raw = part.clone().fromBufferAttribute(position, vertex);
	out.set(0, 0, 0);
	for (let slot = 0; slot < 4; slot += 1) {
		const weight = weights.getComponent(vertex, slot);
		if (weight !== 0) {
			const matrix = matrices[joints.getComponent(vertex, slot)];
			if (matrix) {
				out.addScaledVector(part.copy(raw).applyMatrix4(matrix), weight);
			}
		}
	}
	return out;
}

/**
 * How far an item's vertices are from where TF2 draws them: each item bone
 * placed by TF2's rule (engineBones), and each vertex skinned by that
 * matrix times the bone's poseToBone (the GLB's inverse bind matrix, from
 * the model's bind space). `reference` is the same item model loaded
 * afresh; `meshes` are its meshes on the merc, in the model's own order.
 */
export function engineMiss(
	THREE: typeof Three,
	root: Three.Object3D,
	meshes: readonly Three.SkinnedMesh[],
	reference: GLTF
): EngineMiss {
	const own = drawnMeshes(reference.scene, () => true);
	if (own.length !== meshes.length) {
		return { checked: 0, miss: Number.POSITIVE_INFINITY, rootless: [] };
	}
	root.updateMatrixWorld(true);
	const engine = engineBones(THREE, root, reference.scene);
	const rootless = new Set<string>();
	let checked = 0;
	let miss = 0;
	const want = new THREE.Vector3();
	const part = new THREE.Vector3();
	own.forEach((source, index) => {
		const mesh = meshes[index] as Three.SkinnedMesh;
		const matrices = source.skeleton.bones.map((bone, boneIndex) => {
			if (!engine.merged(bone)) {
				rootless.add(bone.name);
			}
			return engine
				.worldOf(bone)
				.clone()
				.multiply(source.skeleton.boneInverses[boneIndex] as Three.Matrix4)
				.multiply(source.bindMatrix);
		});
		eachDrawnVertex([mesh], new THREE.Vector3(), (drawn, _mesh, vertex) => {
			skinWith(source, vertex, matrices, want, part);
			checked += 1;
			miss = Math.max(miss, drawn.distanceTo(want) * 100);
		});
	});
	return { checked, miss, rootless: [...rootless].sort(byText) };
}

/** The class's body group parts shown now, as group/choice ("demo/0", the
 * Demoman's body and head). */
export function shownParts(root: Three.Object3D): string[] {
	const out: string[] = [];
	root.traverse((node) => {
		const { bodygroup, choice } = node.userData;
		if (bodygroup !== undefined && node.visible) {
			out.push(`${bodygroup}/${choice}`);
		}
	});
	return out.sort(byText);
}

/** Whether a mesh is drawn: it and every node above it visible, and every
 * material of it visible and not fully see-through. */
export function isDrawn(mesh: Three.Mesh): boolean {
	for (let at: Three.Object3D | null = mesh; at; at = at.parent) {
		if (!at.visible) {
			return false;
		}
	}
	const materials = Array.isArray(mesh.material)
		? mesh.material
		: [mesh.material];
	return materials.every(
		(material) =>
			material.visible && !(material.transparent && material.opacity === 0)
	);
}

/** The size of the meshes as drawn now: their bounds' diagonal, in cm. */
export function drawnSize(
	THREE: typeof Three,
	meshes: readonly Three.SkinnedMesh[]
): number {
	const box = new THREE.Box3();
	eachDrawnVertex(meshes, new THREE.Vector3(), (at) => {
		box.expandByPoint(at);
	});
	return box.isEmpty() ? 0 : box.getSize(new THREE.Vector3()).length() * 100;
}

/** The class bones (the model origin left out) the meshes ride. */
function ridden(
	root: Three.Object3D,
	meshes: readonly Three.SkinnedMesh[]
): Three.Object3D[] {
	const bones = classBones(root);
	const out = new Set<Three.Object3D>();
	for (const mesh of meshes) {
		for (const bone of mesh.skeleton.bones) {
			const own = bones.get(bone.name.toLowerCase());
			if (own === bone) {
				out.add(bone);
			}
		}
	}
	return [...out];
}

/** The nearest drawn vertex of the meshes to the class bones they ride, in
 * cm; null when they ride none (only the model origin). */
export function reachToCarriers(
	root: Three.Object3D,
	meshes: readonly Three.SkinnedMesh[]
): number | null {
	const carriers = ridden(root, meshes);
	if (carriers.length === 0) {
		return null;
	}
	return nearestGap(
		meshes,
		...carriers.map((bone) => bone.getWorldPosition(bone.position.clone()))
	);
}

/**
 * The same reach in the item model's own files: in its bind pose, the
 * nearest vertex to the bind place of any of its bones whose name the class
 * has, in cm (null when it has none). What the data allows a drawn item.
 */
export function restReach(
	THREE: typeof Three,
	reference: GLTF,
	classNames: ReadonlySet<string>
): number | null {
	let best: number | null = null;
	const at = new THREE.Vector3();
	for (const mesh of drawnMeshes(reference.scene, () => true)) {
		const joints = mesh.skeleton.bones
			.map((bone, index) => ({ bone, index }))
			.filter(({ bone }) => classNames.has(bone.name.toLowerCase()))
			.map(({ index }) =>
				new THREE.Vector3().setFromMatrixPosition(
					(mesh.skeleton.boneInverses[index] as Three.Matrix4).clone().invert()
				)
			);
		if (joints.length === 0) {
			continue;
		}
		const position = mesh.geometry.getAttribute("position");
		for (let vertex = 0; vertex < position.count; vertex += 1) {
			at.fromBufferAttribute(position, vertex).applyMatrix4(mesh.bindMatrix);
			for (const joint of joints) {
				const gap = at.distanceTo(joint) * 100;
				best = best === null ? gap : Math.min(best, gap);
			}
		}
	}
	return best;
}
