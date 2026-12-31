// A hidden map's meshes drawn for the first time ahead of the frame that
// shows it, a few a frame (#5026). three sends a mesh's vertices to the GPU
// when it is first drawn, not when its shaders compile or its textures
// upload, and the browser finishes a shader for the mesh's vertex layout
// then too. For a whole map at once that is megabytes in one frame, and the
// game stands still for it. Here each mesh is put in a frame the game draws
// anyway, shrunk to a point: the GPU gets all of it and paints nothing.

import type * as Three from "three";

/** Meshes first drawn in one frame, at the most. */
const MESHES = 4;
/** Bytes of vertices sent in one frame; a bigger mesh goes alone. */
const BYTES = 256 * 1024;
/** With no frame drawn for this long (the game is scrolled away), the rest
 * is left for the frame that shows the map. */
const NO_FRAMES_MS = 1000;

type AnyAttribute =
	| Three.BufferAttribute
	| Three.InterleavedBufferAttribute
	| null
	| undefined;

export interface FirstDraws {
	/** Puts the next few meshes in the frame about to be drawn; call the
	 * answer once it is drawn. */
	next: () => () => void;
	/** Draws every mesh under a hidden root once, over the coming frames;
	 * resolves when all are, or when it was stopped. */
	run: (root: Three.Object3D) => Promise<void>;
	/** Forgets the meshes still waiting: their map is going away. */
	stop: () => void;
}

interface Waiting {
	done: () => void;
	meshes: Three.Mesh[];
	/** Buffers already sent: meshes can share them. */
	sent: Set<unknown>;
	timer: ReturnType<typeof setTimeout>;
}

const nothing = () => undefined;

/** The meshes that will show once `root` does. */
function meshesToShow(root: Three.Object3D): Three.Mesh[] {
	const found: Three.Mesh[] = [];
	const visit = (object: Three.Object3D) => {
		if ((object as Partial<Three.Mesh>).isMesh) {
			found.push(object as Three.Mesh);
		}
	};
	if (root.visible) {
		root.traverseVisible(visit);
		return found;
	}
	for (const child of root.children) {
		child.traverseVisible(visit);
	}
	return found;
}

/** Bytes a mesh sends when it is first drawn, without the buffers `sent`
 * already has; adds its own to them. */
function takeBytes(mesh: Three.Mesh, sent: Set<unknown>): number {
	const { geometry } = mesh;
	const { instanceColor, instanceMatrix } =
		mesh as Partial<Three.InstancedMesh>;
	const all: AnyAttribute[] = [
		...Object.values(geometry.attributes),
		geometry.index,
		instanceMatrix,
		instanceColor,
	];
	let bytes = 0;
	for (const attribute of all) {
		if (!attribute) {
			continue;
		}
		const buffer = "data" in attribute ? attribute.data : attribute;
		if (!sent.has(buffer)) {
			sent.add(buffer);
			bytes += buffer.array.byteLength;
		}
	}
	return bytes;
}

export function createFirstDraws(
	THREE: typeof Three,
	scene: Three.Scene
): FirstDraws {
	const holder = new THREE.Group();
	holder.name = "first-draws";
	scene.add(holder);
	const point = new THREE.Matrix4().makeScale(0, 0, 0);
	let waiting: Waiting | null = null;

	function finish() {
		const over = waiting;
		waiting = null;
		if (over) {
			clearTimeout(over.timer);
			over.done();
		}
	}

	/** The next meshes that fit in one frame, taken off the list. */
	function take(from: Waiting): Three.Mesh[] {
		const batch: Three.Mesh[] = [];
		let bytes = 0;
		while (batch.length < MESHES && bytes < BYTES) {
			const mesh = from.meshes.pop();
			if (!mesh) {
				break;
			}
			bytes += takeBytes(mesh, from.sent);
			batch.push(mesh);
		}
		return batch;
	}

	return {
		next() {
			const mine = waiting;
			if (!mine) {
				return nothing;
			}
			clearTimeout(mine.timer);
			mine.timer = setTimeout(finish, NO_FRAMES_MS);
			const batch = take(mine);
			const before = batch.map((mesh) => ({
				auto: mesh.matrixWorldAutoUpdate,
				culled: mesh.frustumCulled,
				matrix: mesh.matrixWorld,
			}));
			for (const mesh of batch) {
				mesh.frustumCulled = false;
				mesh.matrixWorldAutoUpdate = false;
				mesh.matrixWorld = point;
			}
			// Listed here for one frame only: each keeps its place in its map.
			holder.children = batch;
			return () => {
				holder.children = [];
				batch.forEach((mesh, n) => {
					const was = before[n];
					if (was) {
						mesh.frustumCulled = was.culled;
						mesh.matrixWorldAutoUpdate = was.auto;
						mesh.matrixWorld = was.matrix;
					}
				});
				if (waiting === mine && mine.meshes.length === 0) {
					finish();
				}
			};
		},
		run(root) {
			finish();
			const meshes = meshesToShow(root).reverse();
			if (meshes.length === 0) {
				return Promise.resolve();
			}
			return new Promise((done) => {
				waiting = {
					done,
					meshes,
					sent: new Set(),
					timer: setTimeout(finish, NO_FRAMES_MS),
				};
			});
		},
		stop: finish,
	};
}
