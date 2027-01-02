/// <reference types="bun" />
import { describe, expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";

import { GoalMeter } from "./goal-meter";
import type { CommunityMilestone } from "./types";

const DONE = /data-state="done"/g;
const CURRENT = /data-state="current"/g;

const milestones: CommunityMilestone[] = [
	{
		kind: "credits",
		paidToYou: true,
		percent: 20,
		reached: true,
		reward: "500 credits",
	},
	{
		kind: "boost",
		paidToYou: false,
		percent: 40,
		reached: true,
		reward: "Double XP for 48 hours",
	},
	{
		kind: "crate",
		paidToYou: false,
		percent: 60,
		reached: false,
		reward: "Legendary chest",
	},
];

describe("GoalMeter", () => {
	test("each milestone is a stage with its percent, reward and state", () => {
		const html = renderToStaticMarkup(
			<GoalMeter
				boostLive="Live now, 31h left"
				label="Season goal"
				milestones={milestones}
				percent={45}
			/>
		);
		expect(html).toContain('aria-label="Season goal, 45%"');
		expect(html).toContain("Milestone 1 of 3, done.");
		expect(html).toContain("Milestone 2 of 3, done, you are here.");
		expect(html).toContain("Milestone 3 of 3, not started.");
		expect(html).toContain("--tl-f:0.25");
		for (const words of [
			"Server boost",
			"500 credits",
			"Paid to you",
			"Live now, 31h left",
			"Legendary chest",
			"Next up",
		]) {
			expect(html).toContain(words);
		}
	});

	test("a milestone the server has not paid yet is not reached", () => {
		const html = renderToStaticMarkup(
			<GoalMeter milestones={milestones} percent={70} />
		);
		expect(html.match(DONE)).toHaveLength(1);
		expect(html.match(CURRENT)).toHaveLength(1);
	});

	test("small, it says how many are reached", () => {
		const html = renderToStaticMarkup(
			<GoalMeter
				label="Season goal"
				milestones={milestones}
				percent={45}
				size="sm"
			/>
		);
		expect(html).toContain("Season goal, 45%, 2 of 3 milestones reached");
		expect(html).not.toContain("Legendary chest");
	});

	test("without milestones it is one plain bar", () => {
		const html = renderToStaticMarkup(
			<GoalMeter label="Kills" milestones={[]} percent={62.4} size="sm" />
		);
		expect(html).toContain('role="progressbar"');
		expect(html).toContain('aria-valuenow="62"');
		expect(html).toContain("width:62%");
		expect(html).not.toContain("tl-node");
	});
});
