// The robots of Mythic and Exotic weapons with random stats (#2929): one that
// gives something for every weapon that can be rolled, of its class, saved as
// the game reads it.
import { describe, expect, test } from "bun:test";
import { RANDOM_WEAPON_DEFAULTS } from "@hype/contracts/random-weapons";
import { KeptWeaponRobot } from "@hype/game-contract";

import { heldStats } from "../weapon-held";
import { WEAPON_POOL } from "./pool";
import { drawRobot, ROBOT_NAMES, robotsFor } from "./robots";
import { rollRandomWeapon } from "./roll";

const TIERS = ["mythic", "exotic"] as const;
const HEAVY = 6;
const ONLY_LOOK = /^(Robot:|You look like)/;

/** What a weapon with this robot gives its holder, without the name and the look. */
const given = (
	weapon: { classType: number; slot: number },
	tier: (typeof TIERS)[number],
	robot: KeptWeaponRobot
) =>
	heldStats({ attrs: [], classType: weapon.classType, robot, tier })
		.map(({ text }) => text)
		.filter((text) => !ONLY_LOOK.test(text));

describe("the robots", () => {
	for (const tier of TIERS) {
		test(`every weapon of the roller has one to be ${tier}, and each gives something`, () => {
			for (const weapon of WEAPON_POOL) {
				const fits = robotsFor(weapon, tier);
				expect([weapon.name, fits.length > 0]).toEqual([weapon.name, true]);
				for (const robot of fits) {
					const gives = given(weapon, tier, robot).length > 0;
					expect([weapon.name, robot.name, gives]).toEqual([
						weapon.name,
						robot.name,
						true,
					]);
				}
			}
		});
	}

	test("each can come with an Exotic, and is saved as the game reads it", () => {
		const names = new Set<string>();
		for (const weapon of WEAPON_POOL) {
			for (const robot of robotsFor(weapon, "exotic")) {
				names.add(robot.name);
				expect(KeptWeaponRobot.parse(robot)).toEqual(robot);
				expect(robot.health).toBeLessThanOrEqual(5000);
			}
		}
		expect([...names].sort()).toEqual([...ROBOT_NAMES].sort());
	});

	test("a giant has the giant's model where TF2 has one", () => {
		const model = (classType: number, slot: number, name: string) =>
			robotsFor({ classType, slot }, "exotic").find(
				(robot) => robot.name === name
			)?.model;
		expect(model(HEAVY, 2, "Heavy Mittens")).toBe(
			"models/bots/heavy/bot_heavy.mdl"
		);
		expect(model(HEAVY, 0, "Giant Heavy")).toBe(
			"models/bots/heavy_boss/bot_heavy_boss.mdl"
		);
		expect(model(5, 0, "Giant Medic")).toBe("models/bots/medic/bot_medic.mdl");
	});
});

describe("drawRobot", () => {
	test("a Base weapon has none", () => {
		expect(drawRobot({ classType: HEAVY, slot: 0 }, "base")).toBeUndefined();
	});

	test("draws every robot of the tier", () => {
		for (const tier of TIERS) {
			const weapon = { classType: HEAVY, slot: 2 };
			const fits = robotsFor(weapon, tier);
			expect(fits.map((_, at) => drawRobot(weapon, tier, () => at))).toEqual(
				fits
			);
		}
	});

	test("a Mythic is not one that only has health and size", () => {
		const names = (tier: (typeof TIERS)[number]) =>
			robotsFor({ classType: HEAVY, slot: 2 }, tier).map(({ name }) => name);
		expect(names("exotic")).toContain("Steel Gauntlet");
		expect(names("mythic")).not.toContain("Steel Gauntlet");
	});

	test("a weapon no robot fits rolls as Base", () => {
		const [weapon] = WEAPON_POOL;
		if (!weapon) {
			throw new Error("no weapon in the pool");
		}
		const rolled = rollRandomWeapon({
			settings: RANDOM_WEAPON_DEFAULTS,
			source: "find",
			tiers: { base: 0, exotic: 1, mythic: 0 },
			weapon: { ...weapon, slot: 9 },
		});
		expect(rolled.tier).toBe("base");
		expect(rolled.robot).toBeUndefined();
	});
});
