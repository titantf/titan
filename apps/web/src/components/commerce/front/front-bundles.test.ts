import { expect, test } from "bun:test";
import type { ShopBundle } from "@hype/contracts/shop-bundles";

import { frontBundles, THEMES_SHOWN } from "./front-bundles";

const bundle = (id: string, theme: string | null): ShopBundle => ({
	description: "",
	fullPrice: 200,
	id,
	items: [],
	name: id,
	price: 100,
	slug: id,
	theme,
});

test("the front page gets every staff bundle and the themes it shows", () => {
	const themes = Array.from({ length: THEMES_SHOWN + 3 }, (_, i) =>
		bundle(`theme-${i}`, `theme-${i}`)
	);
	const staff = [bundle("starter", null), bundle("winter", null)];
	expect(
		frontBundles({ bundles: [...themes, ...staff] }).bundles.map((b) => b.id)
	).toEqual([
		"starter",
		"winter",
		...themes.slice(0, THEMES_SHOWN).map((b) => b.id),
	]);
	// Known to be none is an answer too: no shelf, and no place held for one.
	expect(frontBundles({ bundles: [] })).toEqual({ bundles: [] });
});
