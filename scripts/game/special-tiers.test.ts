// What the tier of a charged robot (Overclocked, Australium, Cursed) does with health, speed and size
// next to a mission, a legend or staff that change the same robot. The rules themselves are in
// tests/test-titan-mvm-charge.sp; this reads that the plugins use them. `bun run game:test`.
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const SCRIPTING = join(
	import.meta.dir,
	"..",
	"..",
	"game/tf/addons/sourcemod/scripting"
);
const read = (path: string): string =>
	readFileSync(join(SCRIPTING, path), "utf8").replaceAll("\r\n", "\n");
/** A function from its first line to the brace that closes it. */
const body = (source: string, start: string): string => {
	const from = source.indexOf(start);
	expect(from).toBeGreaterThan(-1);
	return source.slice(from, source.indexOf("\n}\n", from));
};

const charge = read("titan-mvm/charge.sp");
const boost = read("titan-mvm/charge-boost.sp");

describe("the values of charged robots", () => {
	test("a Kritzkrieg legend heals robots up to the max health of the game (#3372)", () => {
		const tick = body(
			read("titan-legends/powers.sp"),
			"static void Powers_KritzTick("
		);
		expect(tick).toContain("int maxHealth = HitGuard_MaxHealth(robot);");
		expect(tick).not.toContain("m_iMaxHealth");
	});

	test("speed, fire rate and size come back when the mission changes a living robot (#3373)", () => {
		const tick = body(charge, "public Action Timer_ChargeTick(");
		expect(tick).toContain("Charge_Boost(client, g_iChargeTier[client]);");
		expect(tick).toContain("Charge_KeepSize(client);");
		expect(tick.indexOf("Charge_IsExempt(client)")).toBeLessThan(
			tick.indexOf("Charge_Boost(")
		);
	});

	test("a legend keeps its own speed and size (#3374)", () => {
		expect(body(charge, "void Charge_Clear(")).toContain(
			"Charge_Ungrow(client);"
		);
		expect(body(boost, "void Charge_Ungrow(")).toContain(
			"!Charge_IsLegendName(title) && Charge_IsStill("
		);
		// Both the speed and the fire rate are looked at first.
		const checks = body(boost, "void Charge_Unboost(").split("Charge_IsStill(");
		expect(checks.length).toBe(3);
	});

	test("only the last sm_specialrobot for a robot counts (#3375)", () => {
		const special = read("titan-mvm/special.sp");
		expect(body(special, "void Special_Give(")).toContain(
			"pack.WriteCell(++g_iSpecialGive[robot]);"
		);
		expect(body(special, "public Action Timer_SpecialGive(")).toContain(
			"pack.ReadCell() != g_iSpecialGive[robot]"
		);
	});

	test("an overheal is no max health (#3377)", () => {
		expect(body(charge, "static int Charge_BaseMaxHealth(")).toContain(
			"Charge_BaseHealth(GetClientHealth(client), most, Visitor_Arriving())"
		);
	});
});
