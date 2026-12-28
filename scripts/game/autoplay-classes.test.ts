// AFK autoplay (#1417): what the bot does as Soldier, Medic, Sniper and Spy,
// when it finds no way, what it may not use up or keep, and a player who is
// still AFK after a map change. Source pins; the modes are in
// autoplay-modes.test.ts. `bun run game:test`.
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";

import { ROOT } from "./plugin-deps";

const SCRIPTING = join(ROOT, "game/tf/addons/sourcemod/scripting");
const read = (rel: string) =>
	readFileSync(join(SCRIPTING, rel), "utf8").replaceAll("\r\n", "\n");

/** The function that starts with `head`, up to its closing brace. */
function body(source: string, head: string): string {
	const start = source.indexOf(head);
	expect(start).toBeGreaterThan(-1);
	return source.slice(start, source.indexOf("\n}\n", start) + 2);
}

const plugin = read("titan-autoplay.sp");
const classes = read("titan-autoplay/class.sp");
const drive = read("titan-autoplay/drive.sp");
const weapons = read("titan-autoplay/weapons.sp");

describe("AFK autoplay, the classes (#1417)", () => {
	test("nobody fights with a banner, a parachute, food or the Wrangler", () => {
		const usable = body(weapons, "int Class_Usable(");
		expect(usable).toContain("Class_Fights(weapon)");
		for (const name of [
			"buff_item",
			"parachute",
			"lunchbox",
			"laser_pointer",
			"rocketpack",
		]) {
			expect(body(weapons, "static bool Class_Fights(")).toContain(`"${name}"`);
		}
	});

	test("Soldier lets go of the Beggar's Bazooka before it is full", () => {
		expect(weapons).toContain("#define ITEM_BEGGARS 730");
		expect(weapons).toContain("#define BEGGARS_LOAD 2");
		const fight = body(classes, "static void Class_Fight(");
		const beggars = fight.indexOf("== ITEM_BEGGARS)");
		expect(beggars).toBeGreaterThan(-1);
		expect(beggars).toBeLessThan(
			fight.indexOf("\tact.fire = IN_ATTACK;\n\tif")
		);
	});

	test("Sniper lets go of The Classic to shoot", () => {
		const fight = body(classes, "static void Class_Fight(");
		const classic = fight.indexOf('"sniperrifle_classic"');
		expect(classic).toBeGreaterThan(-1);
		expect(classic).toBeLessThan(fight.indexOf('"sniperrifle")'));
	});

	test("Medic lets go of the old patient, and does not wait for one in the spawn room", () => {
		expect(classes).toContain("healed > 0 && healed != patient");
		expect(
			body(read("titan-autoplay/sense.sp"), "int Sense_Patient(")
		).toContain("(TitanAfk_Is(i) && !g_bPlaying[i])");
	});

	test("Spy can take out the sapper, only for a building without one", () => {
		// TF2 finds the builder only by the object it builds.
		expect(drive).toContain("subtype = Class_Subtype(weapon);");
		expect(plugin).toContain("angles, weapon, subtype, mouse);");
		expect(classes).toContain("Class_CanSap(enemy)");
		expect(classes).toContain("dist < 75.0 && !sapping");
		const sap = body(weapons, "bool Class_CanSap(");
		expect(sap).toContain('StrContains(classname, "obj_") == 0');
		expect(sap).toContain('"m_bHasSapper") == 0');
	});

	test("no way to the goal means another goal", () => {
		const step = body(drive, "static bool Drive_Step(");
		expect(step).toContain("if (g_Route[client].fails >= 2)");
		expect(step).toContain("Goal_Shun(client);");
		const goal = body(classes, "bool Class_Goal(");
		expect(goal.split("Goal_Allowed(client, Goal_Class)")).toHaveLength(3);
	});
});

describe("AFK autoplay, the player (#1417)", () => {
	test("the log says when a bot stays in one place away from its goal", () => {
		expect(drive).toContain("#define STAY_SECONDS 15.0");
		const stay = body(drive, "static void Drive_Stay(");
		expect(stay).toContain("dist <= g_Goal[client].radius + 40.0");
		expect(stay).toContain('GameRules_GetProp("m_bInSetup")');
		expect(stay).toContain('LogMessage("autoplay stays %L class=%d');
		// Before the measurement moves on: a gap in it means the player was dead.
		const unstick = body(drive, "static void Drive_Unstick(");
		expect(unstick.indexOf("Drive_Stay(client, origin, now);")).toBeLessThan(
			unstick.indexOf("g_Walk[client].checkAt = now + 0.5;")
		);
	});

	test("somebody still AFK after a map change is marked when the bot starts", () => {
		const start = body(
			read("titan-players/idle.sp"),
			"public void Titan_OnAutoplayStart("
		);
		expect(start).toContain("if (!g_bIdle[client])");
		expect(start).toContain("Idle_SetAway(client);");
	});

	test("the log says how long nobody touched anything", () => {
		expect(plugin).toContain("ago idle=%.0fs");
		const keys = body(plugin, "public void OnPlayerRunCmdPre(");
		expect(keys.indexOf("s_flTouchAt[client] = GetEngineTime();")).toBeLessThan(
			keys.indexOf("s_flAwayAt[client] == 0.0")
		);
		expect(keys).toContain("s_flTouchAt[client] = GetEngineTime();");
	});

	test("the bot keeps no robot head and uses up nothing of the player", () => {
		const guard = "TitanAutoplay_Is(client)";
		expect(
			body(read("titan-mvm/heads.sp"), "static int Heads_Taker(")
		).toContain(guard);
		expect(
			body(read("titan-robotweapons/wear.sp"), "static void Wear_Item(")
		).toContain(guard);
		const death = read("titan-consumables/nextdeath.sp");
		expect(death).toContain("#include <titan/autoplay>");
		expect(body(death, "void NextDeath_OnDeath(")).toContain(guard);
		const ticket = read("titan-consumables/tourticket.sp");
		expect(ticket).toContain("#include <titan/autoplay>");
		const won = body(ticket, "public void TourTicket_OnMissionComplete(");
		expect(won).toContain(guard);
		expect(won.indexOf(guard)).toBeLessThan(
			won.indexOf("TourTicket_Redeem(client);")
		);
	});
});
