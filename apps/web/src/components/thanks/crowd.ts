// The back rows of the 3D group photo (#1471), made light: guests of one
// class and team share one stock merc, caught once in his pose as plain
// meshes and drawn as many times as there are guests in one draw call a mesh.
// No bones to move, no cosmetics to load, nothing loaded twice.

import type * as Three from "three";

export interface Squad {
	dispose: () => void;
	/** How tall the merc stands (metres). */
	height: number;
	/** Stands one of the squad on a point, turned `turn` radians. */
	place: (
		index: number,
		at: { x: number; y: number; z: number },
		turn: number
	) => void;
}

/** Everything a posed merc's geometry has that a still one does not need. */
const POSED = ["normal", "position", "skinIndex", "skinWeight", "tangent"];

function isSkinned(mesh: Three.Mesh): mesh is Three.SkinnedMesh {
	return (mesh as Partial<Three.SkinnedMesh>).isSkinnedMesh === true;
}

/** A skinned mesh as its bones hold it now, in world space. */
function caught(
	THREE: typeof Three,
	mesh: Three.SkinnedMesh
): Three.BufferGeometry {
	const from = mesh.geometry;
	const position = from.getAttribute("position");
	const normal = from.getAttribute("normal");
	const still = new THREE.BufferGeometry();
	for (const [name, attribute] of Object.entries(from.attributes)) {
		if (!POSED.includes(name)) {
			still.setAttribute(name, attribute);
		}
	}
	still.setIndex(from.index);
	const points = new Float32Array(position.count * 3);
	const facings = new Float32Array(position.count * 3);
	const point = new THREE.Vector3();
	const facing = new THREE.Vector3();
	const tip = new THREE.Vector3();
	for (let i = 0; i < position.count; i += 1) {
		point.fromBufferAttribute(position, i);
		if (normal) {
			// The normal's tip goes through the bones too: what is between the
			// two points after is the normal, turned.
			facing.fromBufferAttribute(normal, i);
			tip.copy(point).add(facing);
			mesh.applyBoneTransform(i, tip);
			tip.applyMatrix4(mesh.matrixWorld);
		}
		mesh.applyBoneTransform(i, point);
		point.applyMatrix4(mesh.matrixWorld);
		point.toArray(points, i * 3);
		if (normal) {
			tip
				.sub(point)
				.normalize()
				.toArray(facings, i * 3);
		}
	}
	still.setAttribute("position", new THREE.BufferAttribute(points, 3));
	if (normal) {
		still.setAttribute("normal", new THREE.BufferAttribute(facings, 3));
	}
	return still;
}

/** The copies' own material: one that draws moving mercs as well as copies
 * would change shaders on every draw. The textures stay shared. */
function copied(material: Three.Material): Three.Material {
	const own = material.clone();
	own.onBeforeCompile = material.onBeforeCompile;
	own.customProgramCacheKey = material.customProgramCacheKey;
	return own;
}

/**
 * `count` still copies of a merc as he is posed now. He must stand on the
 * scene's origin, facing front; he can be disposed after, as what the copies
 * share with him (his textures) goes to the GPU again by itself.
 */
export function createSquad(
	THREE: typeof Three,
	scene: Three.Scene,
	merc: Three.Object3D,
	count: number
): Squad {
	merc.updateMatrixWorld(true);
	const meshes: Three.InstancedMesh[] = [];
	const bounds = new THREE.Box3();
	merc.traverse((child) => {
		if (!((child as Partial<Three.Mesh>).isMesh === true && child.visible)) {
			return;
		}
		const mesh = child as Three.Mesh;
		const still = isSkinned(mesh)
			? caught(THREE, mesh)
			: mesh.geometry.clone().applyMatrix4(mesh.matrixWorld);
		still.computeBoundingBox();
		if (still.boundingBox) {
			bounds.union(still.boundingBox);
		}
		const material = Array.isArray(mesh.material)
			? mesh.material.map(copied)
			: copied(mesh.material);
		const copies = new THREE.InstancedMesh(still, material, count);
		copies.frustumCulled = false;
		copies.renderOrder = mesh.renderOrder;
		meshes.push(copies);
		scene.add(copies);
	});
	const matrix = new THREE.Matrix4();
	return {
		dispose() {
			for (const mesh of meshes) {
				scene.remove(mesh);
				mesh.geometry.dispose();
				for (const material of [mesh.material].flat()) {
					for (const value of Object.values(material)) {
						if (value instanceof THREE.Texture) {
							value.dispose();
						}
					}
					material.dispose();
				}
				mesh.dispose();
			}
		},
		height: bounds.max.y,
		place(index, { x, y, z }, turn) {
			matrix.makeRotationY(turn).setPosition(x, y, z);
			for (const mesh of meshes) {
				mesh.setMatrixAt(index, matrix);
				mesh.instanceMatrix.needsUpdate = true;
			}
		},
	};
}
