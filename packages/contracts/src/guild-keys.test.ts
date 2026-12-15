// Look-alike keys (owner rule, 9 Dec): tags and names that read the same get
// the same key; invisible-only input is refused by the schemas.
import { describe, expect, test } from "bun:test";

import { guildLookKey, guildLooksSame } from "./guild-keys";
import { guildNameSchema, newGuildTagSchema } from "./guilds";
import { normalizeGuildName, normalizeGuildTag } from "./guilds-limits";

describe("guildLookKey", () => {
	test("case, confusable digits and letters fold together", () => {
		for (const [a, b] of [
			["TOP", "T0P"],
			["top", "TOP"],
			["Blind", "Bl1nd"],
			["Blind", "BIind"],
			["ill", "1LI"],
			["SAS", "5A5"],
			["ZED", "2ED"],
			["BOB", "8O8"],
			["Modern", "Modem"],
			["Wolves", "VVolves"],
		] as const) {
			expect([a, b, guildLookKey(a)]).toEqual([a, b, guildLookKey(b)]);
		}
	});

	test("Cyrillic and Greek look-alikes read as Latin", () => {
		// Cyrillic А В С Е Н К М О Р Т Х, Greek Α Β Ε Η Ι Κ Μ Ν Ο Ρ Τ Χ
		expect(guildLookKey("АВС")).toBe(guildLookKey("ABC"));
		expect(guildLookKey("НАСК")).toBe(guildLookKey("HACK"));
		expect(guildLookKey("ΚΑΤΕ")).toBe(guildLookKey("KATE"));
		expect(guildLookKey("ΤΟΡ")).toBe(guildLookKey("TOP"));
		// small Cyrillic о, р, а, е, с inside a Latin word
		expect(guildLookKey("pаss соrе")).toBe(guildLookKey("pass core"));
	});

	test("full-width forms, accents and invisible characters are dropped", () => {
		expect(guildLookKey("ＴＯＰ")).toBe(guildLookKey("TOP"));
		expect(guildLookKey("TÖP")).toBe(guildLookKey("TOP"));
		expect(guildLookKey("Tóp")).toBe(guildLookKey("TOP"));
		expect(guildLookKey("T​O‍P﻿")).toBe(guildLookKey("TOP"));
		expect(guildLookKey("T­O⁠P‮")).toBe(guildLookKey("TOP"));
		expect(guildLookKey("Blue 　  Moon")).toBe(guildLookKey("blue moon"));
	});

	test("nothing visible left is an empty key", () => {
		for (const blank of ["", "   ", "​‌‍", "⁠﻿", "ㅤㅤ", "⠀⠀", "́́"]) {
			expect(guildLookKey(blank)).toBe("");
		}
	});

	test("different tags stay different", () => {
		expect(guildLooksSame("TOP", "TIP")).toBe(false);
		expect(guildLooksSame("T1", "T2")).toBe(false);
		expect(guildLooksSame("Squad 12", "Squad 21")).toBe(false);
	});
});

describe("schemas", () => {
	test("tags and names are stored without invisible characters", () => {
		expect(normalizeGuildTag(" t​op ")).toBe("TOP");
		expect(normalizeGuildTag("ｔｏｐ")).toBe("TOP");
		expect(normalizeGuildName(" Blue​  Moon ")).toBe("Blue Moon");
	});

	test("invisible-only tags and names are refused", () => {
		for (const tag of ["​​", "ㅤㅤㅤ", "⠀⠀"]) {
			expect(newGuildTagSchema.safeParse(tag).success).toBe(false);
		}
		for (const name of ["​​​", "ㅤㅤㅤㅤ"]) {
			expect(guildNameSchema.safeParse(name).success).toBe(false);
		}
	});

	test("a tag that reads as a reserved one is reserved", () => {
		for (const tag of ["T1TAN", "M0D", "ADM1N", "R00T", "5TAFF", "M0DS"]) {
			const result = newGuildTagSchema.safeParse(tag);
			expect([tag, result.success]).toEqual([tag, false]);
		}
		expect(newGuildTagSchema.safeParse("TOP").success).toBe(true);
	});
});
