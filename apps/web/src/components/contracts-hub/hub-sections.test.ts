import { expect, test } from "bun:test";

import { DAY, HOUR } from "@hype/contracts/contract-time";

import { clockLine, nextReward, sectionsOf } from "./hub-sections";
import { sampleHub } from "./sample-hub";

const NOW = Date.UTC(2026, 10, 30, 15, 0, 0);
const hub = sampleHub(NOW, "busy");
const byId = (id: string) => {
	const found = hub.contracts.find((c) => c.id === id);
	if (!found) {
		throw new Error(`no sample contract ${id}`);
	}
	return found;
};

test("a list is cut by state, in one order, and no part is empty", () => {
	const sections = sectionsOf(hub.contracts, NOW);
	expect(sections.map((s) => s.id)).toEqual([
		"active",
		"completed",
		"ended",
		"locked",
	]);
	expect(sections.reduce((n, s) => n + s.list.length, 0)).toBe(
		hub.contracts.length
	);
	expect(sections.find((s) => s.id === "completed")?.ready).toBe(1);
	// Ran out of time or late for good: not completed.
	expect(sections.find((s) => s.id === "ended")?.list.map((c) => c.id)).toEqual(
		["done-stand", "done-late"]
	);
	expect(sectionsOf([], NOW)).toEqual([]);
});

test("a campaign says what its next step pays, a contract its own pay", () => {
	expect(nextReward(byId("pack-smissmas"))).toEqual([
		{ amount: 250, kind: "xp" },
	]);
	const cart = byId("job-cart");
	expect(nextReward(cart)).toEqual(cart.rewards);
});

test("a row's clock follows the state", () => {
	const cart = byId("job-cart");
	expect(clockLine(cart, NOW)).toEndWith(" left");
	expect(clockLine(cart, NOW + DAY + 23 * HOUR)).toStartWith("Late, fee in ");
	expect(clockLine(byId("job-medic"), NOW)).toBe("Ready to claim");
	expect(clockLine(byId("quest-medics"), NOW)).toBe("No time limit");
	expect(clockLine(byId("class-decade"), NOW)).toBe(
		"Needs level 80. You are level 42."
	);
});
