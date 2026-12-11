import { describe, expect, test } from "bun:test";
import type { Material } from "three";
import {
	Box3,
	BoxGeometry,
	BufferAttribute,
	BufferGeometry,
	Color,
	Float32BufferAttribute,
	Group,
	InstancedInterleavedBuffer,
	InstancedMesh,
	InterleavedBufferAttribute,
	Matrix3,
	Matrix4,
	Mesh,
	MeshBasicMaterial,
	MeshStandardMaterial,
	Vector3,
} from "three";

import type { StageKit } from "../src/kit";
import { lightMap, surfaceLight } from "../src/map-light";
import { readProbes } from "../src/map-probes";
import { DIM, probeFile, WHITE } from "./probe-file";

// Only what the map's light takes from three.
const kit = {
	THREE: {
		Box3,
		BufferAttribute,
		BufferGeometry,
		Color,
		InstancedInterleavedBuffer,
		InterleavedBufferAttribute,
		Matrix3,
		Matrix4,
		MeshBasicMaterial,
		Vector3,
	},
} as unknown as StageKit;

/** A dim room at x -10 and a bright one at x 10, neither in the sun. */
const TWO_ROOMS = readProbes(
	probeFile([
		{ bytes: DIM, point: [-10, 1, 0], sun: false },
		{ bytes: WHITE, point: [10, 1, 0], sun: false },
	])
);

/** One mesh with a floor tile in each room, facing up: two copies of a
 * prop joined into one mesh, as the map converter writes them. */
function joinedProp(): Mesh {
	const geometry = new BufferGeometry();
	geometry.setAttribute(
		"position",
		new Float32BufferAttribute(
			[-10.5, 0, 0, -9.5, 0, 0, -10, 0, -1, 9.5, 0, 0, 10.5, 0, 0, 10, 0, -1],
			3
		)
	);
	geometry.setAttribute(
		"normal",
		new Float32BufferAttribute(new Array(6).fill([0, 1, 0]).flat(), 3)
	);
	return new Mesh(geometry, new MeshStandardMaterial());
}

describe("map light on props", () => {
	test("a surface takes the cube by its normal, plus the sun where it reaches", () => {
		const up = [0, 1, 0] as const;
		expect(
			surfaceLight(TWO_ROOMS, { cube: new Array(18).fill(1), sunlit: 0 }, up)
		).toEqual([1, 1, 1]);
		// The sun travels straight down: it lights a floor, not a wall.
		const sunny = { cube: new Array(18).fill(1), sunlit: 1 };
		expect(surfaceLight(TWO_ROOMS, sunny, up)).toEqual([3, 3, 3]);
		expect(surfaceLight(TWO_ROOMS, sunny, [1, 0, 0])).toEqual([1, 1, 1]);
	});

	test("a joined mesh is lit where each vertex stands, not at its middle", () => {
		const root = new Group();
		const mesh = joinedProp();
		root.add(mesh);
		lightMap(kit, root, null, TWO_ROOMS);
		const light = mesh.geometry.getAttribute("mlV");
		expect(light.count).toBe(6);
		for (let n = 0; n < 3; n += 1) {
			expect(light.getX(n)).toBeCloseTo(0.1, 2);
			expect(light.getX(n + 3)).toBeCloseTo(1, 2);
		}
		const material = mesh.material as Material;
		expect(material.type).toBe("MeshBasicMaterial");
		expect(material.customProgramCacheKey()).toBe("tf-map-prop-vertex");
	});

	test("a moved map keeps its props' light: it is baked in the map's space", () => {
		const root = new Group();
		root.position.set(100, 0, 0);
		root.rotation.y = Math.PI / 2;
		const mesh = joinedProp();
		root.add(mesh);
		lightMap(kit, root, null, TWO_ROOMS);
		const light = mesh.geometry.getAttribute("mlV");
		expect(light.getX(0)).toBeCloseTo(0.1, 2);
		expect(light.getX(3)).toBeCloseTo(1, 2);
	});

	test("each copy of an instanced prop takes the light at its own middle", () => {
		const root = new Group();
		const geometry = new BoxGeometry(1, 1, 1);
		const copies = new InstancedMesh(geometry, new MeshStandardMaterial(), 2);
		copies.setMatrixAt(0, new Matrix4().makeTranslation(-10, 1, 0));
		copies.setMatrixAt(1, new Matrix4().makeTranslation(10, 1, 0));
		root.add(copies);
		lightMap(kit, root, null, TWO_ROOMS);
		const first = copies.geometry.getAttribute("mlA");
		expect(first.getX(0)).toBeCloseTo(0.1, 2);
		expect(first.getX(1)).toBeCloseTo(1, 2);
		expect((copies.material as Material).customProgramCacheKey()).toBe(
			"tf-map-prop"
		);
	});
});
