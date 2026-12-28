// The Casual and April Fools maps of the hub play the map's own rules, replayed
// by map-cfg-loader.ts. `bun run game:test`.
import { describe, expect, test } from "bun:test";
import { configsFor, FF2, play, X1000 } from "./map-cfg-loader";

/** The real file names: the server matches these, not the names in the map cycle. */
const CASUAL = [
	"cp_burghausen_rc1",
	"cp_dustbowl_infinity",
	"cp_fulgur_rc2a",
	"cp_helmsdeep_v2",
	"cp_hoto_b13",
	"cp_infinite_b8_ws",
	"cp_priderock_rc1",
	"cp_sulfur_rc2",
	"cr_underpass_b1",
	"inv_heap",
	"pa_futurecop_v4_6",
	"pl_effigy_rc2",
	"rd_asteroid_redux_b2",
];
const APRIL_FOOLS = ["koth_trainsawlaser_rc2", "koth_wubwubwub_remix_vip"];

/** What unload_gamemodes.cfg alone leaves loaded: no config matches this name. */
const NO_MODE = "no_such_map";

describe("hub map-cfg: Casual and April Fools maps run no other mode (#3891)", () => {
	const groups = [
		["Casual", CASUAL],
		["April Fools", APRIL_FOOLS],
	] as const;

	test("each map runs its own config only and shows the name of its group", () => {
		for (const [name, maps] of groups) {
			for (const map of maps) {
				const configs = configsFor(map);
				expect(configs.length).toBe(1);
				expect(configs[0]).toStartWith("casual/");
				const { cvars } = play(map);
				expect(cvars.get("sm_servertype")).toBe(name);
				expect(cvars.get("hostname")).toBe(`titan.tf HK | ${name}`);
			}
		}
	});

	test("no mode plugin is loaded, also after a map of another mode", () => {
		expect(configsFor(NO_MODE)).toEqual([]);
		for (const before of [X1000, FF2, "koth_viaduct", "pl_chilly"]) {
			const none = [...play(before, NO_MODE).plugins].sort();
			for (const map of [...CASUAL, ...APRIL_FOOLS]) {
				expect([...play(before, map).plugins].sort()).toEqual(none);
			}
		}
	});

	test("the other koth_ and pl_ maps keep Randomizer and Stop That Tank", () => {
		expect(configsFor("koth_viaduct")).toEqual(["randomizer/koth_.cfg"]);
		expect(configsFor("pl_chilly")).toEqual(["stopthattank/pl_.cfg"]);
	});
});
