// biome-ignore-all lint/performance/useTopLevelRegex: each pattern is used once, next to the finding it pins
// Legacy parity gate for the SourceMod plugins — `bun run game:test`, CI
// `game` workflow. There is no SourcePawn VM in CI (the plugins are compiled
// with warnings as errors by scripts/game/compile.sh), so these are source
// pins on the r5 parity findings, each of which would fail on the code before
// its fix, plus two generic guards that keep the classes of bug from coming
// back:
//
// - every in-game setting offered by titan-players (and stored for the
//   website) is read by some plugin — a setting nobody reads is an inert
//   toggle (`connectNotifications`, `supplyFaucets`, `reanimators`,
//   `pyroVision` were);
// - every contract event names emitter plugins that actually emit it.
import { describe, expect, test } from "bun:test";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

import { playerSettingsFor } from "../../packages/contracts/src/player-settings";
import { spConstName } from "../../packages/game-contract/scripts/gen-sp";
import { catalogue } from "../../packages/game-contract/src";

const ROOT = join(import.meta.dir, "..", "..");
const SCRIPTING = join(ROOT, "game/tf/addons/sourcemod/scripting");
const read = (rel: string) => readFileSync(join(SCRIPTING, rel), "utf8");

/** Sources of a plugin: `<name>.sp` plus every `.sp` of its module directory. */
function pluginSource(name: string): string {
	let text = existsSync(join(SCRIPTING, `${name}.sp`))
		? read(`${name}.sp`)
		: "";
	const dir = join(SCRIPTING, name);
	if (existsSync(dir) && statSync(dir).isDirectory()) {
		for (const file of readdirSync(dir).sort()) {
			if (file.endsWith(".sp")) {
				text += `\n${read(join(name, file))}`;
			}
		}
	}
	return text;
}

const PLUGINS = readFileSync(join(ROOT, "game/plugins.txt"), "utf8")
	.split("\n")
	.map((line) => line.replace(/#.*/u, "").trim())
	.filter(Boolean)
	.map((file) => file.replace(/\.sp$/u, ""));

/** Function body of `signature` (first `{` … matching `}`), for focused pins. */
function body(source: string, signature: string): string {
	const start = source.indexOf(signature);
	if (start === -1) {
		throw new Error(`missing ${signature}`);
	}
	const open = source.indexOf("{", start);
	let depth = 0;
	for (let i = open; i < source.length; i += 1) {
		if (source[i] === "{") {
			depth += 1;
		} else if (source[i] === "}") {
			depth -= 1;
			if (depth === 0) {
				return source.slice(open, i + 1);
			}
		}
	}
	throw new Error(`unbalanced ${signature}`);
}

describe("settings offered in game are read by a plugin", () => {
	const settings = read("titan-players/settings.sp");
	const inGame = playerSettingsFor("game");
	/** Inert on purpose (with the reason); anything else must have a reader. */
	const KNOWN_INERT: Record<string, string> = {
		helpMenu:
			"legacy bHelpMenu was stored and toggled but never read either (titan/settings/function.sp only)",
		logo: "no plugin reads it, and none draws a logo after respawning",
		reloadConsumable:
			"the API reads it: store.consume equips the next one (services/game/store/consume.ts)",
	};
	const readers = PLUGINS.map((p) => [p, pluginSource(p)] as const);

	test("the menu draws the shared list and has no table of its own", () => {
		expect(settings).toContain("g_TitanSettings[def].label");
		for (const { key, label } of inGame) {
			expect(settings).not.toContain(`"${label}"`);
			expect(read("include/titan/settings.inc")).toContain(
				`{ "${key}", "${label}", `
			);
		}
	});

	test("every setting key has a reader outside the settings menu", () => {
		const inert = inGame.filter(({ key, section }) => {
			// Titan+ choices are read from the `plus` section.
			const needle = section === "plus" ? `"plus.${key}"` : `"${key}"`;
			return !readers.some(([plugin, source]) =>
				plugin === "titan-players"
					? source.replace(settings, "").includes(needle)
					: source.includes(needle)
			);
		});
		expect(inert.map(({ key }) => key).sort()).toEqual(
			Object.keys(KNOWN_INERT).sort()
		);
	});
});

describe("contract events are emitted by their declared emitters", () => {
	/** Emitted indirectly (natives / generic helpers), not through the macro. */
	const INDIRECT = new Set([
		"economy.loot titan-economy", // titan-supply → TitanEconomy natives → titan-economy helper
		// include/titan/arcade_question.inc, for every plugin with a gated command
		...["bounty", "casino", "farm", "items", "store"].map(
			(plugin) => `casino.age.answer titan-${plugin}`
		),
		"store.use titan-consumables", // shared store helper builds the type
		"player.settings.set titan-players", // TitanAPI_SetSetting (titan-api coalesces)
		"player.settings.set titan-chat", // TitanAPI_SetSetting (titan-api coalesces)
	]);
	/**
	 * Plugins the contract names before they exist. A plugin listed here must not
	 * exist; once it does, it is checked like the others (titan-maps, listed here
	 * until eng/mapdb-plugin wrote it, now is).
	 */
	const PLANNED = new Set<string>();
	/**
	 * Pairs whose API side ships before the plugin sends them. Drop a pair
	 * once its plugin references the event.
	 */
	const PLUGIN_PENDING = new Set([
		"legend.loot titan-legends", // #863: the robot loot report comes next
		"items.weapon.keep titan-legends", // #1348: the plugins send it next
		"items.weapon.keep titan-robotweapons", // #1348
	]);
	/**
	 * Pairs the plugin no longer sends: the API still accepts them from a
	 * server that runs an older plugin.
	 */
	const PLUGIN_RETIRED = new Set([
		"missions.complete titan-missions", // #1251: teamcontracts.complete
		"sidequests.start titan-missions", // #1251: teamcontracts.start
		"sidequests.complete titan-missions", // #1251: teamcontracts.complete
	]);

	test("planned emitter plugins are not in the tree yet", () => {
		for (const plugin of PLANNED) {
			expect(pluginSource(plugin), plugin).toBe("");
		}
	});

	test("every (event, emitter) pair references the event in the emitter's sources", () => {
		const missing: string[] = [];
		for (const e of catalogue.events.values()) {
			for (const plugin of e.emitters ?? []) {
				if (PLANNED.has(plugin)) {
					continue;
				}
				const source = pluginSource(plugin);
				const macro = `TITAN_EV_${spConstName(e.type)}`;
				if (
					!(
						source.includes(macro) ||
						source.includes(`"${e.type}"`) ||
						INDIRECT.has(`${e.type} ${plugin}`) ||
						PLUGIN_PENDING.has(`${e.type} ${plugin}`) ||
						PLUGIN_RETIRED.has(`${e.type} ${plugin}`)
					)
				) {
					missing.push(`${e.type} ${plugin}`);
				}
			}
		}
		expect(missing).toEqual([]);
	});
});

describe("r5 parity pins", () => {
	test("weddings: built in, with the couple score and time together (parity-weddings-never-synced, #764)", () => {
		const chat = pluginSource("titan-chat");
		const emit = body(chat, "void Couples_Emit(");
		for (const macro of [
			"TITAN_EV_SOCIAL_PROPOSE",
			"TITAN_EV_SOCIAL_ACCEPT",
			"TITAN_EV_SOCIAL_DECLINE",
			"TITAN_EV_SOCIAL_CANCEL_PROPOSAL",
			"TITAN_EV_SOCIAL_DIVORCE",
		]) {
			expect(emit).toContain(macro);
		}
		expect(body(chat, "public void Couples_OnPlayerDeath(")).toContain(
			"COUPLE_COUNTER_SCORE"
		);
		expect(body(chat, "public Action Timer_CoupleSeconds(")).toContain(
			"COUPLE_COUNTER_SECONDS"
		);
		expect(body(chat, "public void TitanAPI_OnPlayerUnloading(")).toContain(
			"Couples_OnPlayerUnloading(client)"
		);
		expect(body(chat, "public void TitanAPI_OnPlayerLoaded(")).toContain(
			"Couples_OnPlayerLoaded(client)"
		);
		expect(chat).toContain('"/couples/top"');
		// The third-party weddings plugin is gone: nothing reads its natives.
		expect(chat).not.toContain("GetMarriageScore");
	});

	test("connect flow: join lines, team auto-assign, class panel, empty reload (parity-game-connect-flow-lost)", () => {
		const players = pluginSource("titan-players");
		const connect = body(players, "public bool OnClientConnect(");
		expect(connect).toContain("is joining.");
		const message = body(players, "public Action Timer_ConnectMessage(");
		expect(message).toContain('"connectNotifications"');
		expect(message).toContain("joined from");
		expect(players).toContain("GeoipCountry(");
		const server = pluginSource("titan-server");
		expect(body(server, "public void OnClientPutInServer(")).toContain(
			"Join_OnClientPutInServer(client)"
		);
		expect(body(server, "void Join_OnClientPutInServer(")).toContain(
			"ChangeClientTeam("
		);
		expect(body(server, "public Action Timer_JoinClassPanel(")).toMatch(
			/class_blue[\s\S]*class_red/u
		);
		expect(body(server, "public void OnClientDisconnect(")).toContain(
			"Join_OnClientDisconnect(client)"
		);
		expect(body(server, "public Action Timer_EmptyReload(")).toMatch(
			/Server_CountConnectedHumans\(\) != 0[\s\S]*ForceChangeLevel/u
		);
	});

	test("right panel: faucets, April Fools bomb and reanimators (parity-right-panel-lines-lost)", () => {
		const supply = pluginSource("titan-supply");
		const supplyPanel = body(supply, "public void TitanHud_OnPanelRefresh(");
		expect(supplyPanel).toContain('"supplyFaucets"');
		expect(supplyPanel).toContain("TitanHud_SetPanelLine(");
		expect(body(supply, "static void Panel_FaucetText(")).toContain(
			"Supply Faucet"
		);
		expect(body(supply, "static void Panel_BombText(")).toContain(
			"Destroy the bomb before it explodes!"
		);
		const cons = pluginSource("titan-consumables");
		const consPanel = body(cons, "public void TitanHud_OnPanelRefresh(");
		expect(consPanel).toContain('"reanimators"');
		expect(consPanel).toContain("Reanimators");
		expect(consPanel).toContain("TitanHud_SetPanelLine(");
		for (const source of [supply, cons]) {
			expect(source).toContain('LibraryExists("titan-hud")');
		}
	});

	test("pyrovision is applied on spawn and on a settings update (parity-pyrovision-setting-inert)", () => {
		const cosmetics = pluginSource("titan-cosmetics");
		expect(body(cosmetics, "void Pyrovision_Apply(")).toMatch(
			/"pyroVision"|Pyrovision_Wanted/u
		);
		expect(cosmetics).toContain('"vision opt in flags"');
		expect(body(cosmetics, "public void Event_PlayerSpawn(")).toContain(
			"Pyrovision_Apply(client)"
		);
		expect(
			body(cosmetics, "public void TitanAPI_OnPlayerSectionUpdated(")
		).toContain("Pyrovision_Apply(client)");
	});

	test("stock broadcasts are suppressed and replaced (parity-game-broadcasts-lost)", () => {
		const server = pluginSource("titan-server");
		const init = body(server, "void GameEvents_Init(");
		for (const event of [
			"player_connect_client",
			"player_disconnect",
			"player_team",
			"server_cvar",
			"arena_match_maxstreak",
			"player_buyback",
			"player_used_powerup_bottle",
			"teamplay_teambalanced_player",
		]) {
			expect(init).toMatch(
				new RegExp(`HookEvent\\("${event}", \\w+, EventHookMode_Pre\\)`, "u")
			);
		}
		expect(body(server, "public Action Event_BuybackBroadcast(")).toContain(
			"bought back to life"
		);
		expect(body(server, "public Action Event_CanteenBroadcast(")).toContain(
			"Power Up Canteen"
		);
		expect(body(server, "public Action Event_AutoBalanceBroadcast(")).toContain(
			"for game balance"
		);
		expect(server.match(/BroadcastDisabled = true/gu)?.length).toBeGreaterThan(
			5
		);
		// Never block the event itself: titan-mvm / titan-law count canteen uses.
		for (const handler of [
			"Event_BuybackBroadcast",
			"Event_CanteenBroadcast",
			"Event_AutoBalanceBroadcast",
		]) {
			expect(body(server, `public Action ${handler}(`)).not.toContain(
				"Plugin_Handled"
			);
		}
	});
});

describe("supply chest looting is cancelled by damage (owner seq 2085)", () => {
	const supply = pluginSource("titan-supply");

	test("player_hurt cancels a supply chest search with a message", () => {
		expect(body(supply, "void Looting_Init(")).toContain(
			'HookEvent("player_hurt", Event_LootingHurt)'
		);
		const hurt = body(supply, "public void Event_LootingHurt(");
		expect(hurt).toContain('event.GetInt("damageamount") <= 0');
		expect(hurt).toContain("Looting_CancelsOnDamage(g_iLootKind[client])");
		expect(hurt).toContain("Looting_Release(client)");
		expect(hurt).toContain("took damage");
		// Only supply chests: the other loot kinds keep their old behaviour.
		expect(body(supply, "static bool Looting_CancelsOnDamage(")).toMatch(
			/return kind == LOOT_SUPPLYCHEST;\s*\}$/u
		);
	});

	test("the loot panel leaves the cancel notice on screen", () => {
		expect(body(supply, "public Action Timer_LootPanel(")).toContain(
			"GetEngineTime() < g_flLootCancelNotice[client]"
		);
		expect(body(supply, "void Looting_Reset(")).toContain(
			"g_flLootCancelNotice[client] = 0.0"
		);
	});
});
