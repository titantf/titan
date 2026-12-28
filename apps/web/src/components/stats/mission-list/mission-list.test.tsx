/// <reference types="bun" />

import { describe, expect, test } from "bun:test";

import {
	allSwitches,
	renderWithSwitches,
} from "@/lib/testing/render-with-switches";

import { BookTotals } from "../mission-book/book-totals";
import { MissionItems } from "./mission-list";
import { missionList } from "./mission-list-fixtures";
import { MissionToolbar } from "./mission-toolbar";
import { DEFAULT_MISSION_LIST } from "./url-state";

const items = (list = missionList()): string =>
	renderWithSwitches(
		<MissionItems pages={[list]} servers={[]} />,
		allSwitches(true)
	);
const toolbar = (own: boolean): string =>
	renderWithSwitches(
		<MissionToolbar
			list={missionList({ own })}
			navigate={() => undefined}
			state={DEFAULT_MISSION_LIST}
		/>,
		allSwitches(true)
	);

describe("signed out", () => {
	test("each mission has its record, and nothing about a player", () => {
		const html = items();
		expect(html).toContain("Disk Deletion");
		expect(html).toContain("11:40");
		expect(html).toContain("12 runs");
		expect(html).toContain("No times yet");
		expect(html).not.toContain("Not played yet");
		expect(html).not.toContain("Star chests of");
		expect(html).not.toContain("data-faded");
	});

	test("the bar has no filter on progress", () => {
		const html = toolbar(false);
		expect(html).toContain("Search missions");
		expect(html).toContain("Difficulty");
		expect(html).not.toContain("Progress");
	});

	test("what a menu says before a choice is short enough for its box", () => {
		const html = toolbar(true);
		for (const label of ["Any waves", "Any record", "All missions"]) {
			expect(html, label).toContain(label);
		}
	});
});

describe("signed in", () => {
	test("the record and your own progress are in the same card", () => {
		const html = items(missionList({ own: true }));
		expect(html).toContain("12 runs");
		expect(html).toContain("3 of 5 stars");
		expect(html).toContain("Star chests of Disk Deletion");
		expect(html).toContain("Not played yet");
		expect(html).toContain("data-faded");
	});

	test("a map outside the 100% still shows your progress on its missions", () => {
		const list = missionList({ own: true });
		const maps = list.maps.map(({ totals: _, ...map }) => map);
		const html = items({ ...list, maps });
		expect(html).toContain("3 of 5 stars");
		expect(html).toContain("Not played yet");
	});

	test("the bar has the filter on progress, and the totals are on top", () => {
		expect(toolbar(true)).toContain("Progress");
		const { own } = missionList({ own: true });
		const html = own
			? renderWithSwitches(<BookTotals own={own} />, allSwitches(true))
			: "";
		for (const part of [
			"Missions finished",
			"Missions with 5 stars",
			"Star chests",
			"Map chests",
		]) {
			expect(html, part).toContain(part);
		}
	});
});

test("one list has no map headings and says the map on each mission", () => {
	const grouped = items();
	expect(grouped).toContain('aria-label="Decoy"');
	const html = items(missionList({ grouped: false }));
	expect(html).not.toContain('aria-label="Decoy"');
	expect(html).toContain("Decoy, ");
});
