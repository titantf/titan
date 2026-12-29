// The rules the accept and the board share for a player job (#1270): the
// board lists a job only while the accept can hold it, and locks it with the
// accept's own first reason.
import { describe, expect, test } from "bun:test";

import { PLAYER_CONTRACT_LIMITS as L } from "@hype/contracts/player-contracts";

import { jobIsOpen, NO_FACTS, takeBlockOf } from "./take-rules";

const NOW = new Date("2026-12-21T12:00:00Z");
const LATER = new Date("2026-12-29T03:00:00Z");
const job = { authorId: "author", authorSteamId: "76561198000000009" };
const taker = { steamId: "76561198000000001", userId: "taker" };

describe("jobIsOpen", () => {
	test("only a live job that has not ended can be taken", () => {
		expect(jobIsOpen({ endsAt: LATER, status: "live" }, NOW)).toBe(true);
		expect(jobIsOpen({ endsAt: NOW, status: "live" }, NOW)).toBe(false);
		expect(jobIsOpen({ endsAt: LATER, status: "cancelled" }, NOW)).toBe(false);
		expect(jobIsOpen({ endsAt: null, status: "live" }, NOW)).toBe(false);
		expect(jobIsOpen({ status: "live" }, NOW)).toBe(false);
	});
});

describe("takeBlockOf", () => {
	test("a qualified player with no run of the job may take it", () => {
		expect(takeBlockOf(job, taker, NO_FACTS)).toEqual({
			code: "",
			reasons: [],
		});
	});

	test("the author never, by user id or by steam id", () => {
		const own = { ...taker, userId: "author" };
		expect(takeBlockOf(job, own, NO_FACTS).code).toBe("OWN_CONTRACT");
		const alt = { ...taker, steamId: job.authorSteamId };
		expect(takeBlockOf(job, alt, NO_FACTS).reasons).toEqual([
			"You cannot take your own contract.",
		]);
	});

	test("gates, then the author's ban, then one run per player, then the author payout limit", () => {
		const gated = { ...NO_FACTS, gates: ["Reach level 5."], taken: true };
		expect(takeBlockOf(job, taker, gated)).toEqual({
			code: "NOT_ELIGIBLE",
			reasons: ["Reach level 5."],
		});
		const blocked = { ...NO_FACTS, authorBlocked: true, taken: true };
		expect(takeBlockOf(job, taker, blocked).code).toBe("AUTHOR_BLOCKED");
		const taken = { ...NO_FACTS, paid: 99, taken: true };
		expect(takeBlockOf(job, taker, taken).code).toBe("ALREADY_TAKEN");
		const capped = { ...NO_FACTS, paid: L.payoutsPerCompleterPerAuthor };
		expect(takeBlockOf(job, taker, capped)).toEqual({
			code: "AUTHOR_PAYOUT_LIMIT",
			reasons: [
				"One author can pay you for 3 contracts in 7 days. The ones you hold count too.",
			],
		});
		const under = { ...NO_FACTS, paid: L.payoutsPerCompleterPerAuthor - 1 };
		expect(takeBlockOf(job, taker, under).code).toBe("");
	});
});
