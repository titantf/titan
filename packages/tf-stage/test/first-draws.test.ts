import { describe, expect, test } from "bun:test";
import type { Mesh, Object3D, Scene } from "three";

import { createFirstDraws } from "../src/first-draws";

const THREE = await import("three");

/** A mesh with this many kilobytes of vertices. */
function meshOf(name: string, kilobytes = 1): Mesh {
	const geometry = new THREE.BufferGeometry();
	geometry.setAttribute(
		"position",
		new THREE.BufferAttribute(new Float32Array(kilobytes * 256), 1)
	);
	const mesh = new THREE.Mesh(geometry, new THREE.MeshBasicMaterial());
	mesh.name = name;
	mesh.position.set(5, 6, 7);
	return mesh;
}

/** What a frame draws: the visible meshes, as three walks a scene. */
function drawn(scene: Scene): Mesh[] {
	scene.updateMatrixWorld();
	const found: Mesh[] = [];
	const walk = (object: Object3D) => {
		if (!object.visible) {
			return;
		}
		if ((object as Partial<Mesh>).isMesh) {
			found.push(object as Mesh);
		}
		object.children.forEach(walk);
	};
	walk(scene);
	return found;
}

function hiddenMap(...meshes: Mesh[]) {
	const scene = new THREE.Scene();
	const map = new THREE.Group();
	map.visible = false;
	map.add(...meshes);
	scene.add(map);
	scene.updateMatrixWorld(true);
	return { draws: createFirstDraws(THREE, scene), map, scene };
}

/** Draws one frame and answers the names of the meshes in it. */
function frame(
	draws: ReturnType<typeof createFirstDraws>,
	scene: Scene
): string[] {
	const after = draws.next();
	const names = drawn(scene).map((mesh) => mesh.name);
	after();
	return names;
}

describe("createFirstDraws", () => {
	test("draws every mesh of a hidden map once, a few a frame", async () => {
		const names = Array.from({ length: 10 }, (_, n) => `m${n}`);
		const { draws, map, scene } = hiddenMap(...names.map((n) => meshOf(n)));
		const all = draws.run(map);
		const frames = [1, 2, 3].map(() => frame(draws, scene));
		await all;
		expect(frames.map((list) => list.length)).toEqual([4, 4, 2]);
		expect(frames.flat()).toEqual(names);
		expect(frame(draws, scene)).toEqual([]);
	});

	test("sends a big mesh in a frame of its own", async () => {
		const { draws, map, scene } = hiddenMap(
			meshOf("big", 900),
			meshOf("a", 200),
			meshOf("b", 200),
			meshOf("c", 200)
		);
		const all = draws.run(map);
		expect(frame(draws, scene)).toEqual(["big"]);
		expect(frame(draws, scene)).toEqual(["a", "b"]);
		expect(frame(draws, scene)).toEqual(["c"]);
		await all;
	});

	test("paints nothing, and leaves each mesh where it stands", async () => {
		const mesh = meshOf("wall");
		const { draws, map, scene } = hiddenMap(mesh);
		const all = draws.run(map);
		const after = draws.next();
		expect(drawn(scene)).toEqual([mesh]);
		expect(mesh.frustumCulled).toBe(false);
		expect(mesh.matrixWorld.elements.slice(0, 15).every((n) => n === 0)).toBe(
			true
		);
		after();
		await all;
		expect(mesh.parent).toBe(map);
		expect(mesh.frustumCulled).toBe(true);
		map.visible = true;
		scene.updateMatrixWorld();
		expect(mesh.matrixWorld.elements.slice(12, 15)).toEqual([5, 6, 7]);
	});

	test("leaves out what the map keeps hidden", async () => {
		const sheet = meshOf("underside");
		sheet.visible = false;
		const { draws, map, scene } = hiddenMap(sheet, meshOf("water"));
		const all = draws.run(map);
		expect(frame(draws, scene)).toEqual(["water"]);
		await all;
	});

	test("draws nothing more of a map that is going away", async () => {
		const { draws, map, scene } = hiddenMap(
			...Array.from({ length: 6 }, (_, n) => meshOf(`m${n}`))
		);
		const all = draws.run(map);
		frame(draws, scene);
		draws.stop();
		await all;
		expect(frame(draws, scene)).toEqual([]);
	});

	test("does not wait for a game that draws no frames", async () => {
		const { draws, map } = hiddenMap(meshOf("wall"));
		await draws.run(map);
	});
});
