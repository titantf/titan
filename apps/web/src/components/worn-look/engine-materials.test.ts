import { describe, expect, test } from "bun:test";
import { Group, Object3D } from "three";
import type { GLTF } from "three/addons/loaders/GLTFLoader.js";

import { type Owned, prepare } from "./engine-materials";

/** A model with the bodygroup "star", off and on, that goes with skin 2. */
function badge(): { gltf: GLTF; shown: () => string[] } {
	const scene = new Group();
	for (const choice of [0, 1]) {
		const node = new Object3D();
		node.userData = { bodygroup: "star", choice };
		scene.add(node);
	}
	const json = { extras: { skinGroups: { 2: { star: 1 } } } };
	return {
		gltf: { parser: { json }, scene } as unknown as GLTF,
		shown: () =>
			scene.children
				.filter((node) => node.visible)
				.map(({ userData }) => `${userData.bodygroup} ${userData.choice}`),
	};
}

describe("the bodygroups of a model", () => {
	const owned = {} as Owned;

	test("a skin shows those that go with it (#2673)", async () => {
		const { gltf, shown } = badge();
		await prepare(gltf, 2, {}, undefined, owned);
		expect(shown()).toEqual(["star 1"]);
		await prepare(gltf, 0, {}, undefined, owned);
		expect(shown()).toEqual(["star 0"]);
	});

	test("what is asked for goes first", async () => {
		const { gltf, shown } = badge();
		await prepare(gltf, 2, { star: 0 }, undefined, owned);
		expect(shown()).toEqual(["star 0"]);
	});
});
