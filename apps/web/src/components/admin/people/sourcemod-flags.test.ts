/// <reference types="bun" />

import { describe, expect, test } from "bun:test";

import {
	immunitySummary,
	parseStaffFlags,
	staffFlagsSummary,
} from "./sourcemod-flags";

describe("parseStaffFlags", () => {
	test("the default staff flags", () => {
		const flags = parseStaffFlags("abcfjkot:80");
		expect(flags.letters).toBe("abcfjkot");
		expect(flags.immunity).toBe(80);
		expect(flags.root).toBe(false);
		expect(flags.unknown).toEqual([]);
		expect(flags.allows.map((a) => a.letter)).toEqual([
			"a",
			"b",
			"c",
			"f",
			"j",
			"k",
			"o",
			"t",
		]);
		expect(flags.allows.map((a) => a.label)).toEqual([
			"Reserved slot",
			"Admin commands",
			"Kick players",
			"Slay and slap players",
			"Admin chat",
			"Start votes",
			"Moderator commands",
			"Titan Plus commands",
		]);
	});

	test("every standard SourceMod letter has words", () => {
		const flags = parseStaffFlags("abcdefghijklmnopqrstz");
		expect(flags.allows).toHaveLength(21);
		expect(flags.unknown).toEqual([]);
		const words = (letter: string) =>
			flags.allows.find((a) => a.letter === letter)?.label;
		expect(words("d")).toBe("Ban players");
		expect(words("e")).toBe("Unban players");
		expect(words("g")).toBe("Change the map");
		expect(words("m")).toBe("RCON");
		expect(words("r")).toBe("Titan Plus perks");
		expect(words("z")).toBe("Everything (root)");
	});

	test("no immunity, zero immunity and a capped one", () => {
		expect(parseStaffFlags("cd").immunity).toBeNull();
		expect(parseStaffFlags("cd:0").immunity).toBeNull();
		expect(parseStaffFlags("cd:100").immunity).toBe(100);
		expect(parseStaffFlags("cd:250").immunity).toBe(100);
		expect(parseStaffFlags("cd:abc").immunity).toBeNull();
	});

	test("tolerates spaces, upper case, duplicates and stray characters", () => {
		const flags = parseStaffFlags("  ABca-1 : 5 ");
		expect(flags.letters).toBe("abc");
		expect(flags.immunity).toBe(5);
	});

	test("letters SourceMod does not define are reported, not explained", () => {
		const flags = parseStaffFlags("cxw");
		expect(flags.allows.map((a) => a.letter)).toEqual(["c"]);
		expect(flags.unknown).toEqual(["x", "w"]);
	});

	test("empty input", () => {
		for (const raw of ["", null, undefined, ":80"]) {
			const flags = parseStaffFlags(raw);
			expect(flags.letters).toBe("");
			expect(flags.allows).toEqual([]);
			expect(flags.root).toBe(false);
		}
	});
});

describe("staffFlagsSummary", () => {
	test("a moderator", () => {
		expect(staffFlagsSummary("cdko:50")).toBe(
			"Kick players, ban players, start votes, moderator commands."
		);
	});

	test("RCON and Titan Plus keep their capitals mid sentence", () => {
		expect(staffFlagsSummary("cmt")).toBe(
			"Kick players, RCON, Titan Plus commands."
		);
	});

	test("root wins over everything else", () => {
		expect(staffFlagsSummary("abcz:99")).toBe(
			"Everything on the game servers."
		);
	});

	test("no flags", () => {
		expect(staffFlagsSummary("")).toBe("No game server rights.");
		expect(staffFlagsSummary(":80")).toBe("No game server rights.");
	});
});

describe("immunitySummary", () => {
	test("says who is protected from whom", () => {
		expect(immunitySummary("abc:80")).toBe(
			"Immunity 80: staff with a lower number cannot kick or ban them."
		);
		expect(immunitySummary("abc")).toBeNull();
	});
});
