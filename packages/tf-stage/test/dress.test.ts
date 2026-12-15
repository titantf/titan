import { describe, expect, test } from "bun:test";

import { bodygroupChoices, wearBodygroups } from "../src/bodygroups";
import { putOn, type StageItem } from "../src/dress";

const THREE = await import("three");

type Node = InstanceType<typeof THREE.Object3D>;

/** A class model with these body group meshes, as the GLB names them, and
 * the head bone items bonemerge to. */
function classModel(...parts: [group: string, choice: number][]) {
	const root = new THREE.Group();
	for (const [group, choice] of parts) {
		const node = new THREE.Group();
		node.name = `${group}/${choice}`;
		node.userData = { bodygroup: group, choice };
		root.add(node);
	}
	const head = new THREE.Bone();
	head.name = "bip_head";
	root.add(head);
	return root;
}

function shown(root: Node): string[] {
	return root.children
		.filter((child) => child.visible && child.userData.bodygroup)
		.map((c) => c.name);
}

const itemsOn = (root: Node) =>
	root.children.filter((child) => child.userData.stageItem).length;

const noLoad = () => Promise.reject(new Error("no model in this test"));

/** An item GLB's scene: one skinned mesh on its own head bone. */
function itemScene() {
	const scene = new THREE.Group();
	const bone = new THREE.Bone();
	bone.name = "bip_head";
	scene.add(bone);
	const geometry = new THREE.BufferGeometry();
	geometry.setAttribute(
		"position",
		new THREE.Float32BufferAttribute([0, 0, 0, 1, 0, 0, 0, 1, 0], 3)
	);
	geometry.setAttribute(
		"skinIndex",
		new THREE.Uint16BufferAttribute(new Array(12).fill(0), 4)
	);
	geometry.setAttribute(
		"skinWeight",
		new THREE.Float32BufferAttribute([1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0], 4)
	);
	const mesh = new THREE.SkinnedMesh(
		geometry,
		new THREE.MeshStandardMaterial()
	);
	mesh.bind(new THREE.Skeleton([bone]));
	scene.add(mesh);
	return { scene };
}

/** A loader whose answers the test settles: each model loads, fails, or
 * waits until told. Models are asked for as /a/models/<name>.glb. */
function loader(models: Record<string, "load" | "fail" | "wait">) {
	const waiting = new Map<string, { ok: () => void; fail: () => void }>();
	const load = (url: string) => {
		const name = url.replace("/a/models/", "").replace(".glb", "");
		const how = models[name] ?? "fail";
		if (how === "load") {
			return Promise.resolve(itemScene());
		}
		if (how === "fail") {
			return Promise.reject(new Error("404"));
		}
		return new Promise<{ scene: Node }>((resolve, reject) => {
			waiting.set(name, {
				fail: () => reject(new Error("404")),
				ok: () => resolve(itemScene()),
			});
		});
	};
	return { load, waiting };
}

describe("bodygroupChoices", () => {
	test("takes what items set, the highest when two set one group", () => {
		const items: StageItem[] = [
			{ bodygroups: { hat: 1 }, model: "" },
			{ bodygroups: { hands: 2, hat: 0 }, model: "" },
		];
		expect([...bodygroupChoices(items.map((item) => item.bodygroups))]).toEqual(
			[
				["hat", 1],
				["hands", 2],
			]
		);
	});
});

describe("putOn body groups", () => {
	test("a bare merc shows only each group's choice 0", async () => {
		const spy = classModel(["spy", 0], ["spyMask", 1]);
		await putOn(THREE, noLoad, "/a", spy, []);
		expect(shown(spy)).toEqual(["spy/0"]);
	});

	test("an item shows its choice and blanks the others; undress goes back to stock", async () => {
		const heavy = classModel(["heavy", 0], ["hands", 0], ["hands", 2]);
		const dressed = await putOn(THREE, noLoad, "/a", heavy, [
			{ bodygroups: { hands: 2 }, model: "" },
		]);
		expect(shown(heavy)).toEqual(["heavy/0", "hands/2"]);
		dressed.undress();
		expect(shown(heavy)).toEqual(["heavy/0", "hands/0"]);
	});

	test("a choice the model has no mesh for hides the group", async () => {
		const soldier = classModel(["soldier", 0], ["hat", 0]);
		await putOn(THREE, noLoad, "/a", soldier, [
			{ bodygroups: { hat: 1 }, model: "" },
		]);
		expect(shown(soldier)).toEqual(["soldier/0"]);
	});
});

describe("putOn: body groups only for models that are on", () => {
	test("a hat whose model fails to load leaves the hair on", async () => {
		const soldier = classModel(["soldier", 0], ["hat", 0]);
		const { load } = loader({ helm: "fail" });
		await putOn(THREE, load, "/a", soldier, [
			{ bodygroups: { hat: 1 }, model: "helm" },
		]);
		expect(shown(soldier)).toEqual(["soldier/0", "hat/0"]);
		expect(itemsOn(soldier)).toBe(0);
	});

	test("a mask whose model fails to load leaves the head on", async () => {
		const pyro = classModel(["pyro", 0], ["head", 0], ["hat", 0]);
		const { load } = loader({ cap: "load", mask: "fail" });
		await putOn(THREE, load, "/a", pyro, [
			{ bodygroups: { hat: 1, head: 1 }, model: "mask" },
			{ bodygroups: { hat: 1 }, model: "cap" },
		]);
		// The cap is on and hides the hat group; the head stays.
		expect(shown(pyro)).toEqual(["pyro/0", "head/0"]);
		expect(itemsOn(pyro)).toBe(1);
	});

	test("undress takes the groups off with the models, once", async () => {
		const soldier = classModel(["soldier", 0], ["hat", 0]);
		const { load } = loader({ helm: "load" });
		const dressed = await putOn(THREE, load, "/a", soldier, [
			{ bodygroups: { hat: 1 }, model: "helm" },
		]);
		expect(shown(soldier)).toEqual(["soldier/0"]);
		dressed.undress();
		dressed.undress();
		expect(shown(soldier)).toEqual(["soldier/0", "hat/0"]);
		expect(itemsOn(soldier)).toBe(0);
	});

	test("two items hide one group: undressing one keeps it hidden", async () => {
		const pyro = classModel(["pyro", 0], ["head", 0], ["hat", 0]);
		const { load } = loader({ cap: "load", mask: "load" });
		const mask = await putOn(THREE, load, "/a", pyro, [
			{ bodygroups: { hat: 1, head: 1 }, model: "mask" },
		]);
		const cap = await putOn(THREE, load, "/a", pyro, [
			{ bodygroups: { hat: 1 }, model: "cap" },
		]);
		expect(shown(pyro)).toEqual(["pyro/0"]);
		mask.undress();
		expect(shown(pyro)).toEqual(["pyro/0", "head/0"]);
		cap.undress();
		expect(shown(pyro)).toEqual(["pyro/0", "head/0", "hat/0"]);
	});

	test("wearBodygroups: taking one item off twice leaves the other alone", () => {
		const soldier = classModel(["hat", 0], ["grenades", 0]);
		const helm = wearBodygroups(soldier, { hat: 1 });
		wearBodygroups(soldier, { grenades: 1 });
		helm();
		helm();
		expect(shown(soldier)).toEqual(["hat/0"]);
	});
});

describe("putOn: an item swapped while it still loads", () => {
	test("a slow hat that fails after the swap leaves nothing behind", async () => {
		const soldier = classModel(["soldier", 0], ["hat", 0], ["grenades", 0]);
		const { load, waiting } = loader({ helm: "wait", pouch: "load" });
		const first = putOn(THREE, load, "/a", soldier, [
			{ bodygroups: { hat: 1 }, model: "helm" },
		]);
		const second = await putOn(THREE, load, "/a", soldier, [
			{ bodygroups: { grenades: 1 }, model: "pouch" },
		]);
		waiting.get("helm")?.fail();
		(await first).undress();
		expect(shown(soldier)).toEqual(["soldier/0", "hat/0"]);
		second.undress();
		expect(shown(soldier)).toEqual(["soldier/0", "hat/0", "grenades/0"]);
	});

	test("a slow hat that loads after the swap goes with the old dress", async () => {
		const soldier = classModel(["soldier", 0], ["hat", 0], ["grenades", 0]);
		const { load, waiting } = loader({ helm: "wait", pouch: "load" });
		const first = putOn(THREE, load, "/a", soldier, [
			{ bodygroups: { hat: 1 }, model: "helm" },
		]);
		const second = await putOn(THREE, load, "/a", soldier, [
			{ bodygroups: { grenades: 1 }, model: "pouch" },
		]);
		expect(shown(soldier)).toEqual(["soldier/0", "hat/0"]);
		waiting.get("helm")?.ok();
		const old = await first;
		expect(shown(soldier)).toEqual(["soldier/0"]);
		old.undress();
		// Only the new dress is left: its pouch still hides the grenades.
		expect(shown(soldier)).toEqual(["soldier/0", "hat/0"]);
		expect(itemsOn(soldier)).toBe(1);
		second.undress();
		expect(itemsOn(soldier)).toBe(0);
	});
});
