import { describe, expect, test } from "bun:test";
import {
	BackSide,
	BufferAttribute,
	BufferGeometry,
	DoubleSide,
	Float32BufferAttribute,
	FrontSide,
	Group,
	type Material,
	Mesh,
	MeshBasicMaterial,
	type Object3D,
	Raycaster,
	Triangle,
	Vector3,
} from "three";

import type { StageKit } from "../src/kit";
import { createBacks, createMapBacks } from "../src/map-backs";

// Only what the backs take from three.
const THREE = {
	BackSide,
	BufferAttribute,
	BufferGeometry,
	FrontSide,
	Mesh,
	MeshBasicMaterial,
	Vector3,
} as unknown as StageKit["THREE"];

type Point = [number, number, number];

/** Two triangles with the corners in the order the front sees them turn
 * left. */
function sheet(a: Point, b: Point, c: Point, d: Point): number[] {
	return [a, b, c, a, c, d].flat();
}

/** A room 4 m wide, long and high, its faces turned inwards. */
const FLOOR = sheet([0, 0, 0], [0, 0, 4], [4, 0, 4], [4, 0, 0]);
const CEILING = sheet([0, 4, 0], [4, 4, 0], [4, 4, 4], [0, 4, 4]);
const WALLS = [
	...sheet([0, 0, 0], [4, 0, 0], [4, 4, 0], [0, 4, 0]),
	...sheet([4, 0, 4], [0, 0, 4], [0, 4, 4], [4, 4, 4]),
	...sheet([0, 0, 4], [0, 0, 0], [0, 4, 0], [0, 4, 4]),
	...sheet([4, 0, 0], [4, 0, 4], [4, 4, 4], [4, 4, 0]),
];

function brush(points: number[], material: Material): Mesh {
	const geometry = new BufferGeometry();
	geometry.setAttribute("position", new Float32BufferAttribute(points, 3));
	geometry.setAttribute(
		"uv1",
		new Float32BufferAttribute(new Array((points.length / 3) * 2), 2)
	);
	return new Mesh(geometry, material);
}

function standBacks(root: Object3D) {
	const backs = createMapBacks(THREE, root);
	for (const job of backs.jobs) {
		job();
	}
	return {
		...backs,
		meshes: () =>
			root.children.filter(
				(child): child is Mesh => child.name === "map-backs"
			),
	};
}

describe("the backs of a map's walls", () => {
	test("walls and ceilings hide what is behind them, floors do not", () => {
		const backs = createBacks();
		expect(backs.take(FLOOR)).toEqual([]);
		expect(backs.take(CEILING)).toEqual(CEILING);
		expect(backs.take(WALLS)).toEqual(WALLS);
	});

	test("a room open at the side gets walls that face it, down to its floor", () => {
		const backs = createBacks();
		backs.take([...FLOOR, ...CEILING]);
		const walls = backs.walls();
		const middle = new Vector3(2, 2, 2);
		const upright: number[] = [];
		for (let at = 0; at < walls.length; at += 9) {
			const [a, b, c] = [0, 3, 6].map((n) =>
				new Vector3().fromArray(walls, at + n)
			) as [Vector3, Vector3, Vector3];
			const face = new Triangle(a, b, c);
			const normal = face.getNormal(new Vector3());
			const toRoom = middle.clone().sub(face.getMidpoint(new Vector3()));
			expect(normal.dot(toRoom)).toBeGreaterThan(0);
			if (Math.abs(normal.y) < 0.1) {
				upright.push(a.y, b.y, c.y);
			}
		}
		expect(Math.min(...upright)).toBeCloseTo(0);
		expect(Math.max(...upright)).toBeCloseTo(4);
	});

	test("ground beside a room needs no wall there", () => {
		const backs = createBacks();
		backs.take(CEILING);
		backs.take(sheet([-9, 0, -9], [-9, 0, 13], [13, 0, 13], [13, 0, -9]));
		expect(backs.walls()).toEqual([]);
	});

	test("they hide only from a camera well above them", () => {
		const root = new Group();
		root.add(brush([...FLOOR, ...CEILING, ...WALLS], new MeshBasicMaterial()));
		const map = new Group();
		map.position.y = -100;
		map.add(root);
		const { follow, meshes } = standBacks(root);
		expect(meshes().length).toBeGreaterThan(0);
		follow(new Vector3(2, -98, 2));
		expect(meshes().some((mesh) => mesh.visible)).toBe(false);
		follow(new Vector3(2, -60, 2));
		expect(meshes().every((mesh) => mesh.visible)).toBe(true);
	});

	test("no ray meets them, and they paint nothing", () => {
		const root = new Group();
		root.add(brush(CEILING, new MeshBasicMaterial()));
		const { meshes } = standBacks(root);
		const down = new Raycaster(new Vector3(2, 9, 2), new Vector3(0, -1, 0));
		expect(down.intersectObject(root, true)).toEqual([]);
		for (const { material } of meshes()) {
			expect((material as Material).colorWrite).toBe(false);
			// Pushed back instead, it would leave a line at a wall's top.
			expect((material as Material).polygonOffsetFactor).toBeLessThan(0);
		}
	});

	test("glass and props are left out", () => {
		const root = new Group();
		root.add(brush(CEILING, new MeshBasicMaterial({ transparent: true })));
		root.add(brush(CEILING, new MeshBasicMaterial({ side: DoubleSide })));
		const prop = brush(CEILING, new MeshBasicMaterial());
		prop.geometry.deleteAttribute("uv1");
		root.add(prop);
		expect(standBacks(root).meshes()).toEqual([]);
	});
});
