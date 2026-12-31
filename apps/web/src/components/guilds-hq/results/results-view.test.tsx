/// <reference types="bun" />
// The top of the results page in the minute after a week ends: the scores are
// not stored yet, and that is not "picked no guild contracts" (#4278). Every
// name here is made up.
import { expect, test } from "bun:test";
import type { GuildContractLastWeek } from "@hype/contracts/guild-contracts";
import { renderToStaticMarkup } from "react-dom/server";

import { BestMemberTile } from "./results-parts";
import { Placing } from "./results-view";

const WEEK = "2026-12-21T00:00:00.000Z";
const flag = {
	color: "#3b82f6",
	emblem: "shield",
	id: "0123456789abcdef01234567",
	name: "Guild OURS",
	tag: "OURS",
};
const contract: GuildContractLastWeek["contracts"][number] = {
	cap: 100,
	category: "job",
	completed: false,
	contractId: "0123456789abcdef01234568",
	contributors: 0,
	description: "",
	goal: 500,
	medal: null,
	mine: null,
	minimum: 10,
	name: "Test job",
	pickedAt: WEEK,
	pickedBy: null,
	pinned: false,
	progress: 0,
	qualified: 0,
	tasks: [],
	top: [],
};
const top = (
	contracts: GuildContractLastWeek["contracts"],
	week: GuildContractLastWeek["scores"]["week"] = null,
	own = true,
	trophies: GuildContractLastWeek["trophies"] = []
) =>
	renderToStaticMarkup(
		<Placing
			flag={flag}
			own={own}
			results={{
				contracts,
				rival: null,
				scores: { best: null, previous: null, week, you: null },
				trophies,
				weekEnd: "2026-12-28T00:00:00.000Z",
				weekStart: WEEK,
			}}
		/>
	);

test("a week with picks and no scores yet is being counted", () => {
	const html = top([contract]);
	expect(html).toContain("Counting the week");
	expect(html).not.toContain("picked no guild contracts");
});

test("a week without picks, and one without points, keep their words", () => {
	expect(top([])).toContain("picked no guild contracts that week");
	expect(
		top([contract], {
			counted: 0,
			of: 3,
			place: null,
			score: 0,
			weekStart: WEEK,
		})
	).toContain("No points");
});

// Root reads every guild (#5077) and is not one of its members (#5083).
const ME = "0123456789abcdef01234569";
const bestTile = (
	viewerId: string | null,
	you: GuildContractLastWeek["scores"]["you"] = null
) =>
	renderToStaticMarkup(
		<BestMemberTile
			scores={{
				best: {
					player: {
						avatar: "",
						name: "Made up player",
						steamId: "76561197960265728",
						userId: ME,
					},
					points: 40,
				},
				previous: null,
				week: null,
				you,
			}}
			viewerId={viewerId}
		/>
	);

test("a member reads their own week under the best member", () => {
	expect(bestTile("0123456789abcdef0123456a")).toContain(
		"You scored no points that week."
	);
	const best = bestTile(ME, { counted: true, place: 1, points: 40 });
	expect(best).toContain("(you)");
	expect(best).toContain("You: 1st with");
});

test("root in a guild of somebody else reads no line about themselves", () => {
	for (const html of [
		bestTile(null),
		bestTile(null, { counted: true, place: 1, points: 40 }),
	]) {
		expect(html).toContain("Made up player");
		expect(html).not.toContain("You");
		expect(html).not.toContain("(you)");
	}
});

test("the new trophies stand on a member's own shelf, for root on the shelf", () => {
	const shelf = (own: boolean) =>
		top([contract], null, own, [
			{
				contract: null,
				id: "0123456789abcdef0123456b",
				kind: "week-1",
				of: 3,
				rivalTag: null,
				weekStart: WEEK,
				wonAt: "2026-12-28T00:00:00.000Z",
			},
		]);
	expect(shelf(true)).toContain("new on your shelf");
	expect(shelf(false)).toContain("new on the shelf");
	expect(shelf(false)).not.toContain("your shelf");
});
