// Staff commands that change a fight make a run invalid (#1831). They stand in one list,
// include/titan/cheat-commands.inc. A new staff command must go there, or on the list of harmless
// ones below; this test fails until it does. `bun run game:test`.
import { describe, expect, test } from "bun:test";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { MVM_INVALID_REASONS } from "../../packages/game-contract/src";

const ROOT = join(import.meta.dir, "../..");
const SCRIPTING = "game/tf/addons/sourcemod/scripting";
const PLUGINS = "game/server/plugins";
const read = (path: string) =>
	readFileSync(join(ROOT, path), "utf8").replaceAll("\r\n", "\n");

const REGISTERED_RE =
	/\b(?:RegAdminCmd|RegServerCmd|DevCmd)\s*\(\s*"([a-z0-9_]+)"/gu;
const ENTRY_RE = /^\t\{ "([a-z0-9_]+)", "([a-z]+)", "([a-z0-9]*)" \},?/gmu;
const IDS_RE = /s_sCheatIds\[\]\[\] =\n\{\n([^}]*)\n\}/u;
const NAME_RE = /`((?:sm|tf)_[a-z0-9_]+)`/gu;
const OVERRIDE_RE = /^\s*"((?:sm|tf)_[a-z0-9_]+)"/gmu;
const STRING_RE = /"([a-z]*)"/gu;
const RULE_RE = /^(?:|\d|target|on|self|typed|amount|person|cvar|own)$/u;
const SPACE_RE = /\s+/u;

/** Staff commands that change nothing in a fight. */
const HARMLESS = new Set(
	`
	sm_say sm_csay sm_hsay sm_dsay sm_tsay sm_chat sm_psay sm_msay sm_ga_center sm_ga_chat
	sm_mute sm_gag sm_silence sm_unmute sm_ungag sm_unsilence sm_votegag sm_votemute sm_votesilence
	sm_trade_gag sm_trade_ungag sm_sound_ban sm_sound_reset sm_sound_unban sm_warn sm_strike
	sm_wrongwords
	sm_kick sm_who sm_reloadadmins sm_cancelvote sm_rename sm_admin sm_adminlevel sm_adminflags
	sm_map sm_maphistory sm_restartmap sm_setnextmap sm_fetchmap sm_workshopmaps sm_extendvote
	sm_umc_displaymaplists sm_umc_maphistory sm_umc_mapvote sm_umc_reload_mapcycles sm_umc_stopvote
	sm_challenge_load sm_customvotes_reload sm_votealltalk sm_voteff sm_play sm_beacon sm_execcfg
	sm_spraytrace sm_removespray sm_adminspray sm_qremovespray sm_removeallsprays sm_sprayban sm_sban
	sm_offlinesprayban sm_offlinesban sm_sprayunban sm_sunban sm_sbans sm_spraybans
	sm_stac_checkall sm_stac_detections sm_stac_getauth sm_stac_livefeed
	sm_edictcount sm_spewedicts sm_edicts sm_tauntem_list sm_tauntem_ulist sm_setpitch
	sm_resizeme sm_body sm_big sm_resizemyhead sm_head sm_heads sm_resizemytorso sm_torso
	sm_resizemyhands sm_hands sm_hand sm_resetme sm_resize sm_resizehead sm_resizetorso sm_resizehands
	sm_resizereset sm_trailgun sm_rainbowme sm_bhats_reloadconfig sm_buildinghateffect
	sm_buildinghats sm_rerollhat sm_reloadpets sm_updatertd sm_deletewheel sm_specialrobot_guest
	sm_titan_partner sm_titan_partner_selftest sm_titanapi_flush sm_titanapi_reload
	sm_titanapi_selftest sm_titanapi_status sm_hiddenurl sm_nexttip sm_shop_categories
	sm_community_overtime sm_itemdrop sm_destroydrop sm_destroyvault sm_vault sm_fakeitem sm_jackpot_slidetest
	sm_spawnbadges sm_spawngems sm_spawngold sm_spawnoddities sm_spawnxp
	sm_drarea sm_randomloadout sm_legends sm_spots sm_spyops sm_tanks sm_titanmode sm_lawdebug sm_deathnotify sm_matalk_status sm_autoplay_trial
	sm_infection sm_titansays sm_ragdoll_check sm_golden_check sm_ice_check sm_silver_check sm_fireworks_test sm_updatespeed
	sm_christmas sm_newyear sm_fh sm_theme sm_themes sm_weather titan_snow_reset ma_subtitles_reload
	sm_titantest_ipmask sm_titantest_mission_menu sm_titantest_mission_vote sm_titantest_mvm
	sm_titantest_rtdguard sm_titantest_taunts sm_titantest_skins
	sm_titantest_names sm_despawnlegend sm_validrun
	sm_tf2x10_getmod sm_tf2x1000_getmod sm_delveh sm_delvehall sm_vehmenu
	sm_addy sm_addye sm_aimpos sm_alloff sm_anim sm_attachments sm_bit sm_bots sm_c sm_changes
	sm_clients sm_count sm_createent sm_damage sm_devbox sm_devnear sm_devpos sm_devrefresh sm_director
	sm_dist sm_distdir sm_distfloor sm_distroof sm_dmg sm_emit sm_ent sm_ente sm_find sm_findname
	sm_gametime sm_getspeed sm_halt sm_hexcols sm_hold sm_ledge sm_listens sm_lobby sm_logit sm_modlist
	sm_money sm_nb sm_nospawn sm_nv sm_output sm_outputent sm_outputme sm_outputstop sm_part sm_parti
	sm_playtime sm_r sm_range sm_s sm_setang sm_size sm_sizee sm_slayall sm_slaycommon sm_slaywitches
	sm_solid sm_solidf sm_spit sm_stopang sm_temp sm_uptime sm_users sm_v sm_val sm_vertex sm_viewmodel
	sm_views sm_watchents sm_weapons sm_wearables sm_zspawnv
	sm_rtds sm_rtdsearch sm_reloadrtd sm_proj sm_stop_off sm_stop_boom_off sm_bhop_enabled sm_fc_reload
	sm_clearspawn sm_clearplayerspawn sm_aot_maps sm_aot_check sm_aot_mission sm_aot_tank_route
	`
		.trim()
		.split(SPACE_RE)
);

const list = read(`${SCRIPTING}/include/titan/cheat-commands.inc`);
const entries = [...list.matchAll(ENTRY_RE)].map(
	([, command = "", reason = "", rule = ""]) => ({ command, reason, rule })
);
const cheats = new Set(entries.map((entry) => entry.command));

/**
 * The staff commands of the plugins in this repository. Not those of Slender
 * Fortress, whose source CI fetches: it is a mode of its own, never MvM.
 */
function registered(): Set<string> {
	const names = new Set<string>();
	for (const dir of [PLUGINS, SCRIPTING]) {
		for (const file of readdirSync(join(ROOT, dir), { recursive: true })) {
			const path = String(file).replaceAll("\\", "/");
			if (path.startsWith("slender/source/")) {
				continue;
			}
			if (path.endsWith(".sp") || path.endsWith(".inc")) {
				for (const [, name = ""] of read(join(dir, path)).matchAll(
					REGISTERED_RE
				)) {
					names.add(name);
				}
			}
		}
	}
	return names;
}

/** The staff commands of other people's plugins: the live list, and the rights file. */
function documented(): Set<string> {
	const names = new Set<string>();
	const rows = ["third-party", "fight-plugins"]
		.map((file) => read(`docs/game/live-commands/${file}.md`))
		.join("\n");
	for (const line of rows.split("\n")) {
		const cells = line.split("|").map((cell) => cell.trim());
		if (cells.includes("admin")) {
			for (const [, name = ""] of (cells[1] ?? "").matchAll(NAME_RE)) {
				names.add(name);
			}
		}
	}
	const overrides = read(
		"game/tf/addons/sourcemod/configs/admin_overrides.cfg"
	);
	for (const [, name = ""] of overrides.matchAll(OVERRIDE_RE)) {
		names.add(name);
	}
	return names;
}

describe("commands that make a run invalid (#1831)", () => {
	const commands = new Set([...registered(), ...documented()]);

	test("the sources and the list were read", () => {
		expect(commands.size).toBeGreaterThan(200);
		expect(entries.length).toBe(
			list
				.split("s_sCheatCommands[][][] =")[1]
				?.split("\n};")[0]
				?.match(/\{ "/gu)?.length ?? -1
		);
		expect(cheats.size).toBe(entries.length);
	});

	test("every staff command is a cheat or harmless", () => {
		expect(
			[...commands].filter((name) => !(cheats.has(name) || HARMLESS.has(name))),
			"add it to include/titan/cheat-commands.inc, or to HARMLESS in this file"
		).toEqual([]);
	});

	// Their plugins are only on the servers: without a row in fight-plugins.md
	// nothing here knows them (#5103).
	test("rate of fire and a forced RTD effect are cheats", () => {
		const rules = new Map(entries.map((entry) => [entry.command, entry.rule]));
		expect(rules.get("sm_rof")).toBe("amount");
		// Never "target": the RTD items run it from the server console.
		expect(rules.get("sm_forcertd")).toBe("typed");
		expect(commands).toContain("sm_rof");
		expect(commands).toContain("sm_forcertd");
	});

	test("no command is both", () => {
		expect([...cheats].filter((name) => HARMLESS.has(name))).toEqual([]);
	});

	test("each one has a reason the website knows and a rule the plugin knows", () => {
		const ids = [...(list.match(IDS_RE)?.[1] ?? "").matchAll(STRING_RE)]
			.map(([, id = ""]) => id)
			.filter(Boolean);
		// Only staff on the website give "staff".
		expect([...ids, "staff"].sort()).toEqual([...MVM_INVALID_REASONS].sort());
		for (const { command, reason, rule } of entries) {
			expect(ids, command).toContain(reason);
			expect(rule, command).toMatch(RULE_RE);
		}
	});

	test("a command that tells itself what it did does so", () => {
		const own = entries.filter((entry) => entry.rule === "own");
		const told: Record<string, [file: string, call: string]> = {
			sm_addcash: [`${PLUGINS}/cash.sp`, "TitanMvm_GiveCash("],
			sm_forcecontract: [
				`${SCRIPTING}/titan-missions/run-staff.sp`,
				"Titan_MarkTestRun(",
			],
			sm_removecash: [`${PLUGINS}/cash.sp`, "TitanMvm_GiveCash("],
			sm_setcash: [`${PLUGINS}/cash.sp`, "TitanMvm_GiveCash("],
			sm_specialrobot: [
				`${SCRIPTING}/titan-mvm/special-command.sp`,
				"CHEAT_SPAWNED",
			],
		};
		for (const [command, [file, call]] of Object.entries(told)) {
			expect(own.map((entry) => entry.command)).toContain(command);
			expect(read(file), command).toContain(call);
		}
	});
});
