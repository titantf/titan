/// <reference types="bun" />

// The home rail's "The community" numbers: the player count on a row of its
// own with every digit, the two counts of today under it in compact form.
// Three equal columns let "295.9K" run into "new today" (8 Dec 2026).
import { describe, expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";

import { CommunityStats } from "./community-stats";

const render = (players: number, newToday: number, visitorsToday: number) =>
	renderToStaticMarkup(
		<CommunityStats
			newToday={newToday}
			players={players}
			visitorsToday={visitorsToday}
		/>
	);

describe("CommunityStats", () => {
	test("gives the player count its own row, with every digit", () => {
		const html = render(295_910, 0, 1);
		expect(html).toContain(
			'<div class="col-span-2 flex min-w-0 flex-col-reverse"><dt class="mt-1 text-muted-foreground text-xs">players</dt>'
		);
		expect(html).toContain(">295,910</dd>");
		expect(html).not.toContain("295.9K");
		expect(html).not.toContain("grid-cols-3");
	});

	test("shows seven and eight digit counts in full", () => {
		expect(render(1_234_567, 0, 0)).toContain(">1,234,567</dd>");
		expect(render(12_345_678, 0, 0)).toContain(">12,345,678</dd>");
	});

	test("keeps the counts of today compact, the exact figure in the title", () => {
		const html = render(295_910, 1284, 45_678);
		expect(html).toContain('title="1,284">1.3K</dd>');
		expect(html).toContain('title="45,678">45.7K</dd>');
		expect(html).toContain(">new today</dt>");
		expect(html).toContain(">visitors today</dt>");
	});

	test("lets no number leave its cell", () => {
		const html = render(295_910, 0, 1);
		expect(html.match(/min-w-0/gu)).toHaveLength(3);
		expect(html.match(/\[overflow-wrap:anywhere\]/gu)).toHaveLength(3);
	});
});
