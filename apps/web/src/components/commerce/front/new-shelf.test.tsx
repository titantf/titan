/// <reference types="bun" />

// New items share their first words ("Dispenser Music: ..."), so a cut name
// says nothing: the shelf shows it whole (#5073).
import { expect, test } from "bun:test";
import type { ShopFront } from "@hype/contracts/shop-front";

import { renderWithSwitches } from "@/lib/testing/render-with-switches";

import { NewShelf } from "./new-shelf";

const NAME = "Dispenser Music: Rhythm Heaven Fever - Karate Man 2 (JP)";
const ITEM: ShopFront["newItems"][number] = {
	creator: null,
	description: "",
	featured: false,
	id: "1",
	image: "/assets/items/hat.png",
	legacyId: null,
	levelRange: null,
	name: NAME,
	parentId: null,
	previewable: false,
	price: 100,
	quality: "Unique",
	sale: 0,
	salePrice: 100,
	type: "Dispenser Music",
	typeExplanation: null,
};
const NAME_CLASSES =
	/<span class="([^"]*)">Dispenser Music: Rhythm Heaven Fever - Karate Man 2 \(JP\)</;

test("the whole name is on a new item's tile", () => {
	const html = renderWithSwitches(
		<NewShelf
			items={[ITEM]}
			newIds={new Set<string>()}
			onInspect={() => undefined}
		/>,
		null
	);
	const [, classes = ""] = html.match(NAME_CLASSES) ?? [];
	expect(classes).toContain("wrap-anywhere");
	expect(classes).not.toContain("line-clamp");
});
