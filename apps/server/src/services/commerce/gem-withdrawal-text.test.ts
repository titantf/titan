// The sentence about withdrawing gems in the docs (#524): it says the rate the
// server uses, and never promises winnings.
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
	GEM_WITHDRAWAL_TEXT,
	WINNINGS_NOTE,
} from "@hype/contracts/gem-withdrawals";

import { WITHDRAW_GEMS_PER_REFINED } from "./constants";

const A_NUMBER = /\d/;

describe("the text about withdrawing gems", () => {
	test("open: which gems, the rate, and never winnings", () => {
		expect(GEM_WITHDRAWAL_TEXT.open).toContain(
			`${WITHDRAW_GEMS_PER_REFINED.toLocaleString("en-US")} gems per Refined Metal`
		);
		expect(GEM_WITHDRAWAL_TEXT.open).toContain(
			"anything you win in a game of chance, can never be withdrawn"
		);
		expect(GEM_WITHDRAWAL_TEXT.open).not.toContain("cannot be withdrawn");
	});

	test("open: staff check first, and the gems come back if it fails", () => {
		expect(GEM_WITHDRAWAL_TEXT.steps).toContain("Staff check every order");
		expect(GEM_WITHDRAWAL_TEXT.steps).toContain(
			"declined, expires or is cancelled, your gems come back"
		);
		expect(GEM_WITHDRAWAL_TEXT.steps).toContain("staff look at your order");
	});

	test("open: what an account needs, without numbers staff can change", () => {
		for (const need of [
			"linked Steam account",
			"level",
			"playing time",
			"account age",
			"no ban on Titan",
			"no trade ban on Titan or Steam",
			"trade reputation",
		]) {
			expect(GEM_WITHDRAWAL_TEXT.rules).toContain(need);
		}
		expect(GEM_WITHDRAWAL_TEXT.rules.replace("24 hours", "")).not.toMatch(
			A_NUMBER
		);
	});

	test("the game servers say the same about winnings (#5104)", () => {
		const include = readFileSync(
			join(
				import.meta.dir,
				"../../../../../game/tf/addons/sourcemod/scripting/include/titan/arcade.inc"
			),
			"utf8"
		);
		expect(include).toContain(
			`#define TITAN_WINNINGS_NOTE "${WINNINGS_NOTE.replace(" as ", "\\nas ")}"`
		);
	});

	test("closed: gems cannot leave", () => {
		expect(GEM_WITHDRAWAL_TEXT.closed).toContain("cannot be withdrawn");
	});
});
