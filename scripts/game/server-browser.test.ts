// What TF2's server browser shows of our servers: no tag that is not true (#4918), and the
// mode of the map that runs now (#4920). `bun run game:test`.
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { lines, play, ROOT, tokens, X1000 } from "./map-cfg-loader";

const CVARS_SP = join(
	ROOT,
	"game/tf/addons/sourcemod/scripting/titan-server/cvars.sp"
);
const CONFIGS_RE =
	/\nvoid Cvars_OnConfigsExecuted\(\)\n\{\n(?<body>[\s\S]*?)\n\}\n/u;

/**
 * Settings that give a server a tag when they differ from TF2's own value, and that value
 * as TF2 writes it (Valve's convars_to_check_for_tags). TF2 compares the text: "10" is not "10.0".
 */
const TAG_SETTINGS = new Map([
	["mp_disable_respawn_times", "0"],
	["mp_fadetoblack", "0"],
	["mp_friendlyfire", "0"],
	["mp_respawnwavetime", "10.0"],
	["sv_alltalk", "0"],
	["sv_gravity", "800"],
	["tf_weapon_criticals", "1"],
]);

/** The settings that give a tag on the last of these maps. */
const changed = (...maps: string[]) =>
	[...play(...maps).cvars].filter(
		([name, value]) => (TAG_SETTINGS.get(name) ?? value) !== value
	);

describe("tags in the server browser (#4918)", () => {
	test("the reset on every map writes the respawn time as TF2 does", () => {
		const values = lines("unload_gamemodes.cfg")
			.map((line) => tokens(line.trim()))
			.filter(([name]) => name === "mp_respawnwavetime")
			.map(([, value]) => value);
		expect(values).toEqual(["10.0"]);
	});

	test("a normal map has no tag of a changed setting, also after a mode that has one", () => {
		expect(changed(X1000)).toEqual([]);
		// MGE turns random crits off, so its "nocrits" is true.
		expect(changed("mge_example")).toEqual([["tf_weapon_criticals", "0"]]);
		expect(changed("mge_example", X1000)).toEqual([]);
	});
});

describe("the mode in the server browser (#4920)", () => {
	test("titan-server names it when the map's configs have run, not only once a minute", () => {
		const source = readFileSync(CVARS_SP, "utf8").replaceAll("\r\n", "\n");
		// The next frame: idle.sp and template.sp can still change the mode in this one.
		expect(CONFIGS_RE.exec(source)?.groups?.body).toContain(
			"RequestFrame(Cvars_SetGameDescription);"
		);
	});
});
