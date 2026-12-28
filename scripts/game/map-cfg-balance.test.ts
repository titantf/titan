// TF2's own team balance on the Multi-Mod servers (#4149), replayed by map-cfg-loader.ts,
// and the settings of a map's config that titan-server must leave alone (#3447).
// `bun run game:test`.
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
	ALL,
	DODGEBALL,
	FF2,
	lines,
	play,
	ROOT,
	tokens,
	X1000,
} from "./map-cfg-loader";

const CVARS_SP = join(
	ROOT,
	"game/tf/addons/sourcemod/scripting/titan-server/cvars.sp"
);
const NOT_MULTIMOD_RE =
	/\tif \(!g_cvMultiMod\.BoolValue\)\n\t\{\n(?<body>[\s\S]*?)\n\t\}/u;
/** What titan-server sets once the map's config has run. */
const AFTER_CONFIG_RE =
	/\nvoid Cvars_OnConfigsExecuted\(\)\n\{\n(?<body>[\s\S]*?)\n\}\n/u;
const SET_RE =
	/Cvars_Set(?:Int|Float|String)\("(?<name>\w+)", "?(?<value>[^;"]*?)"?(?:, (?:true|false))?\);/gu;
const SET_BALANCE = 'Cvars_SetInt("mp_autoteambalance", 0);';

const balance = (...maps: string[]) =>
	play(...maps).cvars.get("mp_autoteambalance");

/** Two teams that fight each other. */
const FIGHTS = [
	X1000,
	DODGEBALL,
	"arena_farm_feud",
	"balloon_race_v2b",
	"dm_office",
	"fw_example",
	"gg_badworks_v18",
	"koth_viaduct",
	"ph_headquarters_b3",
	"pl_chilly",
	"sb_example",
	"surf_utopia_v3",
];
/** One side is small on purpose: a boss, the hunters, the first zombies, the guards. */
const UNEVEN = [
	FF2,
	"dr_example",
	"hidden_example",
	"jb_example",
	"slender_example",
	"szf_example",
	"vsh_dr_example",
];

describe("the settings of a map's config", () => {
	test("titan-server, which runs after it, sets none of them to something else (#3447)", () => {
		const source = readFileSync(CVARS_SP, "utf8").replaceAll("\r\n", "\n");
		const body = AFTER_CONFIG_RE.exec(source)?.groups?.body ?? "";
		const set = new Map(
			[...body.replace(NOT_MULTIMOD_RE, "").matchAll(SET_RE)].map(
				({ groups }) => [groups?.name ?? "", groups?.value ?? ""]
			)
		);
		expect(set.size).toBeGreaterThan(50);
		const lost = ALL.flatMap((rel) =>
			lines(rel).flatMap((line) => {
				const words = tokens(line.trim());
				const [name = "", value] =
					words[0] === "sm_cvar" ? words.slice(1) : words;
				const later = set.get(name);
				return later === undefined || later === value
					? []
					: [`${rel}: ${name} ${value}, then ${later}`];
			})
		);
		expect(lost).toEqual([]);
	});

	test("a Slender map without a pack of its own plays the core pack only", () => {
		expect(
			play("slender_example").cvars.get("sf2_boss_profile_pack_default")
		).toBe("");
	});
});

describe("Multi-Mod: TF2 evens the teams where two teams fight (#4149)", () => {
	test("titan-server leaves mp_autoteambalance to the map's config on a Multi-Mod server", () => {
		// it runs after the map's config, so a line outside this check wins over the config
		const source = readFileSync(CVARS_SP, "utf8").replaceAll("\r\n", "\n");
		expect(source.split(SET_BALANCE).length).toBe(2);
		expect(NOT_MULTIMOD_RE.exec(source)?.groups?.body).toContain(SET_BALANCE);
		expect(play(X1000).cvars.get("titan_multimod")).toBe("1");
	});

	test("modes with two teams that fight ask for it", () => {
		expect(FIGHTS.filter((map) => balance(map) !== "1")).toEqual([]);
	});

	test("modes with uneven teams do not have it, also after a map that has it", () => {
		const moved = UNEVEN.filter((map) => balance(X1000, map) !== "0");
		expect(moved).toEqual([]);
	});

	test("the map after an uneven mode has its own value again", () => {
		for (const before of UNEVEN) {
			expect(balance(before, X1000)).toBe("1");
		}
	});
});
