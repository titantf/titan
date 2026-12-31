// Generated game references stay in step with the plugins (`bun run
// game:test`, CI `game` / backend job; also `bun run docs:check`).
// scripts/game/docs-gen.ts reads every RegConsoleCmd / RegAdminCmd /
// CreateConVar of game/plugins.txt; this suite fails when a generated file is
// stale, when a hand-written docs page names a chat command no plugin
// registers, or when a URL convar is missing from the environment example.
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";

import { GAME_PERKS } from "../../apps/web/src/components/commerce/plus-perks";
import type { Command } from "./docs-gen";
import {
	allCommands,
	allConvars,
	assertOneOwnerPerName,
	COMMANDS_END,
	COMMANDS_START,
	commandArgs,
	literal,
	OUTPUTS,
	readArgs,
	renderPlayerCommands,
	sharedNames,
	staleOutputs,
	stripComments,
} from "./docs-gen";
import { liveOnlyCommands } from "./live-commands";

const ROOT = join(import.meta.dir, "..", "..");
const read = (path: string) => readFileSync(join(ROOT, path), "utf8");
const DOCS = "apps/fumadocs/content/docs";

const commands = allCommands();
const convars = allConvars();
const registered = new Set(commands.flatMap((c) => c.names));

/**
 * Chat commands the hand-written pages may name that the titan plugins do not
 * register: they come from vendored community plugins or a gamemode plugin,
 * or the page names them only to say they are gone.
 */
const EXTERNAL_COMMANDS: Record<string, string> = {
	dp: "old Novus HUD command, documented as gone",
	farmshop: "Idle server (game/server/plugins/achievement_strange.sp)",
	farmspot: "Idle server (game/server/plugins/achievement_strange.sp)",
	fr: "!freerun (game/server/plugins/freerun.sp)",
	freerun: "Deathrun maps only (game/server/plugins/freerun.sp)",
	glow: "rainbowglow.smx, without source (titan-cosmetics/glow.sp listens to it)",
	hide: "Trails Chroma (titan-effects/hidetrails.sp listens to it)",
	hudpos: "old Novus HUD command, documented as gone",
	nominate: "Ultimate Mapchooser (compile-umc.sh)",
	pets: "Pets (pets_tf2, game/vendor/plugins.json)",
	resize: "Resize plugin, configured by titan-server/cvars.sp (sm_resize_*)",
	...Object.fromEntries(
		[
			"resizeme",
			"body",
			"big",
			"resizemyhead",
			"head",
			"heads",
			"resizemytorso",
			"torso",
			"resizemyhands",
			"hands",
			"hand",
			"resetme",
		].map((name) => [
			name,
			"resize.smx, without source (titan-cosmetics/resize.sp listens to it)",
		])
	),
	rainbow:
		"rainbowglow.smx, without source (titan-cosmetics/glow.sp listens to it)",
	rtd: "RTD (game/server/setup.sh installs it; titan-admin/rtdguard.sp limits it)",
	rtv: "Ultimate Mapchooser (compile-umc.sh)",
	voteban: "GameVoting (game/vendor/plugins.json)",
	votekick: "GameVoting (game/vendor/plugins.json)",
	votemute: "GameVoting (game/server/plugins/gamevoting.sp)",
};

const SHARED_SM_X = /sm_x \(titan-a\/x\.sp:1, titan-b\/x\.sp:1\)/u;
const SECTION_RE = /^\/\/ ---- (?<header>\S+) -+$/u;
const CHAT_COMMAND_RE = /`[!/](?<command>\w+)/gu;
const SM_COMMAND_RE = /`(?<command>sm_\w+)/gu;

/** Chat / sm_ commands named in a page (inline code only). */
function namedCommands(text: string): string[] {
	return [
		...[...text.matchAll(CHAT_COMMAND_RE)].map((m) => `sm_${m[1]}`),
		...[...text.matchAll(SM_COMMAND_RE)].map((m) => m[1] ?? ""),
	];
}

describe("generated references", () => {
	// Reads every plugin and config file: 2 seconds, 13 on a slow test machine.
	test("commands.mdx, staff-commands.md, CONVARS.md and server-commands.txt are current (bun run docs:gen)", () => {
		expect(staleOutputs()).toEqual([]);
	}, 60_000);

	test("plugins with the same section title share one table on commands.mdx", () => {
		const titles = renderPlayerCommands(commands)
			.split("\n")
			.filter((line) => line.startsWith("### "));
		expect(titles).toEqual([...new Set(titles)]);
	});

	// A Titan+ perk has an admin flag, but members type it like any player (#5341).
	test("commands.mdx lists the Titan+ perks behind a flag, not staff commands", () => {
		const table = renderPlayerCommands([
			...commands,
			...liveOnlyCommands(registered),
		]);
		const plus = table.split("### Titan+\n")[1]?.split("\n### ")[0] ?? "";
		for (const name of ["fakeitem", "resizeme", "resetme"]) {
			const row = plus.split("\n").find((line) => line.includes(`\`!${name}`));
			expect(row, name).toEndWith("Titan+ only. |");
		}
		expect(table).not.toContain("`!resize ");
	});

	test("every plugin registration is read", () => {
		// 4 titan-api, the store/web hand-offs and the link table are the
		// non-literal patterns; a pattern the parser cannot resolve throws.
		expect(commands.filter((c) => c.admin !== null).length).toBeGreaterThan(40);
		expect(registered.size).toBeGreaterThan(400);
		for (const name of [
			"sm_titanapi_status",
			"sm_discord",
			"sm_market",
			"sm_misc",
			"sm_skins",
		]) {
			expect(registered.has(name), name).toBe(true);
		}
	});

	test("every command name has one owner (sm_bp, sm_nt, sm_mc regressions)", () => {
		// Two plugins answer !dropweapon, each for its own weapons (collisions.allow.json).
		expect([...sharedNames(commands).keys()]).toEqual(["sm_dropweapon"]);
		// The aliases that used to open two menus keep exactly one owner.
		const owner = (name: string) =>
			commands.filter((c) => c.names.includes(name)).map((c) => c.plugin);
		expect(owner("sm_bp")).toEqual(["titan-items"]);
		expect(owner("sm_nt")).toEqual(["titan-items"]);
		expect(owner("sm_mc")).toEqual(["titan-items"]);
		// titan-hop replaced the community serverhop.smx (removed from the repo):
		// it alone answers !hop / !servers / !serverhop; titan-server keeps !online.
		expect(owner("sm_hop")).toEqual(["titan-hop"]);
		expect(owner("sm_servers")).toEqual(["titan-hop"]);
		expect(owner("sm_serverhop")).toEqual(["titan-hop"]);
		expect(owner("sm_online")).toEqual(["titan-server"]);
		// Our own, not the third-party CallAdmin (#1875).
		expect(owner("sm_call")).toEqual(["titan-admin"]);
		expect(owner("sm_calladmin")).toEqual(["titan-admin"]);
		expect(owner("sm_say")).toEqual([]); // stock basechat owns it
	});

	test("docs generation refuses a name shared by two handlers", () => {
		const cmd = (plugin: string, names: string[]): Command => ({
			admin: null,
			callback: "Command_X",
			help: "",
			names,
			plugin,
			source: `${plugin}/x.sp:1`,
		});
		const dup = [cmd("titan-a", ["sm_one", "sm_x"]), cmd("titan-b", ["SM_X"])];
		expect(() => assertOneOwnerPerName(dup, new Set())).toThrow(SHARED_SM_X);
		expect(() => assertOneOwnerPerName(dup, new Set(["sm_x"]))).not.toThrow();
		expect(() => assertOneOwnerPerName(commands)).not.toThrow();
	});

	test("the server-commands bulk lines fit the ServerCommand schema", () => {
		const lines = read(OUTPUTS.serverCommands).trimEnd().split("\n");
		expect(lines.length).toBe(commands.filter((c) => c.admin === null).length);
		for (const line of lines) {
			const [command = "", alias = "", description = "", type = ""] =
				line.split("|");
			expect(line.split("|")).toHaveLength(4);
			expect(command.length).toBeGreaterThan(0);
			expect(command.length).toBeLessThanOrEqual(128);
			expect(alias.length).toBeLessThanOrEqual(256);
			expect(description.length).toBeLessThanOrEqual(2000);
			expect(type.length).toBeLessThanOrEqual(64);
		}
	});
});

describe("hand-written docs name only registered commands", () => {
	const page = read(`${DOCS}/commands.mdx`);
	const manual =
		page.slice(0, page.indexOf(COMMANDS_START)) +
		page.slice(page.indexOf(COMMANDS_END) + COMMANDS_END.length);

	const pages = [
		["commands.mdx (hand-written part)", manual],
		["chat.mdx", read(`${DOCS}/chat.mdx`)],
		["casino/in-game.mdx", read(`${DOCS}/casino/in-game.mdx`)],
		["getting-started/levels.mdx", read(`${DOCS}/getting-started/levels.mdx`)],
		["economy/titan-plus.mdx", read(`${DOCS}/economy/titan-plus.mdx`)],
	] as const;

	for (const [name, text] of pages) {
		test(name, () => {
			const unknown = namedCommands(text).filter(
				(cmd) =>
					!(registered.has(cmd) || cmd.replace("sm_", "") in EXTERNAL_COMMANDS)
			);
			expect(unknown).toEqual([]);
		});
	}

	test("sm_hud is the HUD settings and takes the name of a setting", () => {
		const hud = commands.find((c) => c.names.includes("sm_hud"));
		expect(hud?.callback).toBe("Command_Hud");
		expect(commandArgs(hud?.help ?? "")).toEqual(["[name]"]);
		expect(manual).not.toContain("`sm_hud` | `[0");
	});

	test("!freerun is listed as a Deathrun command", () => {
		expect(registered.has("sm_freerun")).toBe(false);
		expect(manual).toContain("`!freerun` (or `!fr`): On Deathrun maps");
	});
});

describe("environment example", () => {
	const example = read("game/tf/cfg/titan-env.example.cfg");
	const sectionOf = new Map<string, string>();
	let section = "";
	for (const line of example.split("\n")) {
		const [, header] = SECTION_RE.exec(line) ?? [];
		if (header) {
			section = header;
			continue;
		}
		const [name = ""] = line.split(" ");
		if (name && !name.startsWith("//")) {
			sectionOf.set(name, section);
		}
	}

	test("every URL convar is set, in the file SourceMod applies last", () => {
		const urls = convars.filter(
			(v) =>
				v.name.endsWith("_url") ||
				// A number is a share or an amount, also 0 (titan_robotweapons_australium_tier_base).
				(v.name.endsWith("_base") &&
					Number.isNaN(Number.parseFloat(v.default))) ||
				v.default.startsWith("http")
		);
		expect(urls.length).toBeGreaterThan(10);
		for (const v of urls) {
			expect(sectionOf.get(v.name), v.name).toBe(v.configFile ?? "server.cfg");
		}
	});

	test("every convar in the example exists, in the right file", () => {
		for (const [name, file] of sectionOf) {
			const v = convars.find((c) => c.name === name);
			expect(v, name).toBeDefined();
			expect(file, name).toBe(v?.configFile ?? "server.cfg");
		}
	});
});

const SOON_WORDS = /coming soon|\(soon\)|more to come/u;

describe("Titan+ perks", () => {
	const page = read(`${DOCS}/economy/titan-plus.mdx`);

	test("every advertised game perk names a registered (or vendored) command", () => {
		for (const perk of GAME_PERKS) {
			for (const cmd of (perk.command ?? "").split(", ").filter(Boolean)) {
				const name = `sm_${cmd.slice(1)}`;
				expect(
					registered.has(name) || cmd.slice(1) in EXTERNAL_COMMANDS,
					`${perk.title}: ${cmd}`
				).toBe(true);
				expect(page, `${perk.title}: ${cmd} in titan-plus.mdx`).toContain(
					`\`${cmd}\``
				);
			}
		}
	});

	test("unimplemented perks are not advertised at all", () => {
		const titles = GAME_PERKS.map((p) => p.title.toLowerCase());
		expect(page).toContain("projectile designer was discontinued");
		expect(page.toLowerCase()).not.toMatch(SOON_WORDS);
		for (const name of [
			"Projectile designer",
			"Round end immunity",
			"Gravestones",
			"Special ragdolls",
			"Unusual building hats",
			"Chroma trails",
			"Resize player",
			"Unlimited saysounds",
		]) {
			expect(titles.some((t) => t.startsWith(name.toLowerCase()))).toBe(false);
			expect(page, name).not.toContain(`| ${name} |`);
		}
		for (const perk of GAME_PERKS) {
			expect(perk.title.toLowerCase(), perk.title).not.toContain("soon");
		}
	});
});

describe("sync timings quoted by the docs", () => {
	const globals = read(
		"game/tf/addons/sourcemod/scripting/titan-api/globals.sp"
	);
	const define = (name: string) =>
		Number(new RegExp(`#define ${name} (\\d+)`, "u").exec(globals)?.[1]);

	test("servers → website within about 15 s, website → servers about 20 s", () => {
		expect(define("FLUSH_OLDEST_SECONDS")).toBeLessThanOrEqual(15);
		expect(define("COUNTER_FLUSH_SECONDS")).toBe(15);
		expect(define("REV_POLL_SECONDS")).toBe(20);
		const faq = read(`${DOCS}/help/faq.mdx`);
		expect(faq).toContain("within about **15 seconds**");
		expect(faq).toContain("within about **20 seconds**");
		for (const page of [
			"help/faq.mdx",
			"progression/index.mdx",
			"progression/challenges.mdx",
			"progression/quests.mdx",
			"commands.mdx",
		]) {
			expect(read(`${DOCS}/${page}`), page).not.toContain("every minute");
		}
	});
});

describe("parser", () => {
	test("strips comments but keeps strings and line numbers", () => {
		const src = 'a("//x", 1); // c\n/* b\n */ b("/*y*/");';
		const out = stripComments(src);
		expect(out.split("\n")).toHaveLength(3);
		expect(out).toContain('"//x"');
		expect(out).toContain('"/*y*/"');
		expect(out).not.toContain("// c");
	});

	test("reads nested and multi-line arguments", () => {
		const src = 'f("a, b", g(1, 2), {"x", "y"},\n\t"c" "d");';
		const { args } = readArgs(src, 2);
		expect(args).toEqual(['"a, b"', "g(1, 2)", '{"x", "y"}', '"c" "d"']);
		expect(literal(args[3])).toBe("cd");
		expect(literal(args[1])).toBeNull();
		expect(literal('"say \\"hi\\""')).toBe('say "hi"');
	});

	test("arguments are read from the help text", () => {
		expect(commandArgs("Search your backpack: sm_si <text>")).toEqual([
			"<text>",
		]);
		expect(commandArgs("sm_qc [kind 1-12] — start")).toEqual(["[kind 1-12]"]);
	});
});
