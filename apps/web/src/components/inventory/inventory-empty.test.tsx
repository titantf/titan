/// <reference types="bun" />
import { describe, expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";

import { NoItems } from "./inventory-empty";

const html = (props: Partial<Parameters<typeof NoItems>[0]>) =>
	renderToStaticMarkup(
		<NoItems
			looks={false}
			narrowed={false}
			onEverything={() => undefined}
			search=""
			{...props}
		/>
	);

const BACK = "Show every item again";

describe("an inventory grid with nothing in it", () => {
	test("names the search and has the way back", () => {
		const page = html({ narrowed: true, search: "zzqq" });
		expect(page).toContain("No items match &quot;zzqq&quot;.");
		expect(page).toContain(BACK);
	});

	test("a filter alone, or one a last visit left on, can be cleared", () => {
		const page = html({ narrowed: true });
		expect(page).toContain("No items match these filters.");
		expect(page).toContain(BACK);
	});

	test("the site looks still lead to the Shop", () => {
		expect(html({ looks: true })).toContain("Browse them in the Shop");
	});

	test("with nothing to clear there is no button for it", () => {
		const page = html({ onEverything: null });
		expect(page).not.toContain(BACK);
		expect(page).toContain("No items right now.");
		expect(page).not.toContain("item type");
	});
});
