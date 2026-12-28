// Scripts of other people's MvM missions: none may take commands from chat.
// `bun run game:test`.
import { describe, expect, test } from "bun:test";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

const OPEN_CHAT =
	/OnGameEvent_player_say\s*(?:<-\s*function)?\s*\([^)]*\)\s*\{(?!\s*return\b)/u;
const FIXED_ID = /findPlayerBySteamID\("|ban_list = \["/u;
const MISSIONS = join(import.meta.dir, "..", "..", "game", "custom", "mvm");
const scripts = readdirSync(MISSIONS, { recursive: true, encoding: "utf8" })
	.filter((name) => name.endsWith(".nut"))
	.map((name) => ({
		name,
		text: readFileSync(join(MISSIONS, name), "utf8").replaceAll("\r\n", "\n"),
	}));

describe("mission scripts", () => {
	test("a chat handler returns at once", () => {
		expect(scripts.length).toBeGreaterThan(0);
		const open = scripts.filter(({ text }) => OPEN_CHAT.test(text));
		expect(open.map(({ name }) => name)).toEqual([]);
	});

	test("nobody is looked up by a fixed Steam ID", () => {
		const fixed = scripts.filter(({ text }) => FIXED_ID.test(text));
		expect(fixed.map(({ name }) => name)).toEqual([]);
	});
});
