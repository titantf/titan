// The aim text in a Slender "Single Player" round (#3723), the Escape Ticket of the last
// player (#3724), a Legend's weapon after a won wave (#3725), the loot credit of a
// player who comes back (#3726), an egg's Legend without an escort (#3727), one place per
// bounty claim (#3728) the nuke countdown of a new Legend (#3729) and an escort without the bomb (#4049). Source pins: there is no SourcePawn VM in CI.
import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const DIR = join(import.meta.dir, "../../game/tf/addons/sourcemod/scripting");
const read = (path: string) =>
	readFileSync(join(DIR, path), "utf8").replaceAll("\r\n", "\n");

/** The body of the function that starts with `head`. */
function body(path: string, head: string): string {
	const source = read(path);
	const start = source.indexOf(head);
	expect(start).toBeGreaterThan(-1);
	return source.slice(start, source.indexOf("\n}\n", start));
}

test("the aim text leaves out who the viewer cannot see", () => {
	expect(read("titan-hud.sp")).toContain("TitanSlender_MarkOptional();");
	const source = body("titan-hud/target.sp", "public Action Timer_TargetHud(");
	const guard = source.indexOf("Target_Unseen(alone, client, aimed)");
	expect(guard).toBeGreaterThan(-1);
	expect(guard).toBeLessThan(source.indexOf("Target_Draw("));
});

test("the last player keeps an Escape Ticket on a map without an exit", () => {
	expect(
		body("titan-consumables/slender.sp", "bool Slender_CheckTicket(")
	).toContain("Slender_EscapeLoses(TitanSlender_MapGoals(pages)");
	expect(
		body("titan-missions/slender.sp", "bool SlenderGoal_FitsMap(")
	).toContain("TitanSlender_MapGoals(pages)");
});

test("a won wave or mission leaves a Legend's weapon on the ground", () => {
	const path = "titan-legends/weapon-drop.sp";
	expect(read(path)).toContain('"mvm_wave_complete", WeaponDrop_OnWaveWon');
	expect(read(path)).toContain('"mvm_wave_failed", WeaponDrop_OnRoundEnd');
	expect(body(path, "public void WeaponDrop_OnWaveWon(")).not.toContain(
		"WeaponDrop_ClearAll"
	);
});

test("the damage on a Legend waits for a player who left", () => {
	const left = body("titan-legends/fight.sp", "void Fight_OnDisconnect(");
	const kept = left.indexOf("FightLog_KeepYours(client)");
	expect(kept).toBeGreaterThan(-1);
	expect(kept).toBeLessThan(left.indexOf("FightLog_ClearYours(client)"));
	expect(
		body("titan-legends.sp", "public void OnClientPostAdminCheck(")
	).toContain("FightLog_GiveBack(client)");
	expect(body("titan-legends/fight-log.sp", "void FightLog_Start(")).toContain(
		"delete s_Left[slot]"
	);
});

test("a Legend from an egg gets no escort", () => {
	const tick = body("titan-legends/escort.sp", "static void Escort_Tick(");
	const guard = tick.indexOf("!Legends_ReportsPool(slot)");
	expect(guard).toBeGreaterThan(-1);
	expect(guard).toBeLessThan(tick.indexOf("Escort_Alive("));
});

test("a Legend's escort cannot pick up the bomb", () => {
	const spawn = body("titan-legends/escort.sp", "static void Escort_Spawn(");
	const cleared = spawn.indexOf("TF2Attrib_RemoveAll(bot)");
	const blocked = spawn.indexOf("TF2Attrib_SetByDefIndex(bot, 400, 1.0)");
	expect(cleared).toBeGreaterThan(-1);
	expect(blocked).toBeGreaterThan(cleared);
	expect(
		body("titan-legends/escort.sp", "static void Escort_Release(")
	).toContain("TF2Attrib_RemoveAll(bot)");
});

test("a bounty claim finds its own victim", () => {
	const path = "titan-bounty/claim.sp";
	expect(body(path, "public void Event_PlayerDeath(")).toContain(
		"s_ClaimEvent[victim], sizeof(s_ClaimEvent[])"
	);
	expect(body(path, "void Claim_OnResult(")).toContain(
		"Claim_VictimOf(eventId)"
	);
});

test("a new Legend starts without a nuke countdown", () => {
	expect(body("titan-legends/signature.sp", "void Signature_Start(")).toContain(
		"Sig_ResetNukes(slot)"
	);
});
