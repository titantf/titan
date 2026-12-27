/**
 * The sheets that load only with their feature (#1459). index.css is on
 * every page and nothing is drawn before it has arrived, so a feature's own
 * sheet stays out of it: each component that uses one of its classes imports
 * the sheet itself. This finds the component that forgot.
 */
import { describe, expect, test } from "bun:test";
import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { readStylesheet } from "./read-stylesheet";

const SRC = join(import.meta.dir, "..");
const COMMENTS = /\/\*[\s\S]*?\*\//g;
const RULE_HEAD = /([^{};]+)\{/g;
const CLASS = /\.(-?[a-zA-Z_][\w-]+)/g;
const TEXT = /"[^"\n]*"|`[^`]*`/g;
const WORD = /[\w-]+/g;
/** Names of files say nothing about the classes in use. */
const FROM = /\b(?:from|import)\s*\(?\s*"[^"\n]*"/g;

/** Sheet, and the sheets whose names or variables it needs beside it. */
const FEATURE_SHEETS: Record<string, string[]> = {
	achievements: [],
	arcade: [],
	"arcade-box": ["arcade"],
	"arcade-coin": [],
	auctions: [],
	battlepass: [],
	"birthday-cake": [],
	blueprints: [],
	"blueprints-output": ["blueprints"],
	"blueprints-press": ["blueprints"],
	"brand-cards": [],
	community: [],
	contracts: [],
	docs: [],
	gallery: [],
	"item-sound": [],
	"live-trade": [],
	market: [],
	"member-card": [],
	"pocket-wallet": [],
	podium: [],
	purchase: [],
	seasons: [],
	"servers-list": [],
	"site-own": [],
	"tf2-scene": [],
	thanks: [],
	unbox: ["brand-cards"],
	updates: [],
	"updates-entry": ["updates"],
	"xmas-season": ["seasons"],
};

/** The post and the feed are in packages/site, which cannot name a sheet. */
const DRAWS_POSTS = /"@\/components\/social\/(?:feed|post-card)"/;
const TYPE_IMPORT = /^import type [^;]+;/gm;

function classesOf(css: string): Set<string> {
	const found = new Set<string>();
	for (const [, head] of css.replace(COMMENTS, "").matchAll(RULE_HEAD)) {
		for (const [, name] of (head ?? "").matchAll(CLASS)) {
			if (name) {
				found.add(name);
			}
		}
	}
	return found;
}

const everywhere = classesOf(readStylesheet(join(SRC, "index.css")));
const components = readdirSync(SRC, { recursive: true, encoding: "utf8" })
	.filter((file) => file.endsWith(".tsx") && !file.endsWith(".test.tsx"))
	.map((file) => {
		const text = readFileSync(join(SRC, file), "utf8").replace(COMMENTS, "");
		const words = new Set(
			(text.replace(FROM, "").match(TEXT) ?? []).flatMap(
				(part) => part.match(WORD) ?? []
			)
		);
		return { file: relative(SRC, join(SRC, file)), text, words };
	});

describe("feature stylesheets", () => {
	const index = readFileSync(join(SRC, "index.css"), "utf8");

	for (const [sheet, beside] of Object.entries(FEATURE_SHEETS)) {
		test(`${sheet}.css is imported where it is used, and only there`, () => {
			expect(index).not.toContain(`"./${sheet}.css"`);
			// A plain word (`light`) or a name the shared sheets style too says
			// nothing about this sheet.
			const own = [
				...classesOf(readStylesheet(join(SRC, `${sheet}.css`))),
			].filter((name) => name.includes("-") && !everywhere.has(name));
			expect(own.length).toBeGreaterThan(0);
			const users = components.filter(({ words }) =>
				own.some((name) => words.has(name))
			);
			expect(users.length).toBeGreaterThan(0);
			const forgot = users
				.filter(({ text }) =>
					[sheet, ...beside].some((name) => !text.includes(`"@/${name}.css"`))
				)
				.map(({ file }) => file);
			expect(forgot).toEqual([]);
		});
	}

	test("announce.css is imported by what draws feed posts, and only there", () => {
		expect(index).not.toContain('"./announce.css"');
		const users = components.filter(({ text }) =>
			DRAWS_POSTS.test(text.replace(TYPE_IMPORT, ""))
		);
		expect(users.length).toBeGreaterThan(0);
		const forgot = users
			.filter(({ text }) => !text.includes('"@/announce.css"'))
			.map(({ file }) => file);
		expect(forgot).toEqual([]);
	});

	test("the site themes load only for who wears or tries one", () => {
		const globals = readFileSync(
			join(SRC, "../../../packages/ui/src/styles/globals.css"),
			"utf8"
		);
		expect(globals).not.toContain("site-themes.css");
		expect(index).not.toContain("site-themes.css");
	});
});
