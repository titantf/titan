import { describe, expect, test } from "bun:test";

import {
	effectiveEffectFunction,
	effectTextMessage,
	effectTextProblem,
	parseEffectFunction,
	renderEffectTemplate,
} from "./item-effect-functions";
import {
	DIVIDER_SYMBOLS,
	GRAVESTONE_SECONDS,
	GRAVESTONE_SERVER_CAP,
	ITEM_EFFECT_SLOTS,
	ITEM_EFFECTS,
	type ItemEffectSpec,
	itemEffectByKey,
	itemEffectBySlot,
	itemEffectOf,
	starTag,
} from "./item-effects";
import { ITEM_TYPE_EXPLANATIONS, itemTypeExplanation } from "./item-schema";
import {
	BLOCKED_FRAGMENTS,
	BLOCKED_WORDS,
	blockedTerm,
	ITEM_TEXT_PALETTE,
	itemTextColor,
	plainTextProblem,
} from "./item-text-rules";

const KEY_RE = /^[a-z0-9]+$/;
const LOWER_RE = /^[a-z]+$/;

test("a drawn tag sits between one pair of stars", () => {
	expect(starTag("GHOST", "*SPEC*")).toBe("*GHOST*");
	expect(starTag("*GHOST*", "*SPEC*")).toBe("*GHOST*");
	expect(starTag("**GHOST", "*SPEC*")).toBe("*GHOST*");
	expect(starTag("A*B", "*DEAD*")).toBe("*A*B*");
	expect(starTag("", "*SPEC*")).toBe("*SPEC*");
	expect(starTag("***", "*DEAD*")).toBe("*DEAD*");
	expect(starTag(null, "*DEAD*")).toBe("*DEAD*");
});

const spec = (type: string): ItemEffectSpec => {
	const s = itemEffectOf(type);
	if (!s) {
		throw new Error(type);
	}
	return s;
};

describe("registry", () => {
	test("the ten types, unique slots and keys after the name tag slot", () => {
		expect(ITEM_EFFECTS.map((s) => s.type)).toEqual([
			"Prefix Divider",
			"Hud Title",
			"Join Message",
			"Join Team Message",
			"Leave Message",
			"Death Card",
			"Spectator Tag",
			"Dead Tag",
			"Chat Bubble",
			"Gravestone Message",
		]);
		expect(ITEM_EFFECT_SLOTS).toHaveLength(17);
		expect(new Set(ITEM_EFFECT_SLOTS.map((s) => s.slot)).size).toBe(17);
		expect(new Set(ITEM_EFFECT_SLOTS.map((s) => s.key)).size).toBe(17);
		expect(ITEM_EFFECT_SLOTS.map((s) => s.slot)).toEqual([
			...Array.from({ length: 16 }, (_, i) => 61 + i),
			80,
		]);
		for (const s of ITEM_EFFECT_SLOTS) {
			expect(s.key).toMatch(KEY_RE);
			expect(itemEffectBySlot(s.slot)).toBe(s.spec);
			expect(itemEffectByKey(s.key)).toBe(s.spec);
		}
		expect(spec("Chat Bubble").slots.map((s) => s.key)).toEqual(
			Array.from({ length: 8 }, (_, i) => `chatbubble${i + 1}`)
		);
	});

	test("every type has its one shared explanation", () => {
		for (const s of ITEM_EFFECTS) {
			expect(Object.hasOwn(ITEM_TYPE_EXPLANATIONS, s.type)).toBe(true);
			expect(itemTypeExplanation(s.type)).toBe(
				ITEM_TYPE_EXPLANATIONS[s.type] ?? null
			);
		}
	});

	test("Join Team Message is not a Join Message; prefixed types resolve", () => {
		expect(itemEffectOf("Join Team Message")?.type).toBe("Join Team Message");
		expect(itemEffectOf("Join Message")?.type).toBe("Join Message");
		expect(itemEffectOf("Limited Hud Title")?.type).toBe("Hud Title");
		expect(itemEffectOf("Name Tag")).toBeNull();
		expect(itemEffectOf("Chat Dye")).toBeNull();
		expect(itemEffectOf("")).toBeNull();
	});

	test("Designer's limits", () => {
		expect(spec("Prefix Divider").maxLength).toBe(3);
		expect(spec("Hud Title").maxLength).toBe(24);
		expect(spec("Join Message").maxLength).toBe(64);
		expect(spec("Leave Message").maxLength).toBe(64);
		expect(spec("Join Team Message").maxLength).toBe(64);
		expect(spec("Death Card").maxLength).toBe(80);
		expect(spec("Spectator Tag").maxLength).toBe(10);
		expect(spec("Dead Tag").maxLength).toBe(10);
		expect(spec("Chat Bubble").maxLength).toBe(32);
		expect(spec("Gravestone Message").maxLength).toBe(64);
	});

	test("only a Gravestone Message needs Titan+ to write its text", () => {
		expect(ITEM_EFFECTS.filter((s) => s.plusText).map((s) => s.type)).toEqual([
			"Gravestone Message",
		]);
	});

	test("few gravestones, for a short time", () => {
		expect(GRAVESTONE_SECONDS).toBeLessThanOrEqual(30);
		expect(GRAVESTONE_SERVER_CAP).toBeLessThanOrEqual(16);
	});
});

describe("chat bubbles", () => {
	const bubble = spec("Chat Bubble");

	test("staff phrases with an optional readable colour", () => {
		expect(parseEffectFunction(bubble, "|Nice shot!")).toEqual({
			ok: true,
			value: { color: "#FFFFFF", text: "Nice shot!" },
		});
		expect(parseEffectFunction(bubble, "#64E765|gg").ok).toBe(true);
		expect(parseEffectFunction(bubble, "#010203|gg")).toEqual({
			ok: false,
			problem: "color",
		});
	});

	test("never blank (players do not write bubbles), limited length, plain", () => {
		expect(parseEffectFunction(bubble, "#FFFFFF|")).toEqual({
			ok: false,
			problem: "empty",
		});
		expect(effectiveEffectFunction(bubble, "#FFFFFF|", "Anything")).toBe("");
		expect(effectTextProblem(bubble, "x".repeat(33))).toBe("too-long");
		expect(effectTextProblem(bubble, "<script>")).toBe("markup");
		expect(effectTextProblem(bubble, "Admin here")).toBe("blocked");
	});
});

describe("function strings", () => {
	test("valid functions of every type", () => {
		const ok: [string, string][] = [
			["Prefix Divider", "#FFD700|»"],
			["Prefix Divider", "#ffd700|★→"],
			["Hud Title", "#4BDEFF|The Night Shift"],
			["Join Message", "#64E765|{name} rolled in"],
			["Join Team Message", "#FF4040|{name} sided with {team}"],
			["Leave Message", "#C8CBC2|{name} went for snacks"],
			["Death Card", "#EF4293|Not like this."],
			["Spectator Tag", "#C8CBC2|*WATCHING*"],
			["Dead Tag", "#FF4040|*GHOST*"],
			["Gravestone Message", "#FFFFFF|Told you so"],
		];
		for (const [type, fn] of ok) {
			const parsed = parseEffectFunction(spec(type), fn);
			expect(parsed.ok).toBe(true);
		}
		const lower = parseEffectFunction(spec("Prefix Divider"), "#ffd700|»");
		expect(lower.ok && lower.value.color).toBe("#FFD700");
	});

	test("blank items are personal, except the divider", () => {
		const blank = parseEffectFunction(spec("Hud Title"), "#FFFFFF|");
		expect(blank).toEqual({
			ok: true,
			value: { color: "#FFFFFF", text: "" },
		});
		expect(parseEffectFunction(spec("Prefix Divider"), "#FFFFFF|")).toEqual({
			ok: false,
			problem: "empty",
		});
	});

	test("format and colour problems", () => {
		const s = spec("Hud Title");
		expect(parseEffectFunction(s, "")).toEqual({
			ok: false,
			problem: "format",
		});
		expect(parseEffectFunction(s, "FFD700")).toEqual({
			ok: false,
			problem: "format",
		});
		expect(parseEffectFunction(s, "#123456|Hi")).toEqual({
			ok: false,
			problem: "color",
		});
		expect(parseEffectFunction(s, "FFD700|Hi")).toEqual({
			ok: false,
			problem: "color",
		});
		expect(parseEffectFunction(s, null)).toEqual({
			ok: false,
			problem: "format",
		});
	});

	test("templates must name the player", () => {
		expect(
			parseEffectFunction(spec("Join Message"), "#FFFFFF|Hello everyone")
		).toEqual({ ok: false, problem: "missing-name" });
		expect(
			parseEffectFunction(spec("Join Message"), "#FFFFFF|{name} joined {team}")
		).toEqual({ ok: false, problem: "markup" });
	});
});

describe("abuse", () => {
	const title = spec("Hud Title");
	const tag = spec("Dead Tag");
	const quote = spec("Death Card");

	test("staff and system imitation", () => {
		for (const text of [
			"Admin",
			"ADMlN",
			"Adm1n",
			"4dm1n",
			"A d m i n",
			"Moderator",
			"[SM] Notice",
			"Console: restart",
			"titan.tf | Event",
			"аdmin",
			"Ａｄｍｉｎ",
			"Staff Team",
			"VAC banned",
			"Server Owner",
			"discord.gg/abc",
			"go to example.com",
		]) {
			expect(effectTextProblem(title, text)).toBe("blocked");
		}
	});

	test("normal words with blocked letters inside are fine", () => {
		for (const text of ["Model Citizen", "Devil Mode", "Smash", "Vacation"]) {
			expect(effectTextProblem(title, text)).toBeNull();
		}
	});

	test("over-long text", () => {
		expect(effectTextProblem(tag, "x".repeat(11))).toBe("too-long");
		expect(effectTextProblem(tag, "x".repeat(10))).toBeNull();
		expect(effectTextProblem(quote, "a".repeat(81))).toBe("too-long");
		// Characters, not UTF-16 units: ten emoji fit a ten character tag.
		expect(effectTextProblem(tag, "★".repeat(10))).toBeNull();
	});

	test("markup and control characters", () => {
		for (const text of [
			"<b>Boss</b>",
			"{red}Boss",
			"\\#FF0000Boss",
			"100%s",
			"`code`",
		]) {
			expect(effectTextProblem(title, text)).toBe("markup");
		}
		for (const text of [
			"Boss\u0007",
			"\u0001Boss",
			"Boss\nNext",
			"Bo\u200Bss",
			"\u202EssoB",
			"Boss\u00AD",
		]) {
			expect(effectTextProblem(title, text)).toBe("control");
		}
		expect(effectTextProblem(title, "  Boss")).toBe("spacing");
		expect(effectTextProblem(title, "Big  Boss")).toBe("spacing");
		expect(effectTextProblem(title, "Z\u0301\u0302\u0303")).toBe("marks");
	});

	test("any colour that reads on the chat box, none too dark", () => {
		expect(itemTextColor("#FF0000")).toBe("#FF0000");
		expect(itemTextColor("#ff4040")).toBe("#FF4040");
		expect(itemTextColor("#123456")).toBeNull();
		expect(itemTextColor("#000000")).toBeNull();
		expect(itemTextColor("FF0000")).toBeNull();
		expect(itemTextColor("#FF00")).toBeNull();
		expect(ITEM_TEXT_PALETTE).toHaveLength(16);
		for (const { hex } of ITEM_TEXT_PALETTE) {
			expect(itemTextColor(hex)).toBe(hex);
		}
	});

	test("divider symbols", () => {
		const div = spec("Prefix Divider");
		expect(effectTextProblem(div, "»»»")).toBeNull();
		expect(effectTextProblem(div, "»»»»")).toBe("too-long");
		expect(effectTextProblem(div, "A")).toBe("symbols");
		expect(effectTextProblem(div, " »")).toBe("symbols");
		expect(effectTextProblem(div, "\u0007")).toBe("symbols");
		expect(DIVIDER_SYMBOLS.length).toBeGreaterThan(10);
	});

	test("the lists hold only folded lower case letters", () => {
		for (const w of [...BLOCKED_WORDS, ...BLOCKED_FRAGMENTS]) {
			expect(w).toMatch(LOWER_RE);
		}
		expect(blockedTerm("nothing here")).toBeNull();
		expect(plainTextProblem("", { maxLength: 5 })).toBe("empty");
	});

	test("messages read without em dashes", () => {
		for (const problem of [
			"blocked",
			"too-long",
			"symbols",
			"missing-name",
			"markup",
		] as const) {
			expect(effectTextMessage(title, problem).includes("—")).toBe(false);
		}
	});
});

describe("effective function and templates", () => {
	test("own text of a blank item, checked again", () => {
		const s = spec("Hud Title");
		expect(effectiveEffectFunction(s, "#FFFFFF|", "  Night Owl ")).toBe(
			"#FFFFFF|Night Owl"
		);
		expect(effectiveEffectFunction(s, "#FFFFFF|", "Admin")).toBe("");
		expect(effectiveEffectFunction(s, "#FFFFFF|", null)).toBe("");
		expect(effectiveEffectFunction(s, "#FFFFFF|Fixed", "Mine")).toBe(
			"#FFFFFF|Fixed"
		);
		expect(effectiveEffectFunction(s, "#000000|Fixed", null)).toBe("");
	});

	test("placeholders fill in one pass", () => {
		expect(
			renderEffectTemplate("{name} joined {team}", {
				name: "{team}",
				team: "RED",
			})
		).toBe("{team} joined RED");
	});
});
