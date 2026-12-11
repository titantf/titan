import { describe, expect, test } from "bun:test";
import type { StageItem } from "../src/dress";
import { bodygroupChoices, putOn } from "../src/dress";

const THREE = await import("three");

/** A class model with these body group meshes, as the GLB names them. */
function classModel(...parts: [group: string, choice: number][]) {
	const root = new THREE.Group();
	for (const [group, choice] of parts) {
		const node = new THREE.Group();
		node.name = `${group}/${choice}`;
		node.userData = { bodygroup: group, choice };
		root.add(node);
	}
	return root;
}

function shown(root: InstanceType<typeof THREE.Group>): string[] {
	return root.children.filter((child) => child.visible).map((c) => c.name);
}

const noLoad = () => Promise.reject(new Error("no model in this test"));

describe("bodygroupChoices", () => {
	test("takes what items set, the highest when two set one group", () => {
		const items: StageItem[] = [
			{ bodygroups: { hat: 1 }, model: "" },
			{ bodygroups: { hands: 2, hat: 0 }, model: "" },
		];
		expect([...bodygroupChoices(items)]).toEqual([
			["hat", 1],
			["hands", 2],
		]);
	});
});

describe("putOn body groups", () => {
	test("a bare merc shows only each group's choice 0", async () => {
		const spy = classModel(["spy", 0], ["spyMask", 1]);
		await putOn(THREE, noLoad, "/a", spy, []);
		expect(shown(spy)).toEqual(["spy/0"]);
	});

	test("an item shows its choice and blanks the others; undress undoes it", async () => {
		const heavy = classModel(["heavy", 0], ["hands", 0], ["hands", 2]);
		const dressed = await putOn(THREE, noLoad, "/a", heavy, [
			{ bodygroups: { hands: 2 }, model: "" },
		]);
		expect(shown(heavy)).toEqual(["heavy/0", "hands/2"]);
		dressed.undress();
		expect(shown(heavy)).toEqual(["heavy/0", "hands/0", "hands/2"]);
	});

	test("a choice the model has no mesh for hides the group", async () => {
		const soldier = classModel(["soldier", 0], ["hat", 0]);
		await putOn(THREE, noLoad, "/a", soldier, [
			{ bodygroups: { hat: 1 }, model: "" },
		]);
		expect(shown(soldier)).toEqual(["soldier/0"]);
	});
});
