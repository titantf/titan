// Emote codes of old posts that have no picture any more.
import { describe, expect, test } from "bun:test";
import { replaceGoneEmotes } from "./legacy-emotes";

const fix = (text: string) =>
	replaceGoneEmotes(text, (name) => name.toLowerCase() === "gg");

describe("replaceGoneEmotes", () => {
	test("standard codes become emoji, in any case", () => {
		expect(fix("rip :sob: :Thinking:")).toBe("rip 😭 🤔");
	});

	test("a deleted emote shows its name, one with a picture stays", () => {
		expect(fix("nice :gg: :OldDance: :so_sad:")).toBe(
			"nice :gg: *OldDance* *so\\_sad*"
		);
	});

	test("codes next to words and each other keep readable", () => {
		expect(fix("wow:OldDance:")).toBe("wow *OldDance*");
		expect(fix(":OldDance::OldDance:")).toBe("*OldDance* *OldDance*");
	});

	test("addresses, times, code and scope marks are no emotes", () => {
		for (const text of [
			"https://example.com/a:foo:b",
			"at 10:30:15",
			"std::chrono::x",
			"a:b:c",
			"`:OldDance:`",
			"```\n:OldDance:\n```",
		]) {
			expect(fix(text)).toBe(text);
		}
	});
});
