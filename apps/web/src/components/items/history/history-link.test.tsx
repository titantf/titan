/// <reference types="bun" />
// The links to a copy's history page (/item/<serial>) exist only while the
// API's items switch is on (ITEMS_HISTORY_ENABLED): off, the market line is
// plain text, the trade tile is not wrapped and the inspect link is gone.
import { describe, expect, test } from "bun:test";
import type { ReactNode } from "react";

import {
	allSwitches,
	renderWithSwitches,
} from "@/lib/testing/render-with-switches";

import {
	HistoryBriefLine,
	HistoryTileLink,
	ItemHistoryLink,
} from "./history-link";

const BRIEF = {
	complete: true,
	foundAt: "2026-11-12T00:00:00.000Z",
	owners: 3,
};

/** Server markup of `node` with the switches the API answered. */
const render = (node: ReactNode, items: boolean | null): string =>
	renderWithSwitches(
		node,
		items === null ? null : { ...allSwitches(false), items }
	);

const views = (items: boolean | null) => ({
	brief: render(<HistoryBriefLine brief={BRIEF} serial={12_045} />, items),
	inspect: render(<ItemHistoryLink serial={12_045} />, items),
	tile: render(
		<HistoryTileLink name="Strange Scattergun" serial={12_045}>
			<span>tile</span>
		</HistoryTileLink>,
		items
	),
});

describe("item history links", () => {
	test("items off: no link to /item, the facts stay", () => {
		const { brief, inspect, tile } = views(false);
		expect(brief).not.toContain("<a");
		expect(brief).toContain("3 owners");
		expect(inspect).toBe("");
		expect(tile).toBe("<span>tile</span>");
	});

	test("before the switches arrive: no link either", () => {
		const { brief, inspect, tile } = views(null);
		expect(brief).not.toContain("<a");
		expect(inspect).toBe("");
		expect(tile).toBe("<span>tile</span>");
	});

	test("items on: every view links to the copy's history", () => {
		const { brief, inspect, tile } = views(true);
		expect(brief).toContain('href="/item/12045"');
		expect(inspect).toContain('href="/item/12045"');
		expect(tile).toContain('href="/item/12045"');
	});
});
