/// <reference types="bun" />
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { renderToStaticMarkup } from "react-dom/server";

import {
	FilterChip,
	FilterChipLink,
	filterChipClass,
} from "@/components/site/filter-chip";

const COMPONENTS = join(import.meta.dir, "..");

const COLOUR = /(?:^|:)(?:bg|text)-(?!sm$)/;

/** The classes that set the size and weight, without the colours. */
const shape = (on: boolean) =>
	filterChipClass(on)
		.split(" ")
		.filter((name) => !COLOUR.test(name));

describe("the filter chip", () => {
	test("says whether it is on", () => {
		const on = renderToStaticMarkup(<FilterChip pressed>Payload</FilterChip>);
		const off = renderToStaticMarkup(
			<FilterChip pressed={false}>Payload</FilterChip>
		);
		expect(on).toContain('aria-pressed="true"');
		expect(off).toContain('aria-pressed="false"');
		expect(on).toContain('type="button"');
	});

	test("keeps its size when pressed, so its neighbours stay in place", () => {
		expect(shape(true)).toEqual(shape(false));
	});

	test("has the mark that gives it a finger-sized area", () => {
		expect(filterChipClass(false).split(" ")).toContain("group/button");
	});

	test("shows a count, 0 too, and none when there is none", () => {
		const chip = (count?: number) =>
			renderToStaticMarkup(
				<FilterChip count={count} pressed={false}>
					Maps
				</FilterChip>
			);
		expect(chip(12)).toContain(">12</span>");
		expect(chip(0)).toContain(">0</span>");
		expect(chip()).not.toContain("<span");
	});

	test("passes the name for screen readers and data marks on", () => {
		const html = renderToStaticMarkup(
			<FilterChip aria-label="Payload, 3 maps" data-kind="pl" pressed>
				Payload
			</FilterChip>
		);
		expect(html).toContain('aria-label="Payload, 3 maps"');
		expect(html).toContain('data-kind="pl"');
	});

	test("as a link it marks the open page and looks the same", () => {
		const link = (active: boolean) =>
			renderToStaticMarkup(
				<FilterChipLink active={active} href="/leaderboards">
					World
				</FilterChipLink>
			);
		expect(link(true)).toContain('aria-current="page"');
		expect(link(true)).toContain(filterChipClass(true));
		expect(link(false)).not.toContain("aria-current");
	});
});

/** The filter rows of the player pages. */
const CHIP_ROWS = [
	"../app/(site)/apply/candidates/page.tsx",
	"blueprints/blueprints-view.tsx",
	"challenges/campaign/campaign-filter-bar.tsx",
	"commerce/shop-chips.tsx",
	"commerce/site-shop-shelf.tsx",
	"contracts-hub/hub-filters.tsx",
	"core/notification-filters.tsx",
	"events/event-filters.tsx",
	"gallery/gallery-toolbar.tsx",
	"items/picker/facet-select.tsx",
	"map-db/list/map-toolbar.tsx",
	"servers/browser-toolbar.tsx",
	"site/category-chips.tsx",
	"staff-profile/staff-actions.tsx",
	"stats/board-scope-bar.tsx",
	"stats/country-picker.tsx",
	"stats/standings-tables.tsx",
];

test.each(CHIP_ROWS)("%s draws its filters with the shared chip", (file) => {
	expect(readFileSync(join(COMPONENTS, file), "utf8")).toContain(
		'from "@/components/site/filter-chip"'
	);
});
