import { describe, expect, test } from "bun:test";
import type { BountyHead } from "@hype/contracts/bounty-head";

import { headLabel, headLines } from "./head-text";

const HEAD: BountyHead = {
	amountCents: 50_000,
	claimedAt: "2026-12-22T12:00:00.000Z",
	class: "soldier",
	items: [],
	server: { id: "s1", name: "Titan 2Fort" },
	team: "red",
	victim: { name: "Rocket Joe", steamId: "76561198000000001" },
};

describe("the words of a bounty head", () => {
	test("whose it is, the bounty, when and where", () => {
		expect(headLabel(HEAD)).toBe("The head of Rocket Joe");
		const [whose, bounty, taken] = headLines(HEAD);
		expect(whose).toBe("The head of Rocket Joe");
		expect(bounty).toContain("500");
		expect(taken).toEndWith("on Titan 2Fort");
	});

	test("a server that is not known any more is left out", () => {
		expect(headLines({ ...HEAD, server: null })[2]).not.toContain(" on ");
	});
});
