// AFK autoplay (#1417): one server setting per mode, all of them off by
// default, the player's own switch, and a bot that stays off on a map without
// a nav mesh. Source pins; what counts while the bot plays is in
// titan-api/autoplay_pure.sp. `bun run game:test`.
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";

import { pluginConvars } from "./docs-gen";
import { readGameModes } from "./modes-ini";
import { ROOT } from "./plugin-deps";

const SCRIPTING = join(ROOT, "game/tf/addons/sourcemod/scripting");
const MODE_RE =
	/Modes_Add\("(?<id>[^"]*)", CreateConVar\("(?<name>[^"]+)", "[^"]*"/gu;
const MAX_RE = /#define MODES_MAX (?<max>\d+)/u;
const read = (rel: string) =>
	readFileSync(join(SCRIPTING, rel), "utf8").replaceAll("\r\n", "\n");

const plugin = read("titan-autoplay.sp");
const list = read("titan-autoplay/modes.sp");
const modes = [...list.matchAll(MODE_RE)].map((m) => ({
	id: m.groups?.id ?? "",
	name: m.groups?.name ?? "",
}));

describe("AFK autoplay (#1417)", () => {
	test("every mode of the list exists and its setting has its id", () => {
		const known = new Set(readGameModes(ROOT).modes.map((mode) => mode.id));
		const max = Number(MAX_RE.exec(list)?.groups?.max);
		expect(modes.length).toBe(list.split("CreateConVar(").length - 1);
		expect(modes.length).toBeLessThanOrEqual(max);
		expect(new Set(modes.map((mode) => mode.id)).size).toBe(modes.length);
		for (const { id, name } of modes) {
			const suffix = (id || "normal").replaceAll("-", "_");
			expect(id === "" || known.has(id)).toBe(true);
			expect(name).toBe(`titan_autoplay_mode_${suffix}`);
		}
	});

	test("everything is off by default", () => {
		const convars = pluginConvars("titan-autoplay.sp");
		expect(convars.map((convar) => convar.name)).toEqual([
			"titan_autoplay_enabled",
			...modes.map((mode) => mode.name),
			"titan_slender_bots_flee",
		]);
		for (const { name, default: value } of convars) {
			// About TF2's own bots, not about AFK players (#6319).
			expect(value).toBe(name === "titan_slender_bots_flee" ? "1" : "0");
		}
	});

	test("the bot needs the mode's setting, a nav mesh and the player's switch", () => {
		expect(plugin).toContain(
			"return g_cvEnabled.BoolValue && Modes_IsOn() && Modes_CanPlay();"
		);
		expect(plugin).toContain("bool on = Autoplay_IsOn();");
		expect(list).toContain("TitanSlender_IsRunning()) && Nav_Ready();");
		expect(plugin).toContain("bool wanted = on && Autoplay_IsWanted(i);");
		expect(plugin).toContain('#define AUTOPLAY_SETTING "afkAutoplay"');
		expect(read("include/titan/settings.inc")).toContain('{ "afkAutoplay",');
		expect(read("titan-players/settings.sp")).toContain('"afkAutoplay"');
	});

	test("a map without a nav mesh gets one log line and no walking", () => {
		const nav = read("titan-autoplay/nav.sp");
		expect(nav).toContain("if (areas <= 0 && !s_bNoMeshSaid)");
		expect(nav.split("the map has no nav mesh").length).toBe(2);
		expect(read("titan-autoplay/drive.sp")).not.toContain("Nav_Areas()");
	});

	test("an arena mode only keeps the AFK players a bot can play for", () => {
		const arena = read("titan-players/arena_afk.sp");
		expect(arena.split("TitanAutoplay_Will(").length).toBe(3);
		expect(plugin).toContain(
			"&& Autoplay_IsOn() && Autoplay_IsWanted(client);"
		);
		const ids = modes.map((mode) => mode.id);
		expect(ids).toContain("dodgeball");
		expect(ids).toContain("slender-fortress");
		// No nav mesh on their maps, so no bot.
		for (const id of [
			"official-vsh",
			"freakfortress",
			"deathrun",
			"prop-hunt",
		]) {
			expect(ids).not.toContain(id);
		}
	});

	test("a bot earns no Dodgeball rating or record and loots nothing", () => {
		const rating = read("titan-dodgeball/rating.sp");
		expect(rating).toContain(
			"|| TitanAutoplay_Is(attacker) || TitanAutoplay_Is(victim))"
		);
		expect(read("titan-dodgeball/speed.sp")).toContain(
			"mph <= 0 || TitanAutoplay_Is(attacker))"
		);
		expect(read("titan-supply/looting.sp")).toContain(
			"&& !TitanAutoplay_Is(client))"
		);
	});

	test("a player the bot let go of is back on the first key", () => {
		const idle = read("titan-players/idle.sp");
		expect(idle).toContain("g_bAfterBot[client] = g_bIdle[client];");
		expect(idle).toContain("(g_bAfterBot[client]");
	});
});
