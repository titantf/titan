/// <reference types="bun" />

// No preview may show a heart that a phone turns into an emoji (#4583).
import { describe, expect, test } from "bun:test";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { prefixRuns } from "@hype/contracts/chat-prefix-look";
import { DIVIDER_SYMBOLS } from "@hype/contracts/item-effects";
import { PLUS_HEART } from "@hype/contracts/role-marks";
import { renderToStaticMarkup } from "react-dom/server";

import { HeartText } from "./heart-text";

const html = (text: string) =>
	renderToStaticMarkup(<HeartText>{text}</HeartText>);

/** A heart without the sign that keeps it text, or one that is only an emoji. */
const EMOJI_HEART =
	/[\u2764\u2665](?!\uFE0E)|\u2763|[\u{1F493}-\u{1F49F}\u{1F5A4}\u{1F90D}\u{1F90E}\u{1F9E1}\u{1FA75}-\u{1FA77}]/u;
/** The same hearts written as a code. */
const HEART_CODE =
	/\\u\{?276[34]|\\u\{?2665\}?(?!\\u\{?FE0E)|&hearts;|&#(?:x276[34]|x2665|1008[34]|9829);/i;

const ROOT = join(import.meta.dir, "../../../../..");
const DIRS = [
	"apps/desktop/src",
	"apps/web/src",
	"packages/site/src",
	"packages/ui/src",
];
const SOURCE = /\.(?:css|json|mdx?|tsx?)$/;
const TEST_FILE = /\.test\.tsx?$/;
const ALLOWED = new Set([
	// Finds the hearts and draws them.
	"packages/site/src/components/social/heart-text.tsx",
	// Hearts that fall on the launcher on Valentine's Day.
	"apps/desktop/src/lib/season.ts",
]);

const walk = (dir: string, out: string[] = []): string[] => {
	for (const name of readdirSync(dir)) {
		if (name === "node_modules" || name.startsWith(".")) {
			continue;
		}
		const path = join(dir, name);
		if (statSync(path).isDirectory()) {
			walk(path, out);
		} else if (SOURCE.test(name) && !TEST_FILE.test(name)) {
			out.push(path);
		}
	}
	return out;
};

describe("HeartText", () => {
	test("leaves text without a heart alone", () => {
		expect(html("gg")).toBe("gg");
	});

	test("draws each heart in the heart font, as text", () => {
		for (const heart of ["\u2764", "\u2764\uFE0F", "\u2665", PLUS_HEART]) {
			const shown = html(`I ${heart} TF2`);
			expect(shown).toContain("Titan_Heart");
			expect(shown).toContain(`>${PLUS_HEART}</span> TF2`);
			expect(shown).not.toMatch(EMOJI_HEART);
		}
	});

	test("draws the hearts of the chat prefixes and the Prefix Divider", () => {
		// "I \u2665 Titan+", for a player without it.
		const prefix = (prefixRuns(21, { level: 1, plus: false }) ?? [])
			.map((run) => run.text)
			.join("");
		const texts = [prefix, ...DIVIDER_SYMBOLS];
		expect(prefix).toMatch(EMOJI_HEART);
		for (const text of texts) {
			expect(html(text)).not.toMatch(EMOJI_HEART);
		}
	});
});

test("no page or launcher source writes a heart that can be an emoji", () => {
	const found = DIRS.flatMap((dir) => walk(join(ROOT, dir)))
		.map((path) => ({
			name: relative(ROOT, path).replaceAll("\\", "/"),
			text: readFileSync(path, "utf8"),
		}))
		.filter(({ name }) => !ALLOWED.has(name))
		.filter(({ text }) => EMOJI_HEART.test(text) || HEART_CODE.test(text))
		.map(({ name }) => name);
	// Write PLUS_HEART, or put the text through HeartText.
	expect(found).toEqual([]);
});
