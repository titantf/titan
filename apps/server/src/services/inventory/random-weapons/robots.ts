// The robots a Mythic or Exotic weapon with random stats can come with (#2929),
// as one that dropped in MvM comes with the robot that carried it: its own
// attributes, health, size and look. Most are TF2's own MvM robots, from its
// templates (robot_standard.pop and robot_giant.pop). Those have too few for
// Sniper, Spy and Engineer, so these also have robots from missions that run on
// our servers: the line above such a robot names its mission. Not here: a robot
// that only looks different (the plain Scout), the bosses with their own wave
// (the chiefs) and the Sentry Buster.
//
// One line per robot: name | class (TFClassType) | slots its weapon can be in |
// full health | size | attributes as id=value.
// Pure: no database, and the random numbers can be passed in.
import type { RandomWeaponTier } from "@hype/contracts/random-weapons";
import { randomInt } from "@hype/db/lib/fair";
import type { KeptWeaponRobot } from "@hype/game-contract";

import { givesBody, givesStats } from "../weapon-held";
import type { PoolWeapon } from "./pool";

const ROBOTS = `
Shortstop Scout | 1 | 0 1 2 | 650 | 1.4 | 107=1.25
Giant Scout | 1 | 0 | 1600 | 1.75 | 252=0.7 329=0.7 330=5
Super Scout | 1 | 2 | 1200 | 1.75 | 107=2 252=0.7 329=0.7 330=5
Force-a-Nature Super Scout | 1 | 0 1 2 | 1200 | 1.75 | 107=1.1 252=0.7 329=0.7 330=5
Giant Jumping Sandman | 1 | 2 | 1200 | 1.75 | 252=0.7 326=2 329=0.7 330=5
Major League Scout | 1 | 2 | 1600 | 1.75 | 252=0.7 329=0.7 330=5
Armored Sandman Scout | 1 | 2 | 3000 | 1.75 | 54=0.75 252=0.7 329=0.7 330=5
Bowman Rapid Fire | 2 | 0 1 2 | 1200 | 1.5 | 107=0.85
// mvm_cliffside_b6_adv_red_canyon_tragedy
Giant Sniper | 2 | 0 | 3000 | 1.75 | 107=0.5 252=0.5 329=0.5 330=4
// mvm_area_52_rc3_adv_australian_christmas
Giant Rapid Fire Bowman | 2 | 0 | 3000 | 1.75 | 107=0.5 252=0.6 329=0.6 330=5
// mvm_doppler_b14_adv_delta_drop
Sniper Enforcer | 2 | 0 | 200 | 1 | 107=2.5
// mvm_cyberia_rc6a_adv_silver_snow
Giant SMG Sniper | 2 | 1 | 3000 | 1.75 | 107=0.5 252=0.5 329=0.5 330=4
// mvm_derelict_rc4_int_spade_segregation
Giant Carbine Sniper | 2 | 1 | 3000 | 1.75 | 107=0.6 252=0.65 329=0.65 330=5
// mvm_wizardry_adv_mechanical_magic
Bushwacka Sniper | 2 | 2 | 125 | 1 | 6=0.8 107=1.25
// mvm_steep_rc3a_adv_mountainous_malware
Sprinting Jackaroo | 2 | 2 | 1000 | 1.5 | 107=1.5 329=0.01 405=0.01
Extended Buff Soldier | 3 | 0 1 2 | 200 | 1 | 319=9
Extended Conch Soldier | 3 | 0 1 2 | 200 | 1 | 319=9
Extended Backup Soldier | 3 | 0 1 2 | 200 | 1 | 319=9
Giant Soldier | 3 | 0 1 2 | 3800 | 1.75 | 107=0.5 252=0.4 329=0.4 330=3
Giant Charged Soldier | 3 | 0 | 3800 | 1.75 | 107=0.5 252=0.4 329=0.4 330=3
Giant Rapid Fire Soldier | 3 | 0 | 3800 | 1.75 | 103=0.65 107=0.5 252=0.4 329=0.4 330=3
Giant Burst Fire Soldier | 3 | 0 | 4200 | 1.75 | 103=0.9 107=0.5 252=0.4 329=0.4 330=3
Giant Buff Banner Soldier | 3 | 0 1 | 3800 | 1.75 | 107=0.5 252=0.4 319=9 329=0.4 330=3
Giant Concheror Soldier | 3 | 0 1 | 3800 | 1.75 | 107=0.5 252=0.4 319=9 329=0.4 330=3
Giant Battalion Soldier | 3 | 0 1 | 3800 | 1.75 | 107=0.5 252=0.4 319=9 329=0.4 330=3
Giant Black Box Soldier | 3 | 0 | 4200 | 1.75 | 103=0.9 107=0.5 252=0.4 329=0.4 330=3
Giant Blast Soldier | 3 | 0 | 3800 | 1.75 | 107=0.5 252=0.4 329=0.4 330=3 405=0.1
Colonel Barrage | 3 | 0 | 4000 | 1.75 | 2=1.5 57=40 103=0.4 107=0.5 252=0.4 329=0.4 330=3 405=0.1
Samurai Demo | 4 | 2 | 650 | 1.3 | 2=1.5 202=2 249=7 326=2.3
Giant Rapid Fire Demoman | 4 | 0 1 | 3300 | 1.75 | 107=0.5 252=0.5 329=0.5 330=4
Giant Burst Fire Demo | 4 | 0 | 3300 | 1.75 | 107=0.5 252=0.4 329=0.4 330=4
Giant Demoknight | 4 | 2 | 3300 | 1.75 | 107=0.5 252=0.5 329=0.5 330=4
Uber Medic | 5 | 0 1 2 | 150 | 1 | 8=5
Quick-Fix Medic | 5 | 0 1 2 | 150 | 1 | 8=10
Giant Medic | 5 | 0 1 2 | 4500 | 1.75 | 8=200 107=0.5 252=0.6 329=0.6
Steel Gauntlet | 6 | 2 | 900 | 1.5 | -
Steel Gauntlet Pusher | 6 | 2 | 900 | 1.5 | -
Heavy Mittens | 6 | 2 | 60 | 1 | 107=1.3
Giant Heavy | 6 | 0 | 5000 | 1.75 | 107=0.5 252=0.3 329=0.3 330=2
Giant Deflector Heavy | 6 | 0 | 5000 | 1.75 | 107=0.5 252=0.3 329=0.3 330=2
Giant Shotgun Heavy | 6 | 1 | 5000 | 1.75 | 107=0.7 252=0.3 323=1 329=0.3 330=2
Super Heavyweight Champ | 6 | 2 | 5000 | 1.75 | 107=0.5 252=0.3 329=0.3 330=2
Giant Pyro | 7 | 0 2 | 3000 | 1.75 | 107=0.5 252=0.6 329=0.6 330=6
Giant Flare Pyro | 7 | 1 | 3000 | 1.75 | 107=0.5 252=0.6 329=0.6 330=6
Giant Airblast Pyro | 7 | 0 | 3000 | 1.75 | 107=0.5 252=0.6 329=0.6 330=6
// mvm_akure_rc1a_int_algorithm_adversity
Giant Crit-on-Kill Spy | 8 | 1 | 3000 | 1.75 | 107=0.5 252=0.6 329=0.6 330=6
// mvm_casino_city_b8_adv_cashgrab_chaos
Big Poker Police | 8 | 1 | 2000 | 1.75 | 107=0.5 252=0.3 329=0.15 330=2
// mvm_30wave_of_the_dead_nor_default
Ninja Spy | 8 | 2 | 125 | 1 | 107=2
// mvm_sequoia_rc4_int_tf2wood
inconspicuous secret agent | 8 | 1 2 | 200 | 1.5 | 107=1.1
Engineer | 9 | 0 1 2 | 500 | 1 | -
// mvm_akure_rc1a_int_algorithm_adversity
Giant Battle Engineer | 9 | 0 | 3300 | 1.75 | 107=0.5 252=0.5 329=0.5 330=3
Giant Engineer | 9 | 0 1 2 | 5000 | 1.75 | 107=0.77 252=0.2 329=0.2 330=4
// mvm_transmission_int_something_on_the_air
Giant Shotgun Engineer | 9 | 0 | 3300 | 1.75 | 107=0.5 252=0.3 329=0.3 330=2
// mvm_nox_b3_adv_advanced1
Quick Engineer | 9 | 0 1 2 | 275 | 1 | 107=1.25
// mvm_shiverpeak_rc4c_exp_glacial_crash
Fortress Constructor | 9 | 2 | 600 | 1.25 | 57=50
`;

/** TF2's name of each class in its robot models. */
const MODEL_NAMES: Readonly<Record<number, string>> = {
	1: "scout",
	2: "sniper",
	3: "soldier",
	4: "demo",
	5: "medic",
	6: "heavy",
	7: "pyro",
	8: "spy",
	9: "engineer",
};

/** The classes with a giant's model of their own; a giant Medic is a big normal one. */
const GIANT_MODELS: ReadonlySet<number> = new Set([1, 3, 4, 6, 7]);

/** From this size on TF2 draws a robot with its giant model. */
const GIANT_SCALE = 1.75;

function modelOf(classType: number, scale: number): string {
	const name = MODEL_NAMES[classType];
	const boss =
		scale >= GIANT_SCALE && GIANT_MODELS.has(classType) ? "_boss" : "";
	return `models/bots/${name}${boss}/bot_${name}${boss}.mdl`;
}

/** A robot of the list, as it is saved with a weapon. */
export type PoolRobot = KeptWeaponRobot & { name: string };

interface RobotLine {
	classType: number;
	robot: PoolRobot;
	slots: readonly number[];
}

function robotOf(line: string): RobotLine {
	const [name = "", cls, slots = "", health, size, stats = "-"] = line
		.split("|")
		.map((field) => field.trim());
	const classType = Number(cls);
	const scale = Number(size);
	const attrs = (stats === "-" ? [] : stats.split(" ")).map((stat) => {
		const [id, value] = stat.split("=");
		return { id: Number(id), value: Number(value) };
	});
	return {
		classType,
		robot: {
			attrs,
			health: Number(health),
			model: modelOf(classType, scale),
			name,
			scale,
		},
		slots: slots.split(" ").map(Number),
	};
}

const ROBOT_LINES: readonly RobotLine[] = ROBOTS.trim()
	.split("\n")
	.filter((line) => !line.startsWith("//"))
	.map(robotOf);

/** The name of every robot, each once. */
export const ROBOT_NAMES: readonly string[] = [
	...new Set(ROBOT_LINES.map(({ robot }) => robot.name)),
];

/** A Mythic gives the robot's stats, an Exotic also its health and size. */
const GIVES: Readonly<Record<RandomWeaponTier, (line: RobotLine) => boolean>> =
	{
		base: () => false,
		exotic: ({ classType, robot }) =>
			givesStats(robot.attrs ?? []) || givesBody(classType, robot),
		mythic: ({ robot }) => givesStats(robot.attrs ?? []),
	};

/**
 * The robots a weapon of this tier can come with: of its class, with a weapon
 * in its slot, and with more to give than a look. None for a Base weapon.
 */
export const robotsFor = (
	{ classType, slot }: Pick<PoolWeapon, "classType" | "slot">,
	tier: RandomWeaponTier
): PoolRobot[] =>
	ROBOT_LINES.filter(
		(line) =>
			line.classType === classType &&
			line.slots.includes(slot) &&
			GIVES[tier](line)
	).map(({ robot }) => robot);

/** The robot of a new weapon, every fitting one as likely as the others. */
export function drawRobot(
	weapon: Pick<PoolWeapon, "classType" | "slot">,
	tier: RandomWeaponTier,
	draw: (min: number, max: number) => number = randomInt
): PoolRobot | undefined {
	const from = robotsFor(weapon, tier);
	return from.length > 0 ? from[draw(0, from.length)] : undefined;
}
