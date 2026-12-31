/// <reference types="bun" />
// The guild contract card (#1655): its tasks with the viewer's progress and
// points are always there, whatever the intro says; long lists show the
// first few and a button to the rest. Every name here is made up.
import { describe, expect, test } from "bun:test";
import type { HubTask } from "@hype/contracts/contracts-hub";
import type {
	GuildContractRun,
	GuildPickedContract,
} from "@hype/contracts/guild-contracts";
import { renderToStaticMarkup } from "react-dom/server";

import { ContractTaskList } from "./contract-tasks";
import {
	ContractContributors,
	PickedContractCard,
	PickedContracts,
} from "./picked-contracts";
import { withoutViewer } from "./without-viewer";

const BARS = /role="progressbar"/g;

const task = (n: number, patch: Partial<HubTask> = {}): HubTask => ({
	goal: 10,
	id: `task-${n}`,
	label: `Made up task ${n}`,
	progress: 0,
	rule: {
		filter: null,
		module: "kill",
		moduleClass: "count",
		moduleDescription: "",
	},
	...patch,
});

const run = (patch: Partial<GuildContractRun> = {}): GuildContractRun => ({
	score: 0,
	scoreGoal: 0,
	status: "active",
	tasks: [task(1, { progress: 3 }), task(2)],
	...patch,
});

const contract = (
	patch: Partial<GuildPickedContract> = {}
): GuildPickedContract => ({
	cap: 100,
	category: "job",
	completed: false,
	contractId: "0123456789abcdef01234567",
	contributors: 0,
	description: "An intro that says nothing about the work.",
	goal: 500,
	medal: null,
	mine: { counted: 0, raw: 0 },
	minimum: 10,
	name: "Test job",
	pickedAt: "2026-12-21T00:00:00.000Z",
	pickedBy: null,
	pinned: false,
	progress: 0,
	qualified: 0,
	run: run(),
	tasks: ["Made up task 1", "Made up task 2"],
	top: [],
	...patch,
});

const card = (patch: Partial<GuildPickedContract> = {}) =>
	renderToStaticMarkup(
		<PickedContractCard contract={contract(patch)} members={5} />
	);

describe("PickedContractCard", () => {
	test("the intro never takes the place of the tasks", () => {
		const html = card();
		expect(html).toContain("An intro that says nothing about the work.");
		expect(html).toContain("Made up task 1");
		expect(html).toContain("Made up task 2");
		expect(html).toContain('aria-label="Made up task 1"');
		expect(html).toContain('aria-valuenow="3"');
		expect(html).toContain("+50 points");
		expect(html).toContain("Your progress");
		expect(html).toContain("Show details");
	});

	test("a long list shows the first three and a button to all", () => {
		const html = card({
			run: run({ tasks: [1, 2, 3, 4, 5].map((n) => task(n)) }),
		});
		expect(html).toContain("Made up task 3");
		expect(html).not.toContain("Made up task 4");
		expect(html).toContain("Show all 5 tasks");
		expect(html).toContain("+20 points");
	});

	test("not taken yet: the tasks are there, with the way to take it", () => {
		const html = card({ run: run({ status: null, tasks: [task(1)] }) });
		expect(html).toContain("Made up task 1");
		expect(html).toContain("Not started yet");
		expect(html).toContain('href="/contracts/guild"');
		expect(html).toContain("Take it on the Contracts page");
	});

	test("finished: the link says to claim it; while it runs there is none", () => {
		expect(card({ run: run({ status: "complete" }) })).toContain(
			"Claim it on the Contracts page"
		);
		expect(card()).not.toContain('href="/contracts/guild"');
	});

	test("it says how often the week lets you take it, and why not again", () => {
		const taken = (count: number, status: GuildContractRun["status"]) =>
			card({ run: run({ status, taken: count }) });
		expect(taken(2, "rewarded")).toContain("2 of 3 taken this week");
		expect(taken(2, "rewarded")).toContain("Take it on the Contracts page");
		const full = taken(3, "rewarded");
		expect(full).toContain("3 of 3 taken this week");
		expect(full).toContain("The count starts again on Monday at 00:00 UTC.");
		expect(full).not.toContain('href="/contracts/guild"');
		// The last one can still be claimed; more from before the limit read as full.
		expect(taken(3, "complete")).toContain("Claim it on the Contracts page");
		expect(taken(8, "rewarded")).toContain("3 of 3 taken this week");
		expect(card()).not.toContain("taken this week");
	});

	test("on the Guild tab the viewer's own buttons take the link's place", () => {
		const html = renderToStaticMarkup(
			<PickedContractCard
				action={<button type="button">Made up button</button>}
				contract={contract({ run: run({ status: null }) })}
				members={5}
			/>
		);
		expect(html).toContain("Made up button");
		expect(html).not.toContain('href="/contracts/guild"');
	});

	test("a new member reads to wait before they finish it, not that it will count", () => {
		const wait = (ms: number) =>
			card({
				mine: {
					counted: 0,
					countsFrom: new Date(Date.now() + ms).toISOString(),
					raw: 0,
				},
			});
		expect(wait(3_600_000)).toContain(
			"to finish it: finished earlier, it adds no points for the guild."
		);
		expect(wait(-3_600_000)).toContain("Finished from now on, it counts");
		expect(card()).not.toContain("counts for the guild");
	});

	test("a finished run without points says why (#5445)", () => {
		const why = "You finished it in your first 24 hours in the guild";
		const done = run({ status: "rewarded" });
		const none = { counted: 0, raw: 0 };
		expect(card({ mine: none, run: done })).toContain(why);
		expect(card({ mine: { counted: 43, raw: 100 }, run: done })).not.toContain(
			why
		);
		expect(card({ mine: none, run: run({ status: "active" }) })).not.toContain(
			why
		);
		// While they still wait, the clock says it.
		const countsFrom = new Date(Date.now() + 3_600_000).toISOString();
		expect(card({ mine: { ...none, countsFrom }, run: done })).not.toContain(
			why
		);
	});

	test("an answer without progress still lists the task texts", () => {
		const html = card({ run: undefined });
		expect(html).toContain("Made up task 1");
		expect(html).toContain("Made up task 2");
	});
});

describe("ContractContributors", () => {
	const line = (over: boolean) =>
		renderToStaticMarkup(
			<ContractContributors contract={contract()} members={5} over={over} />
		);

	test("nobody added: a running week says yet, a finished one does not", () => {
		expect(line(false)).toContain("Nobody has added yet");
		expect(line(true)).toContain("Nobody added points");
		expect(line(true)).not.toContain("yet");
	});

	test("somebody who left still counts, never as 5 of 4 (#4277)", () => {
		const html = (over: boolean, contributors: number, points = 40) =>
			renderToStaticMarkup(
				<ContractContributors
					contract={contract({
						contributors,
						top: [
							{
								amount: points,
								player: {
									avatar: "",
									name: "Made up player",
									steamId: "76561197960265728",
									userId: "0123456789abcdef01234567",
								},
							},
						],
					})}
					members={4}
					over={over}
				/>
			);
		expect(html(true, 5)).toContain("5 members added");
		expect(html(true, 1)).toContain("1 member added");
		expect(html(false, 3)).toContain("3 of 4 added");
		expect(html(false, 5)).toContain("5 of 5 added");
		// The number stands right after the player's level, so it says what it is.
		expect(html(false, 1)).toContain(">40 points<");
		expect(html(false, 1, 1)).toContain(">1 point<");
	});
});

describe("ContractTaskList", () => {
	test("without a limit every task is listed", () => {
		const html = renderToStaticMarkup(
			<ContractTaskList
				contract={contract({
					run: run({ tasks: [1, 2, 3, 4, 5].map((n) => task(n)) }),
				})}
			/>
		);
		expect(html.match(BARS)).toHaveLength(5);
		expect(html).toContain("Made up task 5");
	});

	test("a score contract has one bar and what adds to it", () => {
		const html = renderToStaticMarkup(
			<ContractTaskList
				contract={contract({ run: run({ score: 40, scoreGoal: 200 }) })}
			/>
		);
		expect(html.match(BARS)).toHaveLength(1);
		expect(html).toContain('aria-valuenow="40"');
		expect(html).toContain("Made up task 2");
	});
});

describe("root in a guild of somebody else (#5083)", () => {
	const week = (contracts: GuildPickedContract[]) => ({
		canManage: false,
		contracts,
		picksMax: 3,
		weekEnd: "2026-12-28T00:00:00.000Z",
		weekStart: "2026-12-21T00:00:00.000Z",
	});
	const nowMs = Date.parse("2026-12-22T00:00:00.000Z");
	const cards = (contracts: GuildPickedContract[], own: boolean) =>
		renderToStaticMarkup(
			<PickedContracts
				members={5}
				nowMs={nowMs}
				own={own}
				week={own ? week(contracts) : withoutViewer(week(contracts))}
			/>
		);

	test("no pick yet: only a member has officers of their own", () => {
		expect(cards([], true)).toContain("Your officers have not picked");
		expect(cards([], false)).toContain("The officers have not picked");
	});

	test("three on a tablet leave no empty half, and their bars share a line", () => {
		const picks = ["a", "b", "c"].map((id) => contract({ contractId: id }));
		const LAST_WIDE = "md:max-lg:*:last:col-span-2";
		expect(cards(picks, true)).toContain(LAST_WIDE);
		expect(cards(picks.slice(1), true)).not.toContain(LAST_WIDE);
		expect(cards(picks, true)).toContain("md:grid-rows-subgrid");
		expect(cards(picks.slice(2), true)).not.toContain("md:grid-rows-subgrid");
	});

	test("the cards list the tasks without a run or a share of the reader", () => {
		const picks = [contract({ run: run({ status: null, taken: 1 }) })];
		expect(cards(picks, true)).toContain("Take it on the Contracts page");
		expect(cards(picks, true)).toContain("Your share");
		const html = cards(picks, false);
		expect(html).toContain("Made up task 1");
		expect(html).not.toContain("Your");
		expect(html).not.toContain("Not started yet");
		expect(html).not.toContain("Take it on the Contracts page");
		expect(html).not.toContain("taken this week");
	});
});
