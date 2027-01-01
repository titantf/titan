import { describe, expect, test } from "bun:test";
import type { MapRating } from "@hype/contracts/maps";
import { renderToStaticMarkup } from "react-dom/server";

import { MapRatingPanel } from "./map-rating";

const NONE: MapRating = { average: 0, count: 0, distribution: [0, 0, 0, 0, 0] };
const TWO: MapRating = {
	average: 4.5,
	count: 2,
	distribution: [0, 0, 0, 1, 1],
};

const panel = (own: MapRating, ...others: MapRating[]) =>
	renderToStaticMarkup(
		<MapRatingPanel
			rating={own}
			versions={[own, ...others].map((rating) => ({ rating }))}
		/>
	);

describe("the rating of a map with versions (#6432)", () => {
	test("a version without ratings shows those of the others", () => {
		const html = panel(NONE, TWO);
		expect(html).toContain("This version is not rated yet");
		expect(html).toContain("All versions");
		expect(html).toContain("4.5, 2 ratings");
	});

	test("a rated version has its own stars and those of all", () => {
		const html = panel(TWO, { ...TWO, average: 2, count: 1 });
		expect(html).toContain("2 ratings of this version");
		expect(html).toContain("3.7, 3 ratings");
	});

	test("nothing more when the other versions have no rating", () => {
		expect(panel(TWO, NONE)).not.toContain("version");
		expect(panel(NONE, NONE)).toContain("Not rated yet");
		expect(panel(NONE)).not.toContain("version");
	});
});
