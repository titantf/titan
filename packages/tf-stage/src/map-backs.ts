// What stands behind a map's walls. A TF2 map draws only the inside of its
// rooms: the roof over an underground room is not there from above, so a
// camera that looks down from high over the map sees through the missing
// ground into the room, a dark box hanging in the sky (#5072). Here the backs
// of the walls and ceilings are drawn too, but only into the depth: what lies
// behind one is not painted, and the sky shows in its place, as if the map
// ended there. A camera low in the map can stand behind a wall and see through
// its back, so a back hides only once the camera is well above it.

import type * as Three from "three";

import { eachMesh, materialsOf } from "./tree";

/** A face turned up more than this is a floor: its back shows only from
 * under the map, where no camera goes. */
const FLOOR = 0.5;
/** A face this level (up or down) tells where a room is in the plan. */
const LEVEL = 0.3;
/** Side of a cell of the plan, in metres. */
const CELL = 0.5;
/** Corners one job reads, and the most triangles one mesh holds: a slice of
 * idle time is not overrun and a mesh goes to the GPU within one frame. */
const CHUNK = 6000;
/** The squares beside a square, and those at its corners too. */
const SIDES = [
	[1, 0],
	[-1, 0],
	[0, 1],
	[0, -1],
] as const;
const AROUND = [...SIDES, [1, 1], [1, -1], [-1, 1], [-1, -1]] as const;
/** Drawn ahead of everything that could stand behind it. */
const FIRST = -1000;
/** Metres the camera must be above a back's top for it to hide things. */
const ABOVE = 10;
/** Backs are kept in layers this high (metres), hidden or not as one. */
const LAYER = 4;

/** The map from above, a square at a time: is the topmost face over it a
 * ceiling, seen from its back? */
interface Cell {
	ceiling: boolean;
	/** The lowest face there. */
	low: number;
	top: number;
	x: number;
	z: number;
}

/** Marks a level triangle (three corners from `at`) in the plan. */
function markPlan(
	plan: Map<string, Cell>,
	points: ArrayLike<number>,
	at: number,
	down: boolean
) {
	const p = (n: number) => points[at + n] ?? 0;
	const area = (p(3) - p(0)) * (p(8) - p(2)) - (p(5) - p(2)) * (p(6) - p(0));
	const cells = (a: number, b: number, c: number) => [
		Math.ceil(Math.min(a, b, c) / CELL - 0.5),
		Math.floor(Math.max(a, b, c) / CELL - 0.5),
	];
	const [x0 = 0, x1 = 0] = cells(p(0), p(3), p(6));
	const [z0 = 0, z1 = 0] = cells(p(2), p(5), p(8));
	for (let z = z0; z <= z1; z += 1) {
		for (let x = x0; x <= x1; x += 1) {
			const px = (x + 0.5) * CELL;
			const pz = (z + 0.5) * CELL;
			const a = ((p(3) - px) * (p(8) - pz) - (p(5) - pz) * (p(6) - px)) / area;
			const b = ((p(6) - px) * (p(2) - pz) - (p(8) - pz) * (p(0) - px)) / area;
			if (a < 0 || b < 0 || a + b > 1) {
				continue;
			}
			const y = a * p(1) + b * p(4) + (1 - a - b) * p(7);
			const key = `${x},${z}`;
			const cell = plan.get(key);
			if (!cell) {
				plan.set(key, { ceiling: down, low: y, top: y, x, z });
				continue;
			}
			cell.low = Math.min(cell.low, y);
			if (y > cell.top) {
				cell.top = y;
				cell.ceiling = down;
			}
		}
	}
}

/** The squares round a room with nothing of the map in them, each with the
 * height of the highest ceiling it touches. */
function roundRooms(plan: Map<string, Cell>): Map<string, Cell> {
	const round = new Map<string, Cell>();
	for (const { ceiling, low, top, x, z } of plan.values()) {
		if (!ceiling) {
			continue;
		}
		for (const [dx, dz] of AROUND) {
			const key = `${x + dx},${z + dz}`;
			const before = round.get(key)?.top ?? Number.NEGATIVE_INFINITY;
			if (!plan.has(key) && top > before) {
				round.set(key, { ceiling, low, top, x: x + dx, z: z + dz });
			}
		}
	}
	return round;
}

/** Walls to stand where a room has none: some rooms are open at the side,
 * with nothing of the map beyond. The ceiling grows one square past its edge
 * there and a wall goes down from it, facing the room, so it hides the room
 * from outside and nothing from inside. It goes down to the map's lowest
 * face, for a floor can be missing too. */
function missingWalls(plan: Map<string, Cell>): number[] {
	const walls: number[] = [];
	let bottom = Number.POSITIVE_INFINITY;
	for (const { low } of plan.values()) {
		bottom = Math.min(bottom, low);
	}
	const round = roundRooms(plan);
	for (const { top, x, z } of round.values()) {
		const [x0, x1] = [x * CELL, (x + 1) * CELL];
		const [z0, z1] = [z * CELL, (z + 1) * CELL];
		walls.push(x0, top, z0, x1, top, z0, x1, top, z1);
		walls.push(x0, top, z0, x1, top, z1, x0, top, z1);
		for (const [dx, dz] of SIDES) {
			const key = `${x + dx},${z + dz}`;
			if (plan.has(key) || round.has(key)) {
				continue;
			}
			// The square's side there, its ends in the order that turns the
			// wall's front to the room.
			const mx = (x + 0.5 + dx / 2) * CELL;
			const mz = (z + 0.5 + dz / 2) * CELL;
			const [ax, az] = [mx + (dz * CELL) / 2, mz - (dx * CELL) / 2];
			const [bx, bz] = [mx - (dz * CELL) / 2, mz + (dx * CELL) / 2];
			walls.push(ax, bottom, az, bx, bottom, bz, bx, top, bz);
			walls.push(ax, bottom, az, bx, top, bz, ax, top, az);
		}
	}
	return walls;
}

/** Collects the faces whose backs hide what is behind them: give it the
 * map's triangles (nine numbers each, front side counter-clockwise), then ask
 * for the walls the map leaves out. */
export function createBacks() {
	const plan = new Map<string, Cell>();
	return {
		/** The walls and ceilings among these triangles. */
		take(points: ArrayLike<number>): number[] {
			const kept: number[] = [];
			for (let at = 0; at + 8 < points.length; at += 9) {
				const p = (n: number) => points[at + n] ?? 0;
				const [ax, ay, az] = [p(3) - p(0), p(4) - p(1), p(5) - p(2)];
				const [bx, by, bz] = [p(6) - p(0), p(7) - p(1), p(8) - p(2)];
				const nx = ay * bz - az * by;
				const ny = az * bx - ax * bz;
				const nz = ax * by - ay * bx;
				const size = Math.hypot(nx, ny, nz);
				if (size === 0) {
					continue;
				}
				const up = ny / size;
				if (Math.abs(up) > LEVEL) {
					markPlan(plan, points, at, up < 0);
				}
				if (up < FLOOR) {
					for (let n = 0; n < 9; n += 1) {
						kept.push(p(n));
					}
				}
			}
			return kept;
		},
		walls: () => missingWalls(plan),
	};
}

/** Whether light passes the mesh's surface: glass, a fence, a sheet drawn
 * from both sides. */
function seeThrough(THREE: typeof Three, mesh: Three.Mesh): boolean {
	return materialsOf(mesh).some(
		(material) =>
			material.transparent ||
			material.alphaTest > 0 ||
			material.side !== THREE.FrontSide
	);
}

export interface MapBacks {
	/** Call before each frame, with where the camera is in the world: the
	 * backs far enough under it hide what is behind them. */
	follow: (camera: Three.Vector3) => void;
	/** The work that stands them, for idle time (idle.ts). */
	jobs: (() => void)[];
}

/** The backs of a map's walls: `root` is the map's GLB scene, which frees
 * them with all it holds. Only brushes count (they carry a lightmap's second
 * UV set): props are whole. */
export function createMapBacks(
	THREE: typeof Three,
	root: Three.Object3D
): MapBacks {
	root.updateMatrixWorld(true);
	const fromRoot = root.matrixWorld.clone().invert();
	const material = new THREE.MeshBasicMaterial({
		colorWrite: false,
		// A hair nearer, never further off: a wall that meets its ceiling's edge
		// from behind would show there as a thin dark line.
		polygonOffset: true,
		polygonOffsetFactor: -0.1,
		polygonOffsetUnits: -1,
		side: THREE.BackSide,
	});
	const backs = createBacks();
	const layers = new Map<number, number[]>();
	const standing: { mesh: Three.Mesh; top: number }[] = [];
	const eye = new THREE.Vector3();

	function stand(layer: number) {
		const points = layers.get(layer) ?? [];
		layers.delete(layer);
		if (points.length === 0) {
			return;
		}
		const geometry = new THREE.BufferGeometry();
		geometry.setAttribute(
			"position",
			new THREE.BufferAttribute(new Float32Array(points), 3)
		);
		const mesh = new THREE.Mesh(geometry, material);
		mesh.name = "map-backs";
		mesh.renderOrder = FIRST;
		// It is only there for the camera: no ray for light or floor meets it.
		mesh.raycast = () => undefined;
		root.add(mesh);
		mesh.updateMatrixWorld(true);
		standing.push({ mesh, top: layer * LAYER });
	}

	/** Puts triangles in the layers their tops are in. */
	function sort(points: number[]) {
		for (let at = 0; at < points.length; at += 9) {
			const triangle = points.slice(at, at + 9);
			const [, a = 0, , , b = 0, , , c = 0] = triangle;
			const layer = Math.ceil(Math.max(a, b, c) / LAYER);
			const list = layers.get(layer) ?? [];
			layers.set(layer, list);
			list.push(...triangle);
			if (list.length >= CHUNK * 9) {
				stand(layer);
			}
		}
	}

	function read(mesh: Three.Mesh, from: number, to: number) {
		const position = mesh.geometry.getAttribute("position");
		const { index } = mesh.geometry;
		const toRoot = fromRoot.clone().multiply(mesh.matrixWorld);
		const corner = new THREE.Vector3();
		const points: number[] = [];
		for (let n = from; n < to; n += 1) {
			corner
				.fromBufferAttribute(position, index ? index.getX(n) : n)
				.applyMatrix4(toRoot);
			points.push(corner.x, corner.y, corner.z);
		}
		sort(backs.take(points));
	}

	const jobs: (() => void)[] = [];
	eachMesh(root, (mesh) => {
		if (
			!(mesh.visible && mesh.geometry.getAttribute("uv1")) ||
			seeThrough(THREE, mesh)
		) {
			return;
		}
		const corners =
			mesh.geometry.index?.count ??
			mesh.geometry.getAttribute("position").count;
		for (let from = 0; from < corners; from += CHUNK) {
			jobs.push(() => read(mesh, from, Math.min(corners, from + CHUNK)));
		}
	});
	jobs.push(
		() => sort(backs.walls()),
		() => {
			for (const layer of [...layers.keys()]) {
				stand(layer);
			}
		}
	);
	return {
		follow(camera) {
			const { y } = root.worldToLocal(eye.copy(camera));
			for (const { mesh, top } of standing) {
				mesh.visible = y > top + ABOVE;
			}
		},
		jobs,
	};
}
