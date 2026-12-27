/// <reference types="bun" />

/**
 * A player in a staff list looks as they do everywhere on the site: their
 * avatar, flair and level (#2581), and their profile card (#1071). All of it
 * is read by the SteamID, so every Person is given one. If this fails: pass
 * `steamId` to the new Person, and send it with the row when the API does not
 * yet. A row that is a link itself leaves out `id`, not `steamId`.
 */

import { describe, expect, test } from "bun:test";
import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";

const ROOT = join(import.meta.dir, "../../../../../..");
const SOURCE = "apps/web/src";
const TEST_FILE = /\.test\.tsx$/;
/** One `<Person … />`, up to the end of its tag. */
const PERSON = /<Person\s[\s\S]*?\/>/g;
const STEAM_ID = /\bsteamId=/;

const withoutSteamId = readdirSync(join(ROOT, SOURCE), {
	encoding: "utf8",
	recursive: true,
})
	.filter((name) => name.endsWith(".tsx") && !TEST_FILE.test(name))
	.map((name) => join(ROOT, SOURCE, name))
	.filter((path) =>
		(readFileSync(path, "utf8").match(PERSON) ?? []).some(
			(tag) => !STEAM_ID.test(tag)
		)
	)
	.map((path) => relative(ROOT, path).replaceAll("\\", "/"))
	.sort();

describe("staff lists", () => {
	test("the pattern sees a Person without a SteamID", () => {
		const tag = '<Person\n\tavatar={a}\n\tid={id}\n\tname="Ann"\n/>';
		expect(tag.match(PERSON)).toEqual([tag]);
		expect(STEAM_ID.test(tag)).toBe(false);
		expect(STEAM_ID.test('<Person id={id} name="Ann" steamId={s} />')).toBe(
			true
		);
	});

	test("show every player with their flair, level and profile card", () => {
		expect(withoutSteamId).toEqual([]);
	});
});
