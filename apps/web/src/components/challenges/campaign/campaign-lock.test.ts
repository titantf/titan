/// <reference types="bun" />

import { describe, expect, test } from "bun:test";

import { campaignLock, finderOf } from "./campaign-lock";
import {
	NOW_MS,
	sampleCategory,
	sampleHub,
	sampleSet,
	sampleStep,
} from "./campaign-test-data";

const first = sampleSet("a1", {
	challenges: [
		sampleStep("Wave 1", { progress: 10 }),
		sampleStep("Wave 2", { progress: 4 }),
		sampleStep("Wave 3"),
	],
	name: "Act I",
});
const find = finderOf(sampleHub([sampleCategory("tours", [first])]));

describe("campaignLock", () => {
	test("an open campaign waits for nothing", () => {
		expect(campaignLock(first, NOW_MS, find)).toEqual([]);
	});

	test("a campaign to finish first has its own steps as the count", () => {
		const act = sampleSet("a2", { lockedBy: ["Act I"] });
		expect(campaignLock(act, NOW_MS, find)).toEqual([
			{
				count: { have: 1, need: 3 },
				done: false,
				href: "/contracts/campaign?set=a1",
				key: "Act I",
				text: "Finish Act I",
			},
		]);
	});

	test("one the page does not have is looked up by its name", () => {
		const act = sampleSet("a3", { lockedBy: ["Act I", "Old & Gone"] });
		const steps = campaignLock(act, NOW_MS, find);
		expect(steps).toHaveLength(2);
		expect(steps[1]).toMatchObject({
			count: null,
			href: "/contracts/campaign?show=all&q=Old%20%26%20Gone",
			text: "Finish Old & Gone",
		});
	});

	test("a date is counted down, a price is named", () => {
		const soon = sampleSet("soon", {
			buckets: [],
			challenges: [
				sampleStep("Party Guest", {
					locked: true,
					unlockAt: "2026-06-16T13:00:00.000Z",
				}),
			],
		});
		expect(campaignLock(soon, NOW_MS, find)).toEqual([
			{
				count: null,
				done: false,
				href: null,
				key: "start",
				text: "Starts in 6 d",
			},
		]);
		const priced = sampleSet("priced", { gemPrice: 2000 });
		expect(campaignLock(priced, NOW_MS, find)[0]?.text).toBe("2,000 gems");
	});
});
