// Three rules of titan-consumables: a field whose flag a round restart removed
// gives everyone their gravity and size back, the !c menu lets a dead
// player press the items that work while dead, and the Queue Cutter Disc uses
// the real command of the boss plugin. Source pins: there is no SourcePawn VM
// in CI.
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const DIR = join(
	import.meta.dir,
	"../../game/tf/addons/sourcemod/scripting/titan-consumables"
);
const read = (file: string) =>
	readFileSync(join(DIR, file), "utf8").replaceAll("\r\n", "\n");

/** A function of a plugin file, from its signature to the closing brace. */
function body(source: string, signature: string): string {
	const start = source.indexOf(signature);
	expect(start).toBeGreaterThan(-1);
	return source.slice(start, source.indexOf("\n}", start));
}

describe("a field whose flag is gone", () => {
	const aoe = read("aoe.sp");

	test("is undone like one that ended", () => {
		const tick = body(aoe, "public Action Timer_AoeTick(");
		const gone = tick.slice(
			tick.indexOf("if (flag == INVALID_ENT_REFERENCE)"),
			tick.indexOf("return Plugin_Stop;")
		);
		// The running timer is forgotten first: Aoe_Remove would close it.
		const forget = gone.indexOf("s_hTimer[owner][i] = null;");
		expect(forget).toBeGreaterThan(-1);
		expect(gone.indexOf("Aoe_Remove(owner, i);")).toBeGreaterThan(forget);
	});

	test("the end of a field gives size and gravity back", () => {
		const remove = body(aoe, "static void Aoe_Remove(");
		expect(remove).toContain("Aoe_GiantOffAll(owner);");
		expect(remove).toContain("Aoe_Gravity(target, i);");
	});
});

describe("the !c menu while dead", () => {
	const works = body(read("slots_rules.sp"), "bool Slots_WorksDead(");

	test("asks the list of items that work while dead", () => {
		expect(body(read("slots_menu.sp"), "void SlotsMenu_Show(")).toContain(
			"alive || Slots_WorksDead(g_sSlotFunction[client][i])"
		);
	});

	test("the list has the cash packs and the items the website gives", () => {
		for (const item of [
			'"Item_Reanimate"',
			"Slender_WorksDead(fn)",
			"CashPack_Size(fn) != -1",
			"Results_IsServerSide(fn)",
		]) {
			expect(works).toContain(item);
		}
		expect(body(read("results.sp"), "bool Results_IsServerSide(")).toContain(
			"TOURTICKET_FUNCTION"
		);
	});

	test("spells need a living player and are not in it", () => {
		expect(works).not.toContain("TitanSpell_Index");
	});
});

describe("Prop Hunt, where no round ever counts as running (#4748)", () => {
	test("items for the account need no round", () => {
		expect(body(read("slots_rules.sp"), "bool Slots_IgnoresRound(")).toContain(
			"Results_IsServerSide(fn)"
		);
	});

	test("the other items name the mode as the reason", () => {
		const gate = body(read("slots.sp"), "bool Slots_CheckUsable(");
		const reason = gate.indexOf("if (Gamemode_HasNoRounds())");
		expect(reason).toBeGreaterThan(gate.indexOf("!Gamemode_IsRoundActive()"));
		expect(reason).toBeLessThan(gate.indexOf('"round_not_running"'));
		const none = body(read("gamemode.sp"), "bool Gamemode_HasNoRounds(");
		for (const mode of ["NormalMode", "VSH", "FF2", "SF2"]) {
			expect(none).toContain(`!Gamemode_Is${mode}()`);
		}
	});
});

// The file itself: tests/test-titan-consumables-keep.sp.
describe("a restart of the server in the middle of a use", () => {
	const refund = read("results_refund.sp");

	test("both kinds of unfinished use are written down", () => {
		const keep = "Results_KeepWaiting(client, eventId, pending.func);";
		expect(read("slots_emit.sp")).toContain(keep);
		expect(read("nextdeath.sp")).toContain(keep);
		expect(body(refund, "void Results_Hold(")).toContain(
			"Results_Keep(client, eventId, fn);"
		);
		const waiting = body(refund, "void Results_KeepWaiting(");
		expect(waiting).toContain("!Results_IsServerSide(fn)");
	});

	test("the player gets it back when loaded, and a late answer runs no effect", () => {
		const main = read("../titan-consumables.sp");
		expect(body(main, "public void TitanAPI_OnPlayerLoaded(")).toContain(
			"Results_RefundLeft(client);"
		);
		expect(body(refund, "void Results_RefundLeft(")).toContain(
			"pending.state = CONSUME_REFUNDING;"
		);
		const answer = body(read("results.sp"), "void Results_OnConsume(");
		const left = answer.indexOf("if (!known && Keep_IsLeft(eventId))");
		expect(left).toBeGreaterThan(-1);
		expect(left).toBeLessThan(answer.indexOf("Keep_OnAnswer("));
	});

	test("the website's yes leaves a use in the file whose effect is still to come", () => {
		const answer = body(read("results.sp"), "void Results_OnConsume(");
		expect(answer).toContain(
			"Keep_OnAnswer(eventId, known && pending.state == CONSUME_APPLIED, applied);"
		);
		expect(answer).not.toContain("Keep_Drop(");
	});

	test("what happened, or ended with the player's own leave, is not given back", () => {
		for (const end of [
			"public Action Timer_HeldHappened(",
			"static void Results_RefundHeld(",
			"void Results_Undelivered(",
		]) {
			expect(body(refund, end)).toContain("Keep_Drop(");
		}
	});
});

describe("a restart while an item waits for a line, a respawn or the next round (#5015)", () => {
	const drops = "Keep_Drop(";

	test("each of these uses is written down when it starts", () => {
		for (const [file, start] of [
			["reanimate.sp", "bool Reanimate_Apply("],
			["megaphone.sp", "bool Megaphone_Apply("],
			["designer.sp", "bool Designer_Apply("],
			["bridge.sp", "void Bridge_WatchNextRound("],
		] as const) {
			expect(body(read(file), start)).toContain(
				"Results_Keep(client, eventId, "
			);
		}
	});

	test("one that happened, or whose user left, is not given back", () => {
		for (const [file, end] of [
			["reanimate.sp", "public Action Timer_Reanimate("],
			["reanimate.sp", "void Reanimate_OnLeaving("],
			["megaphone.sp", "static void Megaphone_Show("],
			["megaphone.sp", "public void Frame_MegaphoneEmpty("],
			["designer.sp", "public void Designer_OnInput("],
			["bridge.sp", "static void Bridge_SettleNextRound("],
		] as const) {
			expect(body(read(file), end)).toContain(drops);
		}
		const bridge = read("bridge.sp");
		for (const end of [
			"public void Bridge_OnNextRoundChanged(",
			"void Bridge_OnLeaving(",
		]) {
			expect(body(bridge, end)).toContain("Bridge_SettleNextRound(i);");
		}
	});

	test("a reload of the plugin gives the item back or the round, not both", () => {
		const end = body(read("bridge.sp"), "void Bridge_OnPluginEnd(");
		const forget = end.indexOf("s_iNextRoundUser[i] = 0;");
		expect(forget).toBeGreaterThan(-1);
		expect(forget).toBeLessThan(end.indexOf(".RestoreDefault();"));
		expect(end).not.toContain(drops);
		expect(
			body(read("partyitems.sp"), "void PartyItems_OnPluginEnd(")
		).toContain("Bridge_OnPluginEnd();");
	});
});

describe("a Reanimator counts for contracts (#5180)", () => {
	const timer = body(read("reanimate.sp"), "public Action Timer_Reanimate(");

	test("once, for who used it, read before it is forgotten", () => {
		const user = timer.indexOf("int user = s_iReanimateUser[client];");
		expect(user).toBeGreaterThan(-1);
		expect(timer.indexOf("s_iReanimateUser[client] = 0;")).toBeGreaterThan(
			user
		);
		expect(timer.match(/Cons_LawProgress\(.*\);/gu)).toEqual([
			"Cons_LawProgress(user, LAW_REANIMATE);",
		]);
	});

	test("only after the target is back", () => {
		expect(timer.indexOf("Cons_LawProgress(")).toBeGreaterThan(
			timer.indexOf("TF2_RespawnPlayer(client);")
		);
	});
});

describe("the Queue Cutter Disc", () => {
	test("uses the commands the boss plugins register", () => {
		const command = body(read("bridge.sp"), "bool Bridge_Command(");
		expect(command).toContain('"ff2_addpoints"');
		// "hale_addpoints" does not exist, so the disc never worked on Deathrun.
		expect(command).toContain('"sm_hale_addpoints"');
		expect(command).not.toContain('"hale_addpoints"');
	});
});
