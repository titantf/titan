// The Freak Fortress server in Malaysia has one settings file that loads on every map, normal TF2 maps too
// (titantf/titan#7080). Replayed by map-cfg-loader.ts; the server test game/tests/mode-leftovers tries it on TF2.
// `bun run game:test`.
import { describe, expect, test } from "bun:test";
import {
	engineCvars,
	FF2,
	FF2_PLUGIN,
	ownLines,
	play,
	playOwn,
	tokens,
	X1000,
	X1000_PLUGIN,
} from "./map-cfg-loader";

const SERVER = "freakfortress-my";
const MAPS = [FF2, X1000, "pl_badwater", "koth_harvest_final", "dm_duel_v1c"];

// Every console variable of Freak Fortress 2 Rewrite 1.3.319 (core/convars.sp). A new version can bring more.
const FF2_SETTINGS =
	`aggressive_noswap aggressive_overlay base_jumper_stun boss_crits boss_healing boss_knockback boss_triple current
	debug game_bossteam game_bvb game_capture_alive game_capture_dome game_capture_dome_radius game_capture_dome_style
	game_capture_dome_time game_capture_time game_disguises game_healthbar game_healthbar_refreshdmg
	game_healthbar_refreshtime game_last_glow game_playlist game_raids game_raids_map game_raids_players game_ranks
	game_ranks_lose game_ranks_stats game_spec game_streakdamage game_suicide game_telefrag game_teutons oldjump
	plugin_checkfiles plugin_packvotes plugin_subplugins pref_blacklist pref_special pref_toggle solo_shame version`
		.split(/\s+/u)
		.map((name) => `ff2_${name}`);
/** The plugins set these themselves while the server runs. */
const NOT_OURS = ["ff2_current", "ff2_game_bvb", "ff2_version"];

describe("the Freak Fortress server in Malaysia (#7080)", () => {
	for (const map of MAPS) {
		test(`${map} plays Freak Fortress with 12 bots and the server's name`, () => {
			const s = playOwn(SERVER, map);
			expect(s.plugins.has(FF2_PLUGIN)).toBe(true);
			expect(s.plugins.has("disabled/tf2x10")).toBe(true);
			expect(s.plugins.has(X1000_PLUGIN)).toBe(false);
			expect(s.cvars.get("hostname")).toBe("titan.tf MY | Freak Fortress x10");
			expect(s.cvars.get("sm_servertype")).toBe("Freak Fortress x10");
			expect(s.cvars.get("sm_tf2x10_setmod")).toBe("vshff2");
			expect(s.cvars.get("tf_bot_quota")).toBe("12");
			expect(s.cvars.get("tf_bot_quota_mode")).toBe("fill");
			expect(s.cvars.get("titan_ff2_bots_last")).toBe("1");
		});
	}

	test("every map has the same settings, whatever was played before", () => {
		const first = playOwn(SERVER, FF2);
		for (const map of MAPS) {
			const s = playOwn(SERVER, X1000, map);
			expect(engineCvars(s)).toEqual(engineCvars(first));
			expect([...s.plugins].sort()).toEqual([...first.plugins].sort());
		}
	});

	test("every setting of Freak Fortress 2 is in the file", () => {
		const set = ownLines(SERVER, "every_map.cfg")
			.map((line) => tokens(line.trim())[0] ?? "")
			.filter((name) => name.startsWith("ff2_"));
		expect([...set, ...NOT_OURS].sort()).toEqual([...FF2_SETTINGS].sort());
	});

	test("the x1000 servers keep their own", () => {
		const boss = play(FF2);
		expect(boss.cvars.get("hostname")).toBe("titan.tf HK | Freak Fortress x10");
		expect(boss.cvars.get("tf_bot_quota")).toBe("2");
		expect(boss.cvars.has("titan_ff2_bots_last")).toBe(false);
		expect(play(X1000).plugins.has(X1000_PLUGIN)).toBe(true);
	});
});
