import { describe, expect, test } from "bun:test";
import { COLOURED_GEMS, GEM_COLOURS } from "@hype/contracts/coloured-gem-rules";
import { renderToStaticMarkup } from "react-dom/server";

import { GemCounts } from "./gem-counts";

describe("GemCounts", () => {
	test("each gem has its colour in words under it", () => {
		const html = renderToStaticMarkup(
			<GemCounts
				rows={GEM_COLOURS.map((colour, index) => ({
					balance: index,
					colour,
					currency: COLOURED_GEMS[colour].currency,
				}))}
			/>
		);
		// The words of the amounts are for screen readers only ("0 red gems").
		for (const colour of GEM_COLOURS) {
			expect(html).toContain(`>${colour}</span>`);
		}
	});
});
