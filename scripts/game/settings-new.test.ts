// The word "New" in the settings menu (#3001): the plugin gets the keys from the
// server, never waits for them and has no rule of its own. The rule is tested in
// packages/contracts/src/new-marks.test.ts, the server's answer in
// apps/server/src/services/game/players-chat/new-settings.test.ts.
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const SCRIPTING = join(
	import.meta.dir,
	"../../game/tf/addons/sourcemod/scripting"
);
/** A day, such as one of setting-dates.ts. */
const DAY = /20\d\d-\d\d/;
const read = (file: string) => readFileSync(join(SCRIPTING, file), "utf8");
const MAIN = read("titan-players.sp");
const MARKS = read("titan-players/settings_new.sp");
const PAGE = read("titan-players/settings.sp");
const PAGES = read("titan-players/settings_pages.sp");
const SEARCH = read("titan-players/settings_search.sp");
const TODAY = read("titan-players/today.sp");

/** The code of one function, from its first line to the end of its body. */
function body(source: string, signature: string): string {
	const from = source.indexOf(`${signature}(`);
	expect(from).toBeGreaterThanOrEqual(0);
	return source.slice(from, source.indexOf("\n}\n", from));
}

const count = (source: string, text: string) => source.split(text).length - 1;

describe("the read", () => {
	test("is one request, when a menu opens", () => {
		const ask = body(MARKS, "void SettingsNew_Ask");
		expect(count(MARKS, "TitanAPI_Get(")).toBe(1);
		expect(ask).toContain('"/players/%s/new-settings"');
		expect(ask).toContain("< SETTINGS_NEW_FRESH");
		expect(body(SEARCH, "void SettingsSearch_Open")).toContain(
			"SettingsNew_Ask(client);"
		);
		expect(body(TODAY, "void Today_Show")).toContain(
			"SettingsNew_Ask(client);"
		);
	});

	test("a player who left, an older read or a failure changes nothing", () => {
		const answer = body(MARKS, "public void SettingsNew_OnAnswer");
		const guard = answer.slice(0, answer.indexOf("return;"));
		expect(guard).toContain("client == 0");
		expect(guard).toContain("(asked >>> 16) != s_Request[client]");
		expect(guard).toContain("status != 200 || body == null");
		expect(body(SEARCH, "void Settings_OnDisconnect")).toContain(
			"SettingsNew_OnDisconnect(client);"
		);
	});

	test("draws a menu again only while it is on screen", () => {
		for (const source of [PAGE, PAGES, SEARCH, TODAY]) {
			expect(source).toContain("SettingsNew_Shown(client, SettingsView_");
			expect(count(source, "SettingsNew_Closed(client);")).toBe(2);
			expect(source).toContain("SettingsNew_Drawn(client, item);");
		}
	});

	test("the rule stays on the server", () => {
		expect(MARKS).not.toContain("GetTime()");
		expect(MARKS).not.toMatch(DAY);
	});
});

describe("the mark", () => {
	test("is at a setting, its section, a hit and Settings in !today", () => {
		expect(body(PAGE, "static void Settings_ItemText")).toContain(
			"SettingsNew_Has(client, def)"
		);
		expect(body(PAGES, "void Settings_ShowPages")).toContain(
			"SettingsNew_HasSection(client, page)"
		);
		expect(body(SEARCH, "static bool SettingsSearch_Show")).toContain(
			"SettingsSearch_IsNew(client, key)"
		);
		expect(body(TODAY, "static void Today_Render")).toContain(
			'SettingsNew_Text(text, sizeof(text), "Settings", SettingsNew_HasAny(client));'
		);
	});

	test("fits in its row: the text before it is cut", () => {
		expect(MARKS).toContain('#define SETTINGS_NEW_MARK " (New)"');
		expect(body(MARKS, "void SettingsNew_Text")).toContain(
			"TITAN_MENU_WIDTH - strlen(SETTINGS_NEW_MARK)"
		);
		expect(body(PAGE, "void Settings_ShowPage")).toContain(
			"SettingsNew_Keep(text, sizeof(text));"
		);
	});
});

describe("an opened section", () => {
	test("is told with one event, and only when something in it is new", () => {
		const open = body(MARKS, "void SettingsNew_Open");
		expect(count(MARKS, "TitanAPI_Emit(")).toBe(1);
		expect(open).toContain("TITAN_EV_PLAYER_SETTINGS_SEEN");
		expect(open).toContain("keys.Length > 0");
		expect(open.indexOf("TitanAPI_Emit(")).toBeGreaterThan(
			open.indexOf("PushString(")
		);
		expect(count(PAGE, "SettingsNew_Open(client, page);")).toBe(1);
	});

	test("loses its marks once the player leaves it", () => {
		for (const [source, name] of [
			[PAGES, "void Settings_ShowPages"],
			[SEARCH, "static bool SettingsSearch_Show"],
			[TODAY, "static void Today_Render"],
		] as const) {
			expect(body(source, name)).toContain("SettingsNew_Leave(client);");
		}
	});
});

test("the marks are included before the menus that use them", () => {
	const at = (file: string) =>
		MAIN.indexOf(`#include "titan-players/${file}.sp"`);
	expect(at("settings_new")).toBeGreaterThan(0);
	expect(at("settings_new")).toBeLessThan(at("settings"));
	expect(at("settings")).toBeLessThan(at("settings_pages"));
	expect(at("settings_pages")).toBeLessThan(at("settings_search"));
});
