// What the hub map configs set and leave behind, replayed by map-cfg-loader.ts.
// `bun run game:test`.
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
	ALL,
	configsFor,
	cycleMaps,
	DB_PLUGIN,
	DODGEBALL,
	engineCvars,
	exec,
	FF2,
	FF2_PLUGIN,
	groupMaps,
	isEngineCvar,
	lines,
	play,
	ROOT,
	type Server,
	SF2_PLUGIN,
	tokens,
	X1000,
	X1000_PLUGIN,
} from "./map-cfg-loader";

/** The start of a classic zombie map's name: zm_ or zom_. */
const CLASSIC_ZOMBIE = /^zo?m_/u;

/** Minigames maps in arena mode: a round ends when a whole team is dead. */
const ARENA_MINIGAMES = ["arena_tankwar", "car_fall", "oitc_nuketown"];

/** Minigames maps where players hit balls. */
const BALL_MAPS = /^(?:billiards|pipeball_)/u;

describe("hub map-cfg: x1000, Freak Fortress and Dodgeball (issue #40)", () => {
	test("each mode is found from its map prefix", () => {
		expect(configsFor(X1000)).toContain("x1000/ctf_2fort.cfg");
		expect(configsFor(FF2)).toEqual(["freakfortress/vsh_.cfg"]);
		expect(configsFor("ff2_example_map")).toEqual(["freakfortress/ff2_.cfg"]);
		expect(configsFor(DODGEBALL)).toEqual(["dodgeball/tfdb_.cfg"]);
	});

	test("vsh_dr_ maps run Deathrun only, never Freak Fortress first (#708)", () => {
		expect(configsFor("vsh_dr_bank_v13")).toEqual(["deathrun/vsh_dr_.cfg"]);
		const s = play("vsh_dr_bank_v13");
		expect(s.plugins.has(FF2_PLUGIN)).toBe(false);
		expect(s.plugins.has("disabled/deathrun/deathrun")).toBe(true);
	});

	test("Deathrun: !freerun also keeps Death off the buttons of the traps (#4070)", () => {
		expect(
			play("dr_airbase_v4a").plugins.has("disabled/deathrun/freerun")
		).toBe(true);
		const plugin = readFileSync(
			join(ROOT, "game/server/plugins/freerun.sp"),
			"utf8"
		);
		expect(plugin).toContain("buttons &= ~(IN_USE | IN_ATTACK);");
		expect(
			readFileSync(join(ROOT, "game/server/setup-addons.sh"), "utf8")
		).toContain('tf2_install "$f/freerun.smx" "$d/deathrun/"');
	});

	test("x1000 -> Freak Fortress: x1000 off, its cvars back, FF2 on", () => {
		const s = play(X1000, FF2);
		expect(s.plugins.has(X1000_PLUGIN)).toBe(false);
		expect(s.plugins.has(FF2_PLUGIN)).toBe(true);
		expect(s.plugins.has(DB_PLUGIN)).toBe(false);
		expect(s.cvars.get("sv_airaccelerate")).toBe("10");
		expect(s.cvars.get("tf_grapplinghook_enable")).toBe("0");
		expect(s.cvars.get("tf_bot_quota")).toBe("2");
		expect(s.cvars.get("mp_timelimit")).toBe("60");
		expect(s.cvars.get("tf_arena_round_time")).toBe("450");
	});

	test("Freak Fortress -> Dodgeball: FF2 off, its round time and team names back", () => {
		const s = play(X1000, FF2, DODGEBALL);
		expect(s.plugins.has(X1000_PLUGIN)).toBe(false);
		expect(s.plugins.has(FF2_PLUGIN)).toBe(false);
		expect(s.plugins.has(DB_PLUGIN)).toBe(true);
		expect(s.cvars.get("tf_arena_round_time")).toBe("0");
		expect(s.cvars.get("mp_tournament_blueteamname")).toBe("BLU");
		expect(s.cvars.get("sv_airaccelerate")).toBe("10");
	});

	test("Dodgeball -> x1000: x1000 back on with its own cvars", () => {
		const s = play(X1000, FF2, DODGEBALL, X1000);
		expect(s.plugins.has(X1000_PLUGIN)).toBe(true);
		expect(s.plugins.has(FF2_PLUGIN)).toBe(false);
		expect(s.plugins.has(DB_PLUGIN)).toBe(false);
		expect(s.cvars.get("sv_airaccelerate")).toBe("150");
		expect(s.cvars.get("tf_grapplinghook_enable")).toBe("1");
		expect(s.cvars.get("tf_bot_quota")).toBe("10");
	});

	test("Slender Fortress (#43): every voted slender_ map loads SF2 with a boss pack that exists, the next mode unloads it", () => {
		const packs = readFileSync(
			join(ROOT, "game/tf/addons/sourcemod/configs/sf2/profiles_packs.cfg"),
			"utf8"
		);
		const slender = cycleMaps().filter((map) => map.startsWith("slender_"));
		expect(slender.length).toBeGreaterThan(20);
		for (const map of slender) {
			const s = play(X1000, map);
			expect(s.plugins.has(SF2_PLUGIN)).toBe(true);
			expect(s.plugins.has(X1000_PLUGIN)).toBe(false);
			const pack = s.cvars.get("sf2_boss_profile_pack");
			if (pack) {
				expect(packs).toContain(`"${pack}"`);
			}
			expect(play(map, X1000).plugins.has(SF2_PLUGIN)).toBe(false);
		}
		expect(
			play("slender_newfnaf3_b2_demonhamster").cvars.get(
				"sf2_boss_profile_pack"
			)
		).toBe("fnaf");
	});

	test("Zombie Mod (#110): every voted map runs it alone, the next mode unloads it", () => {
		const ZOMBIE = "disabled/zombiemod";
		const cycle = readFileSync(
			join(ROOT, "game/custom/hub/umc_mapcycle.txt"),
			"utf8"
		);
		const group = cycle.split('"Zombie Mod"')[1]?.split("\n    }")[0] ?? "";
		const voted = [...group.matchAll(/"((?:cp|zm|zom)_\w+)" \{/gu)].map(
			(m) => m[1]
		);
		expect(voted.length).toBeGreaterThan(5);
		for (const map of voted) {
			const file = CLASSIC_ZOMBIE.exec(map ?? "")?.[0] ?? map;
			expect(configsFor(map ?? "")).toEqual([`zombiemod/${file}.cfg`]);
			const s = play(X1000, map ?? "");
			expect(s.plugins.has(ZOMBIE)).toBe(true);
			expect(s.plugins.has(X1000_PLUGIN)).toBe(false);
			// titan-cosmetics and titan-law read the mode from this name.
			expect(s.cvars.get("sm_servertype")).toBe("Zombie Mod");
			const next = play(map ?? "", X1000);
			expect(next.plugins.has(ZOMBIE)).toBe(false);
			expect(next.cvars.get("mp_tournament_redteamname")).toBe("RED");
		}
		const own = ALL.filter(
			(rel) => rel.startsWith("zombiemod/") && !rel.includes("load_")
		);
		// zm_.cfg and zom_.cfg, and one for each of TF2's own maps
		expect(own.length).toBe(
			voted.filter((map) => map?.startsWith("cp_")).length + 2
		);
	});

	test("x1000 / x10 mode cvars are on only with their plugin (they outlive it)", () => {
		expect(play(DODGEBALL, X1000).cvars.get("tf2x1000_enabled")).toBe("1");
		const ff2 = play(X1000, FF2);
		expect(ff2.cvars.get("tf2x1000_enabled")).toBe("0");
		expect(ff2.cvars.get("tf2x10_enabled")).toBe("1");
		const db = play(X1000, FF2, DODGEBALL);
		expect(db.cvars.get("tf2x1000_enabled")).toBe("0");
		expect(db.cvars.get("tf2x10_enabled")).toBe("0");
		const vsh = play(FF2, "vsh_distillery");
		expect(vsh.plugins.has("disabled/tf2x10")).toBe(false);
		expect(vsh.cvars.get("tf2x10_enabled")).toBe("0");
	});

	test("every engine cvar a map config sets is reset by unload_gamemodes.cfg", () => {
		const reset = play().cvars;
		exec({ cvars: reset, plugins: new Set() }, "unload_gamemodes.cfg");
		const missing = new Set<string>();
		for (const rel of ALL) {
			const s: Server = { cvars: new Map(), plugins: new Set() };
			exec(s, rel);
			for (const name of s.cvars.keys()) {
				if (isEngineCvar(name) && !reset.has(name)) {
					missing.add(`${name} (${rel})`);
				}
			}
		}
		expect([...missing].sort()).toEqual([]);
	});

	test("after any mode, x1000, Freak Fortress and Dodgeball maps start as on a fresh server", () => {
		const before = new Map<string, string>();
		for (const map of cycleMaps()) {
			before.set(configsFor(map).join(" "), map);
		}
		const leaks: string[] = [];
		for (const target of [X1000, FF2, DODGEBALL]) {
			const fresh = play(target);
			for (const prev of before.values()) {
				const s = play(prev, target);
				if (
					JSON.stringify(engineCvars(s)) !== JSON.stringify(engineCvars(fresh))
				) {
					leaks.push(`cvars: ${prev} -> ${target}`);
				}
				const extra = [...s.plugins].filter((p) => !fresh.plugins.has(p));
				if (extra.length) {
					leaks.push(`plugins: ${prev} -> ${target}: ${extra.join(", ")}`);
				}
			}
		}
		expect(leaks).toEqual([]);
	});
});

describe("hub map-cfg: VScript modes keep the old mode plugins off", () => {
	const GUNGAME = "disabled/gungame/tfgungame";
	const HUNTED = "disabled/hunted/hunted";
	const ROYALE = "disabled/royale/royale";

	test("Gun Game: VScript gg_ maps run without the plugin, the plugin maps keep it", () => {
		const vscript = play("gg_badworks_v18");
		expect(vscript.plugins.has(GUNGAME)).toBe(false);
		expect(vscript.cvars.get("sm_servertype")).toBe("Gun Game");
		const plugin = play("gg_badworks_v18", "gg_2fort_a3");
		expect(plugin.plugins.has(GUNGAME)).toBe(true);
		expect(play("gg_2fort_a3", "gg_hydro_v18").plugins.has(GUNGAME)).toBe(
			false
		);
	});

	test("Mobster VIP: vip_ maps run without The Hunted's plugin, The Hunted keeps it", () => {
		const mobster = play("vip_vineyard_rc1l");
		expect(mobster.plugins.has(HUNTED)).toBe(false);
		expect(mobster.cvars.get("sm_servertype")).toBe("Mobster VIP");
		for (const map of ["vip_hunted_043", "vip_tfc_hunted"]) {
			const hunted = play(map);
			expect(hunted.plugins.has(HUNTED)).toBe(true);
			expect(hunted.cvars.get("sm_servertype")).toBe("The Hunted");
		}
		expect(play("vip_hunted_043", "vip_idol_b13l").plugins.has(HUNTED)).toBe(
			false
		);
	});

	test("Battle Royale BigCity runs without the Fortress Royale plugin", () => {
		const br = play("br_bigcity_royale_v5");
		expect(br.plugins.has(ROYALE)).toBe(false);
		expect(br.cvars.get("sm_servertype")).toBe("Battle Royale");
	});

	test("Crypto Forest has none of the trade map extras", () => {
		const crypto = play("crypto_forest_a2");
		expect(configsFor("crypto_forest_a2")).toEqual(["chill/crypto_.cfg"]);
		// Loaded on every map.
		const always = ["disabled/qswf", "disabled/tf_econ_data"];
		expect([...crypto.plugins].filter((p) => !always.includes(p))).toEqual([]);
		expect(crypto.cvars.get("sm_servertype")).toBe("Hangout");
	});
});

describe("hub map-cfg: Sandbox loads its build menu (issue #970)", () => {
	const AIO = "disabled/sandbox/TF2Sandbox-AIO";
	const NO_UPDATER = "disabled/sandbox-noupdater";
	const at = (rel: string, cmd: string) =>
		lines(rel).findIndex((line) => tokens(line.trim()).join(" ") === cmd);

	test("the Updater stand-in loads before TF2Sandbox-AIO and unloads after it", () => {
		const load = "sandbox/gm_.cfg";
		const stub = at(load, `sm plugins load ${NO_UPDATER}`);
		expect(stub).toBeGreaterThanOrEqual(0);
		expect(stub).toBeLessThan(at(load, `sm plugins load ${AIO}`));
		const unload = "unload_gamemodes.cfg";
		const aio = at(unload, `sm plugins unload ${AIO}`);
		expect(aio).toBeGreaterThanOrEqual(0);
		expect(at(unload, `sm plugins unload ${NO_UPDATER}`)).toBeGreaterThan(aio);
	});

	test("Sandbox maps load both; the next map has neither", () => {
		for (const map of [
			"gm_worldwide_tf2_v2",
			"gm_tropics_v3b",
			"pk_bigcity_tf",
		]) {
			const s = play(map);
			expect(s.plugins.has(NO_UPDATER)).toBe(true);
			expect(s.plugins.has(AIO)).toBe(true);
			const next = play(map, X1000);
			expect(next.plugins.has(NO_UPDATER)).toBe(false);
			expect(next.plugins.has(AIO)).toBe(false);
		}
	});
});

describe("hub map-cfg: Sandbox keeps its prop limits (issues #3500, #3501, #3502)", () => {
	const CORE = "disabled/sandbox/TF2Sandbox-Core";
	const LIMITS = "disabled/sandbox-limits";
	const PHYSGUN = "disabled/sandbox/TF2Sandbox-PhysicsGun";
	const OLD_PHYSGUN = "disabled/sandbox/TF2_PhysicsGun";
	const at = (rel: string, cmd: string) =>
		lines(rel).findIndex((line) => tokens(line.trim()).join(" ") === cmd);

	test("what needs TF2Sandbox-Core comes after it and unloads before it", () => {
		const load = "sandbox/gm_.cfg";
		const core = at(load, `sm plugins load ${CORE}`);
		expect(core).toBeGreaterThanOrEqual(0);
		// Core makes the setting: before it, the line does nothing.
		expect(at(load, "sbox_maxpropsperplayer 200")).toBeGreaterThan(core);
		const unload = "unload_gamemodes.cfg";
		const coreOff = at(unload, `sm plugins unload ${CORE}`);
		for (const plugin of [LIMITS, PHYSGUN]) {
			expect(at(load, `sm plugins load ${plugin}`)).toBeGreaterThan(core);
			const off = at(unload, `sm plugins unload ${plugin}`);
			expect(off).toBeGreaterThanOrEqual(0);
			expect(off).toBeLessThan(coreOff);
		}
	});

	test("Sandbox maps run the physics gun that knows owners; the next map has none", () => {
		for (const map of ["gm_worldwide_tf2_v2", "pk_bigcity_tf"]) {
			const s = play(map);
			expect(s.plugins.has(LIMITS)).toBe(true);
			expect(s.plugins.has(PHYSGUN)).toBe(true);
			expect(s.plugins.has(OLD_PHYSGUN)).toBe(false);
			const next = play(map, X1000);
			expect(next.plugins.has(LIMITS)).toBe(false);
			expect(next.plugins.has(PHYSGUN)).toBe(false);
		}
	});
});

describe("hub map-cfg: mode plugins load after what they need (issue #593)", () => {
	const NOOP = "disabled/steamtools-noop";
	const GUN = "disabled/portalmod_gun";
	const at = (rel: string, cmd: string) =>
		lines(rel).findIndex((line) => tokens(line.trim()).join(" ") === cmd);
	const before = (rel: string, first: string, then: string) => {
		const a = at(rel, first);
		expect(a).toBeGreaterThanOrEqual(0);
		expect(a).toBeLessThan(at(rel, then));
	};

	test("the SteamTools stand-in loads before the portal gun, unloads after", () => {
		before(
			"chill/trade_.cfg",
			`sm plugins load ${NOOP}`,
			`sm plugins load ${GUN}`
		);
		before(
			"unload_gamemodes.cfg",
			`sm plugins unload ${GUN}`,
			`sm plugins unload ${NOOP}`
		);
		const map = "ach_villains_city_day_v3";
		const s = play(map);
		expect(s.plugins.has(NOOP)).toBe(true);
		expect(s.plugins.has(GUN)).toBe(true);
		expect(play(map, X1000).plugins.has(NOOP)).toBe(false);
	});

	test("jse_tracker loads before the jump plugins that need it", () => {
		for (const p of ["jse_scoreboard", "jse_teleport"]) {
			before(
				"jump/jump_.cfg",
				"sm plugins load disabled/jump/jse_tracker",
				`sm plugins load disabled/jump/${p}`
			);
		}
	});

	test("Gun Game loads tf_econ_data first", () => {
		before(
			"gungame/tfgungame.cfg",
			"sm plugins load disabled/tf_econ_data",
			"sm plugins load disabled/gungame/tfgungame"
		);
	});
});

describe("hub map-cfg: a map's own file ends what the mode before it left on (#2361 to #2364)", () => {
	const CLASS_WARS = "disabled/classwars/classwars";
	const TANK = "disabled/stopthattank/tank";

	test("x1000 payload race maps run x1000 only (#2361)", () => {
		const maps = groupMaps("x1000").filter((map) => map.startsWith("plr_"));
		expect(maps.length).toBeGreaterThan(2);
		const base = play(X1000);
		for (const map of maps) {
			const s = play(map);
			expect(s.plugins.has(X1000_PLUGIN)).toBe(true);
			expect(s.plugins.has(TANK)).toBe(false);
			expect([...s.plugins].filter((p) => !base.plugins.has(p))).toEqual([]);
		}
	});

	test("Prop Hunt maps keep their team names and 60 seconds to hide (#2362)", () => {
		const maps = groupMaps("Prop Hunt");
		expect(maps.length).toBeGreaterThan(10);
		for (const map of maps) {
			const s = play(X1000, map);
			expect(s.cvars.get("sm_servertype")).toBe("Prop Hunt");
			expect(s.cvars.get("mp_tournament_blueteamname")).toBe("HUNTERS");
			expect(s.cvars.get("mp_tournament_redteamname")).toBe("PROPS");
			expect(s.cvars.get("mp_waitingforplayers_time")).toBe("60");
			expect(s.plugins.has(CLASS_WARS)).toBe(false);
		}
	});

	test("The Hidden's maps wait 60 seconds for players (#2362)", () => {
		for (const map of groupMaps("The Hidden")) {
			const s = play(X1000, map);
			expect(s.cvars.get("sm_servertype")).toBe("The Hidden");
			expect(s.cvars.get("mp_waitingforplayers_time")).toBe("60");
			expect(s.plugins.has(CLASS_WARS)).toBe(false);
		}
	});

	test("the arena maps of Minigames and MW2 do not run Class Wars (#2363)", () => {
		for (const [map, mode] of [
			["arena_tankwar", "Minigames"],
			["car_fall", "Minigames"],
			["oitc_nuketown", "Minigames"],
			["arena_mw2_highrise", "MW2"],
		] as const) {
			const real = cycleMaps().find((name) => name.startsWith(map));
			expect(real).toBeDefined();
			const s = play(X1000, real ?? "");
			expect(s.cvars.get("sm_servertype")).toBe(mode);
			expect(s.plugins.has(CLASS_WARS)).toBe(false);
		}
	});

	test("the arena maps of Minigames give one life a round and their own ammo (#3516)", () => {
		const real = cycleMaps().filter((map) =>
			ARENA_MINIGAMES.some((name) => map.startsWith(name))
		);
		expect(real.length).toBe(ARENA_MINIGAMES.length);
		for (const map of real) {
			// coming from a map that has both plugins
			const s = play("beerpong_b1", map);
			expect(s.plugins.has("disabled/instantrespawn")).toBe(false);
			expect(s.plugins.has("disabled/infiniteammo")).toBe(false);
		}
	});

	test("billiards and pipeball get the ball push their maps ask for, the next map does not (#3515)", () => {
		const maps = cycleMaps().filter((map) => BALL_MAPS.test(map));
		expect(maps.length).toBeGreaterThan(3);
		for (const map of maps) {
			expect(play(X1000, map).cvars.get("phys_pushscale")).toBe("30");
			expect(play(map, X1000).cvars.get("phys_pushscale")).toBe("1");
		}
	});

	test("Official VSH maps run without the parts of Freak Fortress (#2363)", () => {
		for (const map of groupMaps("Official VS Saxton Hale")) {
			const s = play(FF2, map);
			expect(s.plugins.has(FF2_PLUGIN)).toBe(false);
			expect(
				[...s.plugins].filter((p) =>
					p.startsWith("disabled/freakfortress/ff2r_")
				)
			).toEqual([]);
			expect(s.cvars.get("tf_arena_round_time")).toBe("450");
		}
	});

	test("ctf_minetest runs Fort Wars, and no list has a map that runs another mode (#2364)", () => {
		const s = play(X1000, "ctf_minetest");
		expect(s.cvars.get("sm_servertype")).toBe("Fort Wars");
		expect(s.plugins.has("disabled/fortwars/fortwars")).toBe(true);
		expect([...s.plugins].filter((p) => p.includes("mannvsmann"))).toEqual([]);
		for (const group of ["Fort Wars", "Mann vs Mann", "Stop That Tank"]) {
			for (const map of groupMaps(group)) {
				expect(`${map}: ${play(map).cvars.get("sm_servertype")}`).toBe(
					`${map}: ${group}`
				);
			}
		}
	});

	test("every voted Minigames and Racing map runs a mode", () => {
		for (const group of ["Minigames", "Racing"]) {
			const maps = groupMaps(group);
			expect(maps.length).toBeGreaterThan(3);
			const noMode = maps.filter(
				(map) => !play(map).cvars.get("sm_servertype")
			);
			expect(noMode).toEqual([]);
		}
		expect(play("steamboat_race").cvars.get("sm_servertype")).toBe(
			"Team Racing"
		);
	});

	test("maps without a round end keep their time limit (titan_multimod)", () => {
		for (const map of [...groupMaps("Minigames"), X1000, FF2]) {
			expect(play(map).cvars.get("titan_multimod")).toBe("1");
		}
		const s = play(X1000, "tycoon_factory");
		expect(s.cvars.get("mp_match_end_at_timelimit")).toBe("1");
		expect(s.cvars.get("mp_timelimit")).toBe("30");
	});
});
