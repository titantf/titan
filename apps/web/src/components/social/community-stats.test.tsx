/// <reference types="bun" />

// The home rail's "The community" numbers: the player count on a row of its
// own, the two counts of today under it. Three equal columns let "295.9K" run
// into "new today" (8 Dec 2026). Every count follows the site's number rule:
// in full below 10,000, "12.3K" and "4.5M" from there, the exact figure in the
// title and for screen readers.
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
	test("gives the player count its own row, short, the exact figure kept", () => {
		const html = render(295_910, 0, 1);
		expect(html).toContain(
			'<div class="col-span-2 flex min-w-0 flex-col-reverse"><dt class="mt-1 text-muted-foreground text-xs">players</dt>'
		);
		expect(html).toContain('title="295,910"');
		expect(html).toContain('<span aria-hidden="true">295.9K</span>');
		expect(html).toContain('<span class="sr-only">295,910</span>');
		expect(html).not.toContain("grid-cols-3");
	});

	test("shortens seven and eight digit counts to millions", () => {
		const millions = render(1_234_567, 0, 0);
		expect(millions).toContain('title="1,234,567"');
		expect(millions).toContain(">1.2M</span>");
		expect(render(12_345_678, 0, 0)).toContain(">12.3M</span>");
	});

	test("shows the counts of today in full below 10,000, short above", () => {
		const html = render(295_910, 1284, 45_678);
		expect(html).toContain(">1,284</dd>");
		expect(html).toContain('title="45,678"');
		expect(html).toContain(">45.6K</span>");
		expect(html).toContain(">new today</dt>");
		expect(html).toContain(">visitors today</dt>");
	});

	test("lets no number leave its cell", () => {
		const html = render(295_910, 0, 1);
		expect(html.match(/min-w-0/g)).toHaveLength(3);
		expect(html.match(/\[overflow-wrap:anywhere\]/g)).toHaveLength(3);
	});
});
