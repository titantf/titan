/// <reference types="bun" />
// The top of the results page in the minute after a week ends: the scores are
// not stored yet, and that is not "picked no guild contracts" (#4278). Every
// name here is made up.
import { expect, test } from "bun:test";
import type { GuildContractLastWeek } from "@hype/contracts/guild-contracts";
import { renderToStaticMarkup } from "react-dom/server";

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
	week: GuildContractLastWeek["scores"]["week"] = null
) =>
	renderToStaticMarkup(
		<Placing
			flag={flag}
			results={{
				contracts,
				rival: null,
				scores: { best: null, previous: null, week, you: null },
				trophies: [],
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
