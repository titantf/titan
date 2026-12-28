/// <reference types="bun" />
import { describe, expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";

import { ShopEmpty } from "./shop-empty";

const html = (props: Partial<Parameters<typeof ShopEmpty>[0]>) =>
	renderToStaticMarkup(
		<ShopEmpty
			category="Any"
			favouritesOnly={false}
			onEverything={() => undefined}
			search=""
			siteMatches={false}
			{...props}
		/>
	);

const BACK = "Show all shop items";

describe("a shop grid with nothing in it", () => {
	test("names the words that found nothing, not an item type", () => {
		const page = html({ search: "zzqq" });
		expect(page).toContain("No shop items match “zzqq”");
		expect(page).not.toContain("item type");
		expect(page).toContain(BACK);
	});

	test("says to look in every type when the search kept to one", () => {
		expect(html({ category: "Hat", search: "zzqq" })).toContain(
			"look in every item type"
		);
	});

	test("does not deny the perks a search did find", () => {
		expect(html({ search: "hat", siteMatches: true })).toContain(
			"No other shop item matches “hat”"
		);
	});

	test("without favourites: how to keep one, and the way to the items", () => {
		const page = html({ favouritesOnly: true });
		expect(page).toContain("Tap the heart");
		expect(page).toContain(BACK);
	});

	test("the whole shop has nothing to go back to", () => {
		expect(html({})).not.toContain(BACK);
	});
});
