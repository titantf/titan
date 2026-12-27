// The website pages the game opens by chat command or from its "Website pages"
// menu (titan-players/pages.sp, titantf/titan#1852). `bun run game:test`.
// apps/web/e2e/in-game opens every one of them signed in.
import { describe, expect, test } from "bun:test";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { PROFILE_PAGES } from "../../apps/web/src/config/profile-pages";
import { LEGACY_REDIRECTS } from "../../apps/web/src/lib/legacy-redirects";
import { sourcePattern } from "../../apps/web/src/lib/testing/app-routes";
import { PLAYER_MENUS } from "../../packages/game-contract/src/domains/player-menus";
import { toPosix } from "../lib/posix-path";
import { ROOT, SCRIPTING } from "./plugin-deps";

/** Visible characters of a menu line (TITAN_MENU_WIDTH) and SourceMod's title. */
const MENU_WIDTH = 32;
/** What a row that opens the website ends with (#1954). */
const WEBSITE = " (website)";
const ROW =
	/\{ "(?<commands>[a-z_ ]*)", "(?<path>[^"]*)", "(?<title>[^"]*)", "(?<help>[^"]*)", PageGroup_\w+, (?<from>\d+), (?<to>\d+) \}/gu;
const GROUP_RE = /\/?\([^/]+\)/gu;

const source = readFileSync(join(SCRIPTING, "titan-players/pages.sp"), "utf8");
const table = source.slice(
	source.indexOf("g_SitePages[] ="),
	source.indexOf("\n};")
);
const rows = [...table.matchAll(ROW)].map((m) => m.groups ?? {});

/** Addresses with a page of their own, without a `[param]`. */
const pages = new Set(
	readdirSync(join(ROOT, "apps/web/src/app"), {
		encoding: "utf8",
		recursive: true,
	})
		.map(toPosix)
		.filter((file) => file.endsWith("/page.tsx") && !file.includes("["))
		.map((file) => `/${file.slice(0, -"/page.tsx".length)}`)
		.map((path) => path.replace(GROUP_RE, "") || "/")
);
// "<you>" is the player's own SteamID64; Activity is the profile itself.
for (const { id } of PROFILE_PAGES.filter((tab) => tab.id !== "activity")) {
	pages.add(`/u/<you>/${id}`);
}

/** `g_PlayerMenus`: commands, menu, address, help. */
const MENU_ROW =
	/\{ "(?<commands>[a-z_ ]+)", "(?<menu>[a-z]+)", "(?<path>[^"]+)", "(?<help>[^"]+)" \}/gu;
const menuSource = readFileSync(
	join(SCRIPTING, "titan-players/player_menus.sp"),
	"utf8"
);
const menuTable = menuSource.slice(
	menuSource.indexOf("g_PlayerMenus[] ="),
	menuSource.indexOf("\n};")
);
const menus = [...menuTable.matchAll(MENU_ROW)].map((m) => m.groups ?? {});

/**
 * An address a plugin opens or prints: Motd_OpenSite and Items_OpenWeb, the
 * rows of a menu ("@/plus/perks", "...|/market") and titan.tf/... in a text.
 */
const PLUGIN_LINK =
	/(?:titan\.tf|Motd_OpenSite\(\w+, "|Items_OpenWeb\([^"\n]*"[^\n]*?"|"@|\|)(\/[a-z][\w/-]*)/gu;
const COMMENT_LINE = /^\s*(?:\/\/|\/?\*).*$/gmu;
/** Old addresses the redirect table of LEGACY_REDIRECTS does not have. */
const OLD_PAGES = [
	"/casino",
	"/casino/:path*",
	"/market/posts",
	"/plus/settings",
	"/settings/plus",
];
/** Short addresses a player types from the chat: made to be redirected. */
const SHORT = new Set(["/crash", "/missing-map"]);

describe("addresses written in the plugins", () => {
	const links = readdirSync(SCRIPTING, { encoding: "utf8", recursive: true })
		.map(toPosix)
		.filter((file) => file.endsWith(".sp") || file.endsWith(".inc"))
		.filter((file) => !file.startsWith("tests/"))
		.flatMap((file) =>
			[
				...readFileSync(join(SCRIPTING, file), "utf8")
					.replace(COMMENT_LINE, "")
					.matchAll(PLUGIN_LINK),
			].map(([, path = ""]) => ({ file, path }))
		);

	test("none is an old one that only a redirect answers", () => {
		const moved = LEGACY_REDIRECTS.map(([from]) => from);
		const old = [...moved, ...OLD_PAGES].map(sourcePattern);
		expect(links.length).toBeGreaterThan(80);
		expect(
			links.filter(
				({ path }) => !SHORT.has(path) && old.some((from) => from.test(path))
			)
		).toEqual([]);
	});
});

describe("in-game menus of website pages (#1954)", () => {
	test("every row is a menu the API knows, of a page in the table", () => {
		expect(menus.length).toBe(menuTable.split('", "/').length - 1);
		const names: readonly string[] = PLAYER_MENUS;
		expect(menus.filter(({ menu = "" }) => !names.includes(menu))).toEqual([]);
		const paths = new Set(rows.map((row) => row.path));
		expect(menus.filter(({ path }) => !paths.has(path))).toEqual([]);
	});

	test("a command opens the menu or the website, not both", () => {
		const site = new Set(
			rows.flatMap(({ commands = "" }) => commands.split(" ").filter(Boolean))
		);
		const both = menus
			.flatMap(({ commands = "" }) => commands.split(" "))
			.filter((command) => site.has(command));
		expect(both).toEqual([]);
	});

	test("its help and commands fit their fields", () => {
		for (const { commands = "", help = "" } of menus) {
			expect(help.length).toBeLessThan(80);
			expect(commands.length).toBeLessThan(80);
			expect(commands.split(" ").length).toBeLessThanOrEqual(8);
		}
	});
});

describe("website pages opened from the game (#1852)", () => {
	test("every row of the table is read", () => {
		expect(rows.length).toBeGreaterThan(30);
		expect(rows.length).toBe(table.split("PageGroup_").length - 1);
	});

	test("every address is a page of the site, not a redirect", () => {
		const moved = new Set(LEGACY_REDIRECTS.map(([from]) => from));
		const wrong = rows
			.map((row) => row.path?.split("?")[0] ?? "")
			.filter((path) => !pages.has(path) || moved.has(path));
		expect(wrong).toEqual([]);
	});

	test("one row per page, and its name fits on a menu line", () => {
		const paths = rows.map((row) => row.path);
		expect(new Set(paths).size).toBe(paths.length);
		for (const row of rows) {
			expect(row.title?.length).toBeGreaterThan(0);
			expect(row.title?.length).toBeLessThanOrEqual(
				MENU_WIDTH - WEBSITE.length
			);
		}
	});

	test("a command says what it does, and fits its field", () => {
		for (const row of rows.filter(({ commands }) => commands)) {
			expect(row.help).not.toBe("");
			expect(row.help?.length).toBeLessThan(80);
			expect(row.commands?.length).toBeLessThan(80);
			expect(row.commands?.split(" ").length).toBeLessThanOrEqual(8);
		}
	});
});
