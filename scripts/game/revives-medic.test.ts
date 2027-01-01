// A revive that a Medic's beam finishes pays the Medic and whoever stands at
// the marker, and Hardcore leaves the downed Medic of a team contract its
// marker. Source pins; the revive itself runs in game/tests/revives.sh.
// `bun run game:test`.
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const SCRIPTING = join(
	import.meta.dir,
	"..",
	"..",
	"game",
	"tf",
	"addons",
	"sourcemod",
	"scripting"
);
const read = (rel: string) =>
	readFileSync(join(SCRIPTING, rel), "utf8").replaceAll("\r\n", "\n");

/** The body of the first function whose head holds `head`. */
const body = (source: string, head: string) => {
	const at = source.indexOf(head);
	expect(at).toBeGreaterThan(-1);
	return source.slice(at, source.indexOf("\n}\n", at));
};

const main = read("titan-revives.sp");
const tick = read("titan-revives/tick.sp");
const respawn = read("titan-mvm/mods-respawn.sp");

const MARKER_NAME = /#define REVIVE_MARKER_NAME ("\w+")/;

describe("a Medic's beam finishes a revive", () => {
	test("it is looked at before the marker of the player goes", () => {
		const spawn = body(main, "void Event_ReviveSpawn(");
		const paid = spawn.indexOf("Tick_MedicRevive(client)");
		expect(paid).toBeGreaterThan(-1);
		expect(paid).toBeLessThan(spawn.indexOf("Markers_RemoveOwned(client)"));
	});

	test("the plugin's own heal is not paid a second time", () => {
		expect(body(tick, "bool Tick_Native(")).toContain(
			"s_bTickHeals = true;\n\t\tbool healed = Native_AddHealth(marker, helper, heal);\n\t\ts_bTickHeals = false;"
		);
		expect(body(tick, "void Tick_MedicRevive(")).toContain("!s_bTickHeals");
	});

	test("TF2's event for the Medic is not sent again", () => {
		expect(body(tick, "void Tick_MedicRevive(")).toContain(
			"if (paid[index] != medic)"
		);
	});
});

describe("a player who killed themselves (#6411)", () => {
	const death = body(main, "void Event_ReviveDeath(");

	test("every death says whether it was their own doing, also while revives are off", () => {
		const noted = death.indexOf(
			"g_bSelfKill[GetClientOfUserId(userid)] = self;"
		);
		expect(noted).toBeGreaterThan(-1);
		expect(noted).toBeLessThan(death.indexOf("!g_bActive"));
	});

	test("TF2's marker goes after the kill command only", () => {
		expect(death).toContain(
			'if (event.GetInt("customkill") == TF_CUSTOM_SUICIDE)'
		);
		const remove = body(main, "Action Timer_RemoveSelfKillMarker(");
		expect(remove).toContain(
			"Markers_Owner(marker) == client && !Markers_IsOwn(marker)"
		);
	});

	test("no XP and no extra revive event", () => {
		expect(body(tick, "void Tick_CompleteEvent(")).toContain(
			"if (g_bSelfKill[owner])"
		);
		expect(body(tick, "void Tick_Reward(")).toContain(
			"bool xp = !g_bSelfKill[owner]"
		);
	});
});

describe("deaths that are none, or another one", () => {
	test("Phoenix only brings a player back from the death it was for (#6410)", () => {
		const perks = read("titan-mvm/perks-effects.sp");
		expect(body(perks, "void Event_PerksSpawn(")).toContain(
			"g_fPerksRiseAt[client] = 0.0;"
		);
		const rise = body(perks, "Action Timer_PerksRise(");
		const check = rise.indexOf("g_fPerksRiseAt[client] == 0.0");
		expect(check).toBeGreaterThan(-1);
		expect(check).toBeLessThan(rise.indexOf("TF2_RespawnPlayer(client)"));
	});

	test("a Dead Ringer feign keeps the Machine Attacks intel (#6412)", () => {
		const intel = body(read("titan-mvm/ma-intel.sp"), "void MaIntel_OnDeath(");
		const feign = intel.indexOf("TF_DEATHFLAG_DEADRINGER");
		expect(feign).toBeGreaterThan(-1);
		expect(feign).toBeLessThan(intel.indexOf("MaIntel_Drop(client)"));
	});
});

describe("Hardcore and the revive the Medic team contract", () => {
	test("both places that remove markers spare the contract's Medic", () => {
		for (const head of [
			"void Mods_KillMarkers()",
			"void Frame_ModsKillMarker(",
		]) {
			expect(body(respawn, head)).toContain("!Mods_IsContractMarker(marker)");
		}
	});

	test("titan-mvm knows the marker by the name titan-revives gives it", () => {
		const name = main.match(MARKER_NAME)?.[1];
		expect(name).toBeDefined();
		expect(respawn).toContain(`#define MODS_REVIVE_MARKER ${name}`);
	});
});

describe("No Respawns and the last defender", () => {
	const mods = read("titan-mvm/mods.sp");

	test("the defenders are counted when one leaves RED", () => {
		expect(body(mods, "void Mods_Init()")).toContain(
			'HookEvent("player_team", Event_ModsTeam);'
		);
		const team = body(mods, "void Event_ModsTeam(");
		expect(team).toContain('event.GetInt("oldteam")');
		expect(team).toContain("Mods_CheckWipeSoon();");
	});
});
