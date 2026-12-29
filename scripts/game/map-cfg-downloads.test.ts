// What a first join must not download: files of the previous map's plugins (#4882) and the escort's Civilian on
// maps where team contracts never run (#4883). Replayed by map-cfg-loader.ts. `bun run game:test`.
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
	configsFor,
	cycleMaps,
	exec,
	FF2,
	lines,
	play,
	ROOT,
	tokens,
	X1000,
} from "./map-cfg-loader";

const EARLY = "unload_downloads.cfg";
const CUBE = "disabled/portalmod_cube";
const GUN = "disabled/portalmod_gun";
const SCRIPTING = join(ROOT, "game", "tf", "addons", "sourcemod", "scripting");
const MISSIONS = join(SCRIPTING, "titan-missions");
const BLOCKED_RE = /"titan_sidequests_blocked", "(?<list>[^"]+)"/u;
const LISTENER_RE = /public Action Listen_Changelevel\([\s\S]*?\n\}/u;
const CHECK_RE = /void SideQuestNpc_CheckModel\(\)\n\{[\s\S]*?\n\}/u;

const commands = (rel: string) =>
	lines(rel)
		.map((line) => tokens(line.trim()).join(" "))
		.filter(Boolean);

describe("hub map-cfg: plugins that add downloads go before the map changes (#4882)", () => {
	const hangouts = cycleMaps().filter((map) => play(map).plugins.has(GUN));

	test("no portal plugin is left when the next map starts", () => {
		expect(hangouts.length).toBeGreaterThan(0);
		for (const map of hangouts) {
			const server = play(map);
			expect(server.plugins.has(CUBE)).toBe(true);
			exec(server, EARLY);
			expect(server.plugins.has(CUBE)).toBe(false);
			expect(server.plugins.has(GUN)).toBe(false);
		}
	});

	test("it only unloads, and unload_gamemodes.cfg unloads the same plugins", () => {
		const early = commands(EARLY);
		expect(early.length).toBeGreaterThan(0);
		for (const command of early) {
			expect(command).toStartWith("sm plugins unload disabled/");
			expect(commands("unload_gamemodes.cfg")).toContain(command);
		}
	});

	test("it is no map's own config", () => {
		for (const map of [X1000, FF2, ...hangouts]) {
			expect(configsFor(map)).not.toContain(EARLY);
		}
	});

	test("titan-mapconfigs runs it on changelevel and never stops the change", () => {
		const source = readFileSync(
			join(ROOT, "game", "server", "plugins", "titan-mapconfigs.sp"),
			"utf8"
		);
		expect(source).toContain(
			'AddCommandListener(Listen_Changelevel, "changelevel")'
		);
		expect(source).toContain(`#define EARLY_CONFIG "${EARLY}"`);
		const listener = LISTENER_RE.exec(source)?.[0] ?? "";
		expect(listener).toContain("IsMapValid(map)");
		expect(listener).toContain(
			'ServerCommand("exec sourcemod/map-cfg/%s", EARLY_CONFIG)'
		);
		expect(listener).not.toContain("Plugin_Stop");
		expect(listener).not.toContain("Plugin_Handled");
	});
});

describe("team contracts: the Civilian is only sent where he can come (#4883)", () => {
	const state = readFileSync(join(MISSIONS, "sidequest-state.sp"), "utf8");
	const npc = readFileSync(join(MISSIONS, "sidequest-npc.sp"), "utf8");
	const list = BLOCKED_RE.exec(state)?.groups?.list?.split(",") ?? [];
	const prefixes = list.filter((part) => part.endsWith("_"));

	test("Freak Fortress and trade maps are on the blocked list", () => {
		for (const map of [FF2, "trade_frantic_factory"]) {
			expect(prefixes.some((prefix) => map.startsWith(prefix))).toBe(true);
		}
	});

	test("the check comes before the draw and before the files", () => {
		const check = CHECK_RE.exec(npc)?.[0] ?? "";
		const asked = check.indexOf("!SideQuestNpc_ContractsRun()");
		expect(asked).toBeGreaterThan(0);
		expect(asked).toBeLessThan(check.indexOf("GetRandomInt("));
		expect(asked).toBeLessThan(check.indexOf("Titan_AddModelDownloads("));
		expect(asked).toBeLessThan(check.indexOf("Titan_AddFolderDownloads("));
	});

	test("it reads the switch, the map and the server type", () => {
		const body = npc.split("static bool SideQuestNpc_ContractsRun()")[1] ?? "";
		const rule = body.slice(0, body.indexOf("\n}"));
		expect(rule).toContain("g_cvSqEnabled.BoolValue");
		expect(rule).toContain("!SideQuest_MapBlocked()");
		expect(rule).toContain("QL_GetServerType(type, sizeof(type))");
	});
});
