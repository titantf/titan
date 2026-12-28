import { expect, test } from "bun:test";

import type { Mission } from "./mission";
import { templateBot } from "./robot-picks";
import { faceOf, robotLabel } from "./robots";

test("shows the bat Scout, the fast bow and the Chief's bombs as TF2 does", () => {
	const iconOf = (name: string) => faceOf(templateBot(name)).icon;
	expect(iconOf("T_TFBot_Scout_Melee")).toBe("scout_bat");
	expect(iconOf("T_TFBot_Sniper_Huntsman_Spammer")).toBe("sniper_bow_multi");
	expect(iconOf("T_TFBot_Chief_Demo_Atomic")).toBe("demo_bomber");
});

test("a robot is a giant when its template makes it one", () => {
	const isGiant = (name: string, templates: Mission["templates"] = []) =>
		faceOf(templateBot(name), templates).giant;
	// Valve's two giants without the word in their name.
	expect(isGiant("T_TFBot_Heavyweapons_Heater")).toBe(true);
	expect(isGiant("T_TFBot_Soldier_BurstFire")).toBe(true);
	expect(robotLabel(templateBot("T_TFBot_Heavyweapons_Heater"))).toBe(
		"Giant Heavy: Heater"
	);
	expect(isGiant("T_TFBot_Heavyweapons_Shotgun")).toBe(false);
	expect(isGiant("T_TFBot_SentryBuster")).toBe(false);
	const template = (key: string, name: string, value: string) => ({
		key,
		value: [{ key: name, value }],
	});
	const own = [
		template("T_Boss", "Attributes", "MiniBoss"),
		template("T_Big", "Scale", "1.75"),
		template("T_Gauntlet", "Scale", "1.5"),
		template("T_Made", "Template", "T_Boss"),
		template("T_Heater", "Template", "T_TFBot_Heavyweapons_Heater"),
		template("T_Loop", "Template", "T_Loop"),
	];
	expect(own.map(({ key }) => isGiant(key, own))).toEqual([
		true,
		true,
		false,
		true,
		true,
		false,
	]);
	// The mission's own template of a stock name counts, not Valve's.
	expect(
		isGiant("T_TFBot_Heavyweapons_Heater", [
			template("T_TFBot_Heavyweapons_Heater", "Class", "Heavyweapons"),
		])
	).toBe(false);
});
