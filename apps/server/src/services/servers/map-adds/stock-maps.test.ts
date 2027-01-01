import { expect, test } from "bun:test";

import { isStockMap } from "./stock-maps";

test("a name counts in any case; a new version is another map", () => {
	expect(isStockMap("KOTH_Viaduct")).toBe(true);
	expect(isStockMap("koth_viaduct_b2")).toBe(false);
});

test("the names are those of the game's own files", () => {
	expect(isStockMap("pl_hoodoo_final")).toBe(true);
	expect(isStockMap("pl_hoodoo")).toBe(false);
	expect(isStockMap("arena_perks")).toBe(true);
	expect(isStockMap("arena_parks")).toBe(false);
});
