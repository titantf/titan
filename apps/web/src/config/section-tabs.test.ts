import { expect, test } from "bun:test";

import { sectionAt } from "./section-tabs";

test("your wishlist is a page of the Inventory, right after Collection (#4987)", () => {
	const section = sectionAt("/wishlist");
	expect(section?.title).toBe("Inventory");
	expect(section?.pages.slice(0, 3).map((page) => page.title)).toEqual([
		"Inventory",
		"Collection",
		"Wishlist",
	]);
});
