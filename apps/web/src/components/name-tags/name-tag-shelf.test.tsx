/// <reference types="bun" />
// A name tag for sale in the picker (#1525): its words and its price show,
// before anything is bought.
import { describe, expect, test } from "bun:test";

import type { ShopItem } from "@/components/commerce/types";
import {
	allSwitches,
	renderWithSwitches,
} from "@/lib/testing/render-with-switches";

import { NameTagShelf, SaleTile } from "./name-tag-shelf";

const TAG: ShopItem = {
	description: "",
	effect: "#FF8800",
	featured: false,
	id: "65f000000000000000000001",
	image: "",
	legacyId: 100,
	name: "[Medic]",
	previewable: false,
	price: 60_000,
	quality: "Common",
	sale: 0,
	salePrice: 50_000,
	type: "Name Tag",
};

const nothing = () => undefined;

describe("name tags for sale in a picker", () => {
	test("a tile shows the tag's words and the price it sells for", () => {
		const html = renderWithSwitches(
			<SaleTile item={TAG} onOpen={nothing} />,
			allSwitches(true)
		);
		expect(html).toContain("Medic");
		expect(html).toContain("$500.00 credits");
	});
	test("says what is missing, with the Market still there to browse", () => {
		const html = renderWithSwitches(
			<NameTagShelf
				note="Press one to see it and buy it."
				onOpen={nothing}
				title="You do not own a name tag yet."
			/>,
			allSwitches(true)
		);
		expect(html).toContain("You do not own a name tag yet.");
		expect(html).toContain('href="/market"');
	});
});
