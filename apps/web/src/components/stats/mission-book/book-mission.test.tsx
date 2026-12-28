/// <reference types="bun" />

import { expect, test } from "bun:test";
import type { BookMine, BookMission } from "@hype/contracts/mission-book";

import { server } from "@/components/servers/server-fixtures";
import type { ServerView } from "@/components/servers/types";
import {
	allSwitches,
	renderWithSwitches,
} from "@/lib/testing/render-with-switches";

import { MissionCard } from "./book-mission";

const MISSION: BookMission = {
	id: "mvm_decoy_doom",
	name: "Disk Deletion",
	tier: "advanced",
	waves: 7,
};
const card = (
	mine?: Partial<BookMine>,
	over: Partial<BookMission> = {},
	on?: ServerView
): string =>
	renderWithSwitches(
		<MissionCard
			map="mvm_decoy"
			mission={{
				...MISSION,
				...over,
				...(mine
					? {
							mine: { finished: true, paid: [], payable: 0, stars: 0, ...mine },
						}
					: {}),
			}}
			server={on}
		/>,
		allSwitches(true)
	);
const times = (html: string, text: string): number =>
	html.split(text).length - 1;

test("a mission that is not finished is faded and says why", () => {
	const none = card();
	expect(none).toContain('data-state="missing"');
	expect(none).toContain("Not played yet");
	expect(times(none, "stars, missing")).toBe(4);
	expect(card({ finished: false })).toContain("Played, not finished yet");
});

test("a finished mission shows its stars, its time and its chests", () => {
	const html = card({
		best: { extended: false, seconds: 700, x1000: false },
		next: {
			at: {
				extended: false,
				gap: 100,
				seconds: 600,
				teamSize: 6,
				x1000: false,
			},
			stars: 4,
		},
		paid: [2, 3],
		payable: 3,
		stars: 3,
	});
	expect(html).toContain('data-state="finished"');
	expect(html).toContain("3 of 5 stars");
	expect(html).toContain("11:40");
	expect(html).toContain("10:00 or faster");
	expect(times(html, "stars, earned")).toBe(2);
	expect(times(html, "stars, missing")).toBe(2);
	expect(html).toContain("/leaderboards/missions/");
});

test("5 stars with every chest leaves nothing to do", () => {
	const html = card({ paid: [2, 3, 4, 5], payable: 5, stars: 5 });
	expect(html).toContain("5 of 5 stars");
	expect(times(html, "stars, earned")).toBe(4);
	expect(html).not.toContain("or faster");
});

test("a mission that no server plays says so and shows no chests to get", () => {
	const html = card({}, { extra: "unused" });
	expect(html).toContain("No server plays it any more");
	expect(html).not.toContain("Star chests of");
});

test("a server that plays it now can be joined", () => {
	const html = card(undefined, {}, server(1, { name: "MvM One" }));
	expect(html).toContain("Played now on MvM One");
	expect(html).toContain('aria-label="Join MvM One"');
	expect(card()).not.toContain("Join");
});
