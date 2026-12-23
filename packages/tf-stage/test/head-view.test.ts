import { describe, expect, test } from "bun:test";

import { ITEM_MARK } from "../src/dress";
import { cutHead, headFrame } from "../src/head-view";

const THREE = await import("three");

type Bone = InstanceType<typeof THREE.Bone>;

const HEIGHT = 80;
const HEAD_AT = 70;
const NECK_AT = 60;

function bone(name: string, y: number): Bone {
	const made = new THREE.Bone();
	made.name = name;
	made.position.y = y;
	return made;
}

/** A mesh of upright triangles, each around a height and moving with one
 * bone of the skeleton. */
function skinned(triangles: { at: number; on: number; x?: number }[]) {
	const spots: number[] = [];
	const index: number[] = [];
	const weight: number[] = [];
	for (const { at, on, x = 0 } of triangles) {
		spots.push(x - 5, at, 0, x + 5, at, 0, x, at + 6, 3);
		for (let corner = 0; corner < 3; corner += 1) {
			index.push(on, 0, 0, 0);
			weight.push(1, 0, 0, 0);
		}
	}
	const geometry = new THREE.BufferGeometry();
	geometry.setAttribute("position", new THREE.Float32BufferAttribute(spots, 3));
	geometry.setAttribute("skinIndex", new THREE.Uint16BufferAttribute(index, 4));
	geometry.setAttribute(
		"skinWeight",
		new THREE.Float32BufferAttribute(weight, 4)
	);
	return new THREE.SkinnedMesh(geometry, new THREE.MeshBasicMaterial());
}

/** A merc whose head is a little off the axis: a body with a face, a hat on
 * his head and a coat on his pelvis. */
function merc() {
	const pelvis = bone("bip_pelvis", 40);
	const neck = bone("bip_neck", NECK_AT - 40);
	const head = bone("bip_head", HEAD_AT - NECK_AT);
	head.position.x = 4;
	pelvis.add(neck);
	neck.add(head);
	const body = skinned([
		{ at: 40, on: 0 },
		{ at: HEAD_AT, on: 2, x: 4 },
	]);
	const hat = skinned([{ at: 78, on: 2, x: 4 }]);
	const coat = skinned([{ at: 45, on: 0 }]);
	hat.userData[ITEM_MARK] = true;
	coat.userData[ITEM_MARK] = true;
	const root = new THREE.Group();
	root.add(pelvis, body, hat, coat);
	root.updateMatrixWorld(true);
	const skeleton = new THREE.Skeleton([pelvis, neck, head]);
	for (const mesh of [body, hat, coat]) {
		mesh.bind(skeleton);
	}
	return { body, coat, hat, head, root };
}

describe("cutHead", () => {
	test("keeps the face and what is worn on the head, and nothing below", () => {
		const { body, coat, hat, head, root } = merc();
		const shared = body.geometry;
		const view = cutHead(THREE, { head, height: HEIGHT, root }, 0);
		expect(view).not.toBeNull();
		expect(hat.visible).toBe(true);
		expect(coat.visible).toBe(false);
		// The face's triangle only, on a copy of the shared shape.
		expect(body.geometry).not.toBe(shared);
		expect([...(body.geometry.index?.array ?? [])]).toEqual([3, 4, 5]);
		expect(shared.index).toBeNull();
	});

	test("stands the head over the axis and measures it with the hat", () => {
		const { head, root } = merc();
		const view = cutHead(THREE, { head, height: HEIGHT, root }, 0);
		expect(head.getWorldPosition(new THREE.Vector3()).x).toBeCloseTo(0);
		expect(view?.cut).toBeCloseTo(63);
		expect(view?.top).toBeCloseTo(84);
		expect(view?.seen.left).toBeCloseTo(-5);
		expect(view?.seen.right).toBeCloseTo(5);
		expect(view?.seen.front).toBeCloseTo(3);
	});

	test("frees its own shape and never the loaded model's", () => {
		const { body, head, root } = merc();
		const freed: string[] = [];
		body.geometry.addEventListener("dispose", () => freed.push("shared"));
		const view = cutHead(THREE, { head, height: HEIGHT, root }, 0);
		body.geometry.addEventListener("dispose", () => freed.push("cut"));
		view?.release();
		expect(freed).toEqual(["cut"]);
	});

	test("leaves a model without a head bone as he was", () => {
		const { coat, root } = merc();
		expect(cutHead(THREE, { head: null, height: HEIGHT, root }, 0)).toBeNull();
		expect(coat.visible).toBe(true);
	});
});

describe("headFrame", () => {
	const view = {
		cut: 60,
		reach: 10,
		seen: { front: 4, left: -6, right: 2 },
		top: 80,
	};
	const input = { aspect: 1, effect: false, fov: 24, scale: 0.01 };

	test("a still looks at the middle of the head as it stands", () => {
		const still = headFrame(view, { ...input, turns: false });
		expect(still.x).toBeCloseTo(-0.02);
		expect(still.y).toBeCloseTo(0.7);
	});

	test("a head that turns stays centred and fits any way round", () => {
		const still = headFrame(view, { ...input, turns: false });
		const turning = headFrame(view, { ...input, turns: true });
		expect(turning.x).toBeCloseTo(0);
		expect(turning.distance).toBeGreaterThan(still.distance);
	});

	test("an unusual effect gets room over the crown", () => {
		const plain = headFrame(view, { ...input, turns: false });
		const effect = headFrame(view, { ...input, effect: true, turns: false });
		expect(effect.y).toBeGreaterThan(plain.y);
		expect(effect.distance).toBeGreaterThan(plain.distance);
	});
});
