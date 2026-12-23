import { describe, expect, test } from "bun:test";

import { renderWithSwitches } from "@/lib/testing/render-with-switches";

import { FeaturedStatsPrivacy } from "./featured-stats-privacy";

const draw = (locked: boolean) =>
	renderWithSwitches(
		<FeaturedStatsPrivacy
			keys={["cardCollector"]}
			locked={locked}
			onChange={() => undefined}
			steamId="76561197984957085"
		/>,
		null
	);

describe("FeaturedStatsPrivacy", () => {
	test("names the setting and the stat it hides", () => {
		const html = draw(true);
		expect(html).toContain('aria-label="Private inventory"');
		expect(html).toContain("Card collector from");
	});

	test("shows whether the setting is on", () => {
		expect(draw(true)).toContain('aria-checked="true"');
		expect(draw(false)).toContain('aria-checked="false"');
	});
});
