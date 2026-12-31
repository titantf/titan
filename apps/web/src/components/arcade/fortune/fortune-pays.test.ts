/// <reference types="bun" />
import { expect, test } from "bun:test";
import {
	fortuneNewBoard,
	fortuneSettleLine,
} from "@hype/contracts/fortune-board";
import { FORTUNE_BETS } from "@hype/contracts/fortune-catalog";

import { uberPays } from "./fortune-pays";

test("three Ubers say what they give at every bet (#6145)", () => {
	const board = fortuneNewBoard(0);
	for (const bet of FORTUNE_BETS) {
		const { coins, core } = fortuneSettleLine(
			board,
			{ kind: "shield" },
			bet,
			0,
			false
		);
		const text = uberPays(0, bet);
		expect(text).toStartWith(
			`${core.shields} ${core.shields === 1 ? "Uber" : "Ubers"}. `
		);
		expect(text).toContain("get 300 coins for each one");
		expect(coins).toBe((bet - core.shields) * 300);
	}
});
