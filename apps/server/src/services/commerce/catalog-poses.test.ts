// The shop's Poses (#1968): one kind for what is stored as three. And a kind
// asked for without its category.
// Requires the local replica set: bun test apps/server/src/services/commerce
import { describe, expect, test } from "bun:test";

import { listCatalog } from "./catalog";
import { makeItem, setupTestDb } from "./test-helpers";

setupTestDb("catalog-poses");

const probe = (name: string, id: string) =>
	makeItem({ function: `Site_Wardrobe:${id}`, name, type: "Site Look" });

const find = async (kind: "moving" | "pose" | "stance" | "still") => {
	const { items } = await listCatalog({
		category: "Site Look",
		kind,
		limit: 10,
		order: 1,
		page: 1,
		search: "Poseprobe",
	});
	return items.map((item) => item.name.replace("Poseprobe ", "")).sort();
};

describe("the kinds of pose in the shop's list", () => {
	test("Poses has all, Still and Moving their own", async () => {
		await probe("Poseprobe Winner", "stance-1");
		await probe("Poseprobe Snap", "avatar-solo-snap");
		// Looks the same as another pose, so it is not sold any more.
		await probe("Poseprobe Laugh", "avatar-laugh");
		await probe("Poseprobe Kazotsky", "taunt-kazotsky");
		await probe("Poseprobe Flames", "unusual-burning-flames");
		expect(await find("pose")).toEqual(["Kazotsky", "Snap", "Winner"]);
		expect(await find("moving")).toEqual(["Kazotsky", "Snap"]);
		expect(await find("still")).toEqual(["Winner"]);
		// Old links ask for a stored kind.
		expect(await find("stance")).toEqual(["Winner"]);
	});
});

describe("a kind without a category", () => {
	test("lists that kind only, not the whole shop", async () => {
		await probe("Kindonly Winner", "stance-2");
		await makeItem({ name: "Kindonly Drink" });
		await makeItem({ name: "Kindonly Counter", type: "Strangifier" });
		await makeItem({ name: "Kindonly Colour", type: "Paint Can" });
		const named = async (kind?: "hat" | "paint" | "pose" | "tool") => {
			const { items, total } = await listCatalog({
				category: "Any",
				kind,
				limit: 10,
				order: 1,
				page: 1,
				search: "Kindonly",
			});
			expect(total).toBe(items.length);
			return items.map((item) => item.name.replace("Kindonly ", ""));
		};
		expect(await named()).toEqual(["Colour", "Counter", "Drink", "Winner"]);
		expect(await named("tool")).toEqual(["Counter"]);
		expect(await named("paint")).toEqual(["Colour"]);
		expect(await named("pose")).toEqual(["Winner"]);
		expect(await named("hat")).toEqual([]);
	});
});
