import { describe, expect, test } from "bun:test";

import {
	dropWords,
	endedLine,
	finishedUnpaid,
	paceLine,
	rewardsLine,
	rewardText,
	spanText,
} from "./hub-words";
import { sampleHub } from "./sample-hub";
import type { HubReward } from "./types";

const key: HubReward = {
	amount: 1,
	item: { image: "images/items/key.png", name: "Key", quality: "Rare" },
	kind: "item",
};

describe("rewards as text", () => {
	test("credits are money, the rest counts", () => {
		expect(rewardText({ amount: 4500, kind: "credits" })).toBe("$45.00");
		expect(rewardText({ amount: 1500, kind: "xp" })).toBe("1,500 XP");
		expect(rewardText(key)).toBe("Rare Key");
		expect(rewardText({ ...key, amount: 2 })).toBe("2 × Rare Key");
	});

	test("Titan+ counts in years when it can, else months", () => {
		expect(rewardText({ amount: 12, kind: "plus" })).toBe("1 year of Titan+");
		expect(rewardText({ amount: 24, kind: "plus" })).toBe("2 years of Titan+");
		expect(rewardText({ amount: 1, kind: "plus" })).toBe("1 month of Titan+");
		expect(rewardText({ amount: 18, kind: "plus" })).toBe(
			"18 months of Titan+"
		);
	});

	test("the claim message names the unit of credits", () => {
		expect(
			rewardsLine([
				{ amount: 4500, kind: "credits" },
				{ amount: 1500, kind: "xp" },
				key,
			])
		).toBe("$45.00 credits, 1,500 XP and Rare Key");
		expect(rewardsLine([{ amount: 100, kind: "gems" }])).toBe("100 gems");
	});
});

describe("paceLine", () => {
	test("says what the estimate is based on", () => {
		const play = paceLine({
			basis: "play",
			fraction: 0.4,
			kind: "eta",
			measuredSeconds: 7200,
			secondsLeft: 10_800,
			verdict: "on-pace",
		});
		expect(play).toEqual({
			detail: "40% done in 2 h of play.",
			text: "About 3 h of play left at your pace",
			verdict: "on-pace",
		});
		const clock = paceLine({
			basis: "clock",
			fraction: 0.5,
			kind: "eta",
			measuredSeconds: 172_800,
			secondsLeft: 172_800,
			verdict: null,
		});
		expect(clock?.text).toBe(
			"About 2 days left at your pace, time away included"
		);
	});

	test("on somebody else's contract it is this pace, not yours", () => {
		const line = paceLine(
			{
				basis: "play",
				fraction: 0.4,
				kind: "eta",
				measuredSeconds: 7200,
				secondsLeft: 10_800,
				verdict: "on-pace",
			},
			"this"
		);
		expect(line?.text).toBe("About 3 h of play left at this pace");
	});

	test("no estimate is said in words, or not at all", () => {
		expect(paceLine({ kind: "none", reason: "early" })?.text).toBe(
			"Too early to estimate"
		);
		expect(paceLine({ kind: "none", reason: "stalled" })?.text).toBe(
			"No estimate: no progress for 2 days"
		);
		expect(paceLine({ kind: "none", reason: "done" })).toBeNull();
	});
});

describe("spanText", () => {
	const HOUR = 3_600_000;

	test("a number never parts from its unit when a line wraps", () => {
		expect(spanText((7 * 24 + 15) * HOUR)).toBe("7\u00a0d\u00a015\u00a0h");
		expect(`Time limit once it starts: ${spanText(72 * HOUR)}.`).toEndWith(
			"starts: 3\u00a0d."
		);
		expect(spanText(0)).toBe("0\u00a0s");
	});
});

describe("finishedUnpaid", () => {
	const run = {
		completedAt: "2026-12-26T10:00:01.000Z",
		deadline: "2026-12-26T10:00:00.000Z",
		lateUnpaid: true,
	};

	test("only a Workshop contract finished after its time limit", () => {
		expect(finishedUnpaid(run)).toBe(true);
		expect(finishedUnpaid({ ...run, completedAt: run.deadline })).toBe(false);
		expect(finishedUnpaid({ ...run, completedAt: null })).toBe(false);
		expect(finishedUnpaid({ ...run, lateUnpaid: undefined })).toBe(false);
	});
});

const night = sampleHub(Date.UTC(2026, 10, 30), "busy").contracts.find(
	(c) => c.id === "job-night"
);

test("an ended contract names what was charged, or that nothing was", () => {
	if (!night) {
		throw new Error("no sample contract");
	}
	const ended = { ...night, status: "overdue" as const };
	expect(endedLine({ ...ended, lateFeeCents: 200 })).toBe(
		"Ended late. A late fee of $2.00 credits was charged."
	);
	expect(endedLine({ ...ended, lateFeeCents: 0 })).toBe(
		"Ended late. Nothing was charged."
	);
});

describe("dropWords", () => {
	test("states the fee and whether the player can pay it", () => {
		if (!night) {
			throw new Error("no sample contract");
		}
		const words = dropWords(night, 12_000, false);
		expect(words.canPay).toBe(true);
		expect(words.description).toContain("$110.88 credits");
		expect(dropWords(night, 11_087, false).canPay).toBe(false);
		expect(dropWords({ ...night, dropFeeCents: 0 }, 0, false)).toMatchObject({
			canPay: true,
		});
	});

	test("once the time limit is over the fee does not get smaller", () => {
		if (!night) {
			throw new Error("no sample contract");
		}
		const running = dropWords(night, 12_000, false);
		const late = dropWords({ ...night, dropFeeCents: 19_500 }, 0, true);
		for (const text of [running.description, running.instead]) {
			expect(text).toContain("gets smaller as the timer runs down");
			expect(text).toContain("goes up once the time limit is over");
		}
		for (const text of [late.description, late.instead]) {
			expect(text).toContain("no longer gets smaller");
			expect(text).not.toContain("as the timer runs down");
		}
	});

	test("a time limit that passes on an open page brings the fee after it", () => {
		if (!night) {
			throw new Error("no sample contract");
		}
		// Read from the server a moment before the end: almost nothing.
		const read = {
			...night,
			dropFeeCents: 6,
			dropFees: { overdueCents: 19_500, startCents: 11_232 },
		};
		expect(dropWords(read, 12_000, false)).toMatchObject({
			canPay: true,
			fee: 6,
		});
		const late = dropWords(read, 20_000, true);
		expect(late).toMatchObject({ canPay: true, fee: 19_500 });
		expect(late.description).toContain("$195.00 credits");
		expect(dropWords(read, 12_000, true).canPay).toBe(false);
	});

	test("only a late Workshop contract is not promised to pay out", () => {
		if (!night) {
			throw new Error("no sample contract");
		}
		const workshop = { ...night, lateUnpaid: true };
		expect(dropWords(workshop, 0, true).instead).toContain("pays nothing");
		expect(dropWords(workshop, 0, true).instead).not.toContain("pays out");
		expect(dropWords(workshop, 0, false).instead).toContain("pays out");
		expect(dropWords(night, 0, true).instead).toContain("pays out");
	});
});
