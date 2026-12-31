import { expect, test } from "bun:test";

import { balanceBase } from "./base";
import { BALANCE_LIST_IDS, BAN, isTextList, LINE_TEXT } from "./lists";
import { changeLine, statLine, statLines, statWords } from "./stat-words";

/** "−100%", "+299900%", or four digits in a row. */
const RAW = /[−-]100%|\d{4,}/;

test("every stat of every list has words, not the game's own name", () => {
	const lists = BALANCE_LIST_IDS.filter((list) => !isTextList(list));
	const raw = lists
		.flatMap((list) =>
			balanceBase(list).flatMap(({ attributes }) =>
				attributes.filter((row) => statWords(row).startsWith(`${row.name}:`))
			)
		)
		.map(({ name }) => name);
	expect([...new Set(raw)]).toEqual([]);
});

test("a stat says its value the way TF2 does", () => {
	expect(statWords({ name: "damage bonus", value: "1.5" })).toBe(
		"+50% damage bonus"
	);
	expect(statWords({ name: "Unknown stat", value: "2" })).toBe(
		"Unknown stat: 2"
	);
});

test("an extreme value says what happens in play (#1870)", () => {
	const words = (name: string, value: string) => statWords({ name, value });
	expect(words("apply z velocity on damage", "-999999")).toBe(
		"Slams enemies into the ground on hit"
	);
	expect(words("fire rate bonus", "-149")).toBe("No delay between shots");
	expect(words("Reload time decreased", "0")).toBe("Reloads instantly");
	expect(words("effect bar recharge rate increased", "0.0001")).toBe(
		"Recharges instantly"
	);
	expect(words("damage bonus", "3000")).toBe("3,000× damage");
	expect(words("dmg taken from fire reduced", "-4")).toBe("Immune to fire");
	expect(words("dmg taken increased", "301")).toBe("Takes 301× damage");
	expect(words("max health additive bonus", "250000")).toContain("250,000");
	// Its tone stays the game's.
	expect(statLine({ name: "damage penalty", value: "0" }).tone).toBe("bad");
	expect(statLine({ name: "fire rate bonus", value: "0" }).tone).toBe("good");
});

test("no stat of a list shows a raw extreme number", () => {
	const raw = BALANCE_LIST_IDS.filter((list) => !isTextList(list))
		.flatMap((list) => balanceBase(list))
		.flatMap(({ attributes }) => attributes.map(statWords))
		.filter((text) => RAW.test(text));
	expect([...new Set(raw)]).toEqual([]);
});

test("two extreme values with the same words show their numbers", () => {
	const line = changeLine({
		after: "-5",
		before: "0",
		name: "fire rate bonus",
	});
	expect(line).toContain("No delay between shots (0)");
	expect(line).toContain("No delay between shots (-5)");
});

test("good and bad are the game's, also of what TF2 hides", () => {
	const tone = (name: string, value: string) => statLine({ name, value }).tone;
	expect(tone("Reload time decreased", "0.8")).toBe("good");
	expect(tone("damage penalty", "0.8")).toBe("bad");
	expect(tone("damage bonus HIDDEN", "1.5")).toBe("good");
	expect(tone("damage bonus HIDDEN", "1")).toBe("plain");
	expect(tone("Unknown stat", "2")).toBe("plain");
	expect(statLine(BAN).tone).toBe("plain");
});

test("a number TF2 leaves out of its sentence is still said", () => {
	expect(statLine({ name: "air dash count", value: "10" })).toEqual({
		text: "10 extra air jumps",
		tone: "good",
	});
});

test("a weapon's stats are good, then bad, then neutral", () => {
	const lines = statLines([
		{ name: "Unknown stat", value: "2" },
		{ name: "damage penalty", value: "0.8" },
		{ name: "fire rate bonus", value: "0.5" },
	]);
	expect(lines.map(({ tone }) => tone)).toEqual(["good", "bad", "plain"]);
});

test("a ban is a word, not a number", () => {
	const { name, value } = BAN;
	expect(statWords(BAN)).toBe("Banned");
	expect(changeLine({ after: value, before: null, name })).toBe("banned");
	expect(changeLine({ after: null, before: value, name })).toBe(
		"allowed again"
	);
});

test("a subtitle is its text, in one row", () => {
	expect(statWords({ name: LINE_TEXT, value: "Get to\nthe gate!" })).toBe(
		"Get to the gate!"
	);
	const change = { after: "New\ntext", before: "Old", name: LINE_TEXT };
	expect(changeLine(change)).toBe("New text");
});

test("a change says the old and the new value", () => {
	const line = changeLine({ after: "2", before: "1.5", name: "damage bonus" });
	expect(line).toContain("50%");
	expect(line).toContain("100%");
});

test("a change that makes shots slower does not say they fly faster", () => {
	const line = changeLine({
		after: "2",
		before: "200",
		name: "Projectile speed increased",
	});
	expect(line).toBe(
		"Projectile speed: 200× projectile speed to 2× projectile speed"
	);
});

test("old and new count the same way once one of them is many times", () => {
	const line = (before: string, after: string) =>
		changeLine({ after, before, name: "damage bonus" });
	expect(line("11", "8")).toEndWith("11× damage to 8× damage");
	expect(line("8", "11")).toEndWith("8× damage to 11× damage");
	expect(line("11", "0")).toContain("No damage");
	expect(line("11", "1")).not.toContain("1× damage to 1×");
});

test("a value that goes the other way says so, and is good or bad for it", () => {
	const line = (name: string, value: string) => statLine({ name, value });
	expect(line("dmg taken increased", "0.9")).toEqual({
		text: "−10% damage vulnerability on wearer",
		tone: "good",
	});
	expect(line("dmg taken increased", "1.25").tone).toBe("bad");
	expect(line("dmg penalty while half alive", "2")).toEqual({
		text: "2× damage above half health",
		tone: "good",
	});
	expect(line("dmg penalty while half alive", "0.75")).toEqual({
		text: "25% decrease in damage when health >50% of max",
		tone: "bad",
	});
	expect(line("charge time increased", "-0.5").tone).toBe("bad");
	expect(line("charge time increased", "10").tone).toBe("good");
	expect(line("dmg falloff decreased", "5").tone).toBe("bad");
	expect(line("dmg falloff decreased", "0.5").tone).toBe("good");
});
