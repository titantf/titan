/// <reference types="bun" />
// A bet whose answer got lost was paid twice once the slip changed (#6528).
import { describe, expect, test } from "bun:test";
import { ApiError } from "@hype/contracts/http-client";

import { alreadyPaid, unansweredBet, unansweredOf } from "./repeat-bet";

const BET = { coins: 10, round: 7, table: "scrap" };

const sent = (error: unknown) => ({ error, variables: BET });

describe("a bet without an answer", () => {
	test("goes out again as it was while its round runs", () => {
		for (const error of [
			new TypeError("Failed to fetch"),
			new ApiError(502, "HTTP_502", "Bad gateway"),
			new ApiError(503, "OUTCOME_UNKNOWN", "Maybe saved"),
			new ApiError(409, "IN_PROGRESS", "Still working"),
		]) {
			expect(unansweredBet(sent(error), 7)).toBe(BET);
		}
	});

	test("does not hold the slip of the next round", () => {
		expect(unansweredBet(sent(new TypeError("Failed to fetch")), 8)).toBeNull();
	});

	test("coins for a poker stack are held without a round", () => {
		const coins = { coins: 100, table: "scrap" };
		const error = new TypeError("Failed to fetch");
		expect(unansweredOf({ error, variables: coins })).toBe(coins);
	});
});

describe("a bet with an answer", () => {
	test("a refusal leaves the slip free to change", () => {
		const refused = new ApiError(409, "CLOSED", "Betting is over");
		expect(unansweredBet(sent(refused), 7)).toBeNull();
		expect(unansweredBet(sent(null), 7)).toBeNull();
	});

	test("one that was paid, with its answer gone, is done", () => {
		const paid = new ApiError(409, "IDEMPOTENT_REPLAY_UNAVAILABLE", "Paid");
		expect(alreadyPaid(paid)).toBe(true);
		expect(unansweredBet(sent(paid), 7)).toBeNull();
		expect(alreadyPaid(new TypeError("Failed to fetch"))).toBe(false);
	});
});
