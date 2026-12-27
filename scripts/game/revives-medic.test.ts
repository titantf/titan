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
