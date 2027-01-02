/// <reference types="bun" />
// The collection book says which of its items play a sound, so their tiles get
// a play button (#7062).
import { expect, test } from "bun:test";

import type { CatalogItem } from "./catalog-cache";
import { sectionMembers } from "./collection-sections";

test("a sound item of the book has its type, and no other item has", () => {
	const item = (id: string, type: string) =>
		[
			id,
			{ _id: id, function: "748", name: id, price: 100, quality: "Rare", type },
		] as unknown as [string, CatalogItem];
	const members = sectionMembers(
		new Map([item("cry", "Battle Call"), item("tag", "Name Tag")])
	).flat();
	const typeOf = (id: string) =>
		members.find(({ itemId }) => itemId === id)?.soundType;
	expect(members.map(({ itemId }) => itemId).sort()).toEqual(["cry", "tag"]);
	expect(typeOf("cry")).toBe("Battle Call");
	expect(typeOf("tag")).toBeUndefined();
});
