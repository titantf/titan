/// <reference types="bun" />
import { describe, expect, test } from "bun:test";
import { isOneEmoji, QUICK_REACTIONS } from "./emoji";
import { EMOJI_GROUPS } from "./emoji-list";

import {
	addRecent,
	findEmoji,
	plainEmoji,
	RECENT_MAX,
	readEmoji,
	readRecent,
	SKIN_TONES,
	withTone,
} from "./emoji-picker";

const GROUPS = readEmoji(EMOJI_GROUPS);
const ALL = GROUPS.flatMap((group) => group.items);
const found = (q: string) => findEmoji(GROUPS, q, 20).map((e) => e.emoji);

describe("the emoji list", () => {
	test("every emoji is one the server takes, in every skin tone, once", () => {
		const every = ALL.flatMap(({ emoji, toned }) =>
			toned ? SKIN_TONES.map(({ tone }) => withTone(emoji, tone)) : [emoji]
		);
		expect(every.filter((emoji) => !isOneEmoji(emoji))).toEqual([]);
		expect(new Set(every).size).toBe(every.length);
		expect(ALL.every((e) => e.name !== "")).toBe(true);
	});

	test("the quick reactions are in it", () => {
		const list = new Set(ALL.map((e) => e.emoji));
		expect(QUICK_REACTIONS.filter((emoji) => !list.has(emoji))).toEqual([]);
	});
});

describe("skin tones", () => {
	test("every person of an emoji takes it, their hands do not", () => {
		expect(withTone("👍", "🏽")).toBe("👍🏽");
		expect(withTone("✌️", "🏿")).toBe("✌🏿");
		expect(withTone("🧑‍🤝‍🧑", "🏻")).toBe("🧑🏻‍🤝‍🧑🏻");
		expect(withTone("🤝", "🏻")).toBe("🤝🏻");
		expect(withTone("👍", "")).toBe("👍");
	});

	test("one emoji in all tones is the same emoji", () => {
		expect(plainEmoji("✌🏿")).toBe(plainEmoji("✌️"));
	});
});

describe("search", () => {
	test("by name, by another word, by two words, in capitals", () => {
		expect(found("pizza")[0]).toBe("🍕");
		expect(found("lmao")).toContain("😂");
		expect(found("Red Heart")[0]).toBe("❤️");
		expect(found("poland")).toEqual(["🇵🇱"]);
	});

	test("nothing for nothing, and no more than asked for", () => {
		expect(found("  ")).toEqual([]);
		expect(found("qqqq")).toEqual([]);
		expect(found("face")).toHaveLength(20);
	});
});

describe("recently used", () => {
	test("the last one comes first, once, and the list stays short", () => {
		let stored: string | null = null;
		for (const { emoji } of ALL.slice(0, RECENT_MAX + 5)) {
			stored = addRecent(stored, emoji);
		}
		const third = readRecent(stored)[2] ?? "";
		const list = readRecent(addRecent(stored, third));
		expect(list).toHaveLength(RECENT_MAX);
		expect(list[0]).toBe(third);
		expect(new Set(list).size).toBe(list.length);
	});

	test("a broken store is an empty list", () => {
		expect(readRecent("{")).toEqual([]);
		expect(readRecent('{"a":1}')).toEqual([]);
		expect(readRecent(null)).toEqual([]);
	});
});
