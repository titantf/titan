// What the site and the docs say about the chat filter and in-game bans (#4395,
// #4396), against the chat plugin and the game contract (docs/CONVENTIONS.md
// "Runtime testing"). The in-game `!rules` menu has the words of the Rules page:
// services/game/player-menus/rules.test.ts. Pure: no database.
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { ADMIN_INGAME_BAN_MAX_MINUTES } from "@hype/game-contract";

import { doc } from "./testing/docs";

const ROOT = join(import.meta.dir, "../../..");
const SPACE_RE = /\s+/gu;

/** A file of the repository on one line: where a text wraps does not matter. */
const flat = (path: string) =>
	readFileSync(join(ROOT, path), "utf8").replaceAll(SPACE_RE, " ");

const CHAT = "game/tf/addons/sourcemod/scripting/titan-chat";
const say = flat(`${CHAT}/say.sp`);
const globals = flat(`${CHAT}/globals.sp`);

const cvar = (name: string) =>
	Number(say.match(new RegExp(`CreateConVar\\("${name}", "(\\d+)"`, "u"))?.[1]);

const WARN = cvar("titan_chat_spam_warn");
const GAG = cvar("titan_chat_spam_gag");
const WINDOW = cvar("titan_chat_spam_window");
const GAG_SECONDS = Number(
	globals.match(/#define CHAT_SPAM_GAG_SECONDS (\d+)/u)?.[1]
);

const ORDINALS = ["", "first", "second", "third", "fourth", "fifth", "sixth"];

describe("the chat filter for the same line (#4396)", () => {
	test("the Rules page has the plugin's numbers", () => {
		// The sentence names two blocked repeats, then the gag.
		expect(GAG - WARN).toBe(2);
		expect(flat("apps/web/src/app/(site)/rules/page.tsx")).toContain(
			`the same line within ${WINDOW} seconds of the last one, the ${ORDINALS[WARN]} and ${ORDINALS[WARN + 1]} repeats are blocked with a warning and the ${ORDINALS[GAG]} gags you for ${GAG_SECONDS} seconds.`
		);
	});

	test("so does the table in the docs: the first copy is no repeat", () => {
		const page = doc("help/bans.mdx");
		expect(page).toContain(`| 1st to ${WARN}th | Sent as normal |`);
		expect(page).toContain(`| ${WARN + 1}th and ${GAG}th | Not sent.`);
		expect(page).toContain(
			`| ${GAG + 1}th | You are gagged for ${GAG_SECONDS} seconds`
		);
		expect(page).toContain(`waiting more than ${WINDOW} seconds`);
	});
});

describe("a ban appeal is not a support ticket (#4396)", () => {
	test("Rules and Terms send nobody to the tickets for the answer", () => {
		for (const page of ["rules", "terms"]) {
			expect(flat(`apps/web/src/app/(site)/${page}/page.tsx`)).not.toContain(
				"appeal becomes a support ticket"
			);
		}
	});
});

describe("the staff handbook on cheaters (#4395)", () => {
	test("the in-game ban ends, the permanent one is given on the website", () => {
		const [, cheaters = ""] = doc("rules/staff/in-game.mdx").split(
			"\n## Cheaters\n"
		);
		const days = ADMIN_INGAME_BAN_MAX_MINUTES / (24 * 60);
		expect(cheaters).toContain(`This lasts **${days} days**`);
		expect(cheaters).toContain('<SiteLink href="/admin/users">');
	});
});
