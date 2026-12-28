/// <reference types="bun" />
// On a phone "max $1,234.56" did not fit in the credits field: its fixed width
// was smaller than the hint in the larger phone text.
import { describe, expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";

import { OfferCurrencyInputs } from "./offer-currency-inputs";

const INPUT_TAG = /<input[^>]*>/g;
const CLASS = /class="([^"]*)"/;

const html = renderToStaticMarkup(
	<OfferCurrencyInputs
		canCredits
		canGems
		maxCredits={123_456}
		maxGems={500}
		mine
		onAmount={() => undefined}
		side={{ credits: "", gems: "", items: [] }}
	/>
);

describe("OfferCurrencyInputs", () => {
	test("says the most you can add", () => {
		expect(html).toContain("max $1,234.56");
		expect(html).toContain("max 500");
	});

	test("both fields fill their half on a phone, fixed from sm up", () => {
		const inputs = [...html.matchAll(INPUT_TAG)].map(
			([tag]) => CLASS.exec(tag)?.[1]?.split(" ") ?? []
		);
		expect(inputs).toHaveLength(2);
		for (const classes of inputs) {
			expect(classes).toContain("w-full");
			expect(classes).toContain("sm:w-32");
			expect(classes).not.toContain("w-32");
		}
		expect(html.split("min-w-0 flex-1 sm:flex-none")).toHaveLength(3);
	});
});
