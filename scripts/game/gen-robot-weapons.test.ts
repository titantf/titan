// Weapondex data (`bun run game:robot-weapons`, #4586): the committed robots are
// what the popfiles say today, and every robot's weapon is one TF2 has.
import { describe, expect, test } from "bun:test";

import { WEAPON_POOL } from "../../apps/server/src/services/inventory/random-weapons/pool";
import type { TemplateRows } from "../../packages/contracts/src/mvm/robot-templates";
import {
	robotsOf,
	robotsText,
	weaponBook,
	weaponRow,
	weaponsOfRows,
} from "../../packages/contracts/src/mvm/robot-weapon-rows";
import {
	buildRobotWeapons,
	missionNames,
	missionSources,
	ROBOT_WEAPONS_PATH,
	type RobotWeaponsFile,
	readJson,
	repoPopfiles,
	sortOthers,
	TF2_ROBOTS_PATH,
	TF2_WEAPONS_PATH,
	type Tf2WeaponsFile,
} from "./gen-robot-weapons";

/**
 * Names in missions that TF2 has no item for, each looked at by hand: four hats
 * and the Medi Gun of some Medics. TF2 gives nothing for them, so the robot
 * keeps its class's stock weapon. A new one here
 * is a slip in a popfile, or an item newer than tf2-weapons.json: run
 * `bun run game:robot-weapons --tf "<Team Fortress 2/tf>"`.
 */
const NO_ITEMS = [
	"Genuine Cockfighter",
	"Medieval Akuan Hood",
	"The Vaccinator MVM",
	"Tippler's Tricone",
	"Witch Hat",
];

const names = missionNames();
const { others, weapons: rows } = readJson<Tf2WeaponsFile>(TF2_WEAPONS_PATH);
const committed = readJson<RobotWeaponsFile>(ROBOT_WEAPONS_PATH);
const weapons = weaponsOfRows(rows);
const { faults, missions } = buildRobotWeapons(
	names,
	missionSources(
		weaponBook(weapons.values()),
		repoPopfiles(),
		readJson<TemplateRows>(TF2_ROBOTS_PATH)
	),
	committed
);

describe("every mission", () => {
	test("has its robots, as its popfile says them now", () => {
		expect(faults.absent).toEqual([]);
		const stale = names.filter((name) => missions[name] !== committed[name]);
		// Not empty: bun run game:robot-weapons, then commit.
		expect(stale).toEqual([]);
		expect(Object.keys(committed)).toEqual(names);
	});

	test("finds every template and base file it names", () => {
		expect(faults.missing).toEqual([]);
	});

	test("names only items TF2 has, but for the known slips", () => {
		expect(sortOthers(faults.others.keys(), others).unknown).toEqual(NO_ITEMS);
	});
});

describe("the robots", () => {
	const texts = Object.values(committed).filter(
		(text) => !text.startsWith("=")
	);

	test("are read back as they were written", () => {
		const changed = texts.filter((text) => robotsText(robotsOf(text)) !== text);
		expect(changed).toEqual([]);
	});

	test("carry only weapons of TF2's list", () => {
		const carried = new Set(
			texts.flatMap(robotsOf).flatMap((robot) => robot.weapons.map((w) => w.id))
		);
		expect([...carried].filter((id) => !weapons.has(id))).toEqual([]);
		expect(carried.size).toBeGreaterThan(300);
	});

	test("of a twin mission are found under the name it gives", () => {
		const twins = Object.values(committed).filter((text) =>
			text.startsWith("=")
		);
		const lost = twins.filter((twin) => {
			const text = committed[twin.slice(1)];
			return !text || text.startsWith("=");
		});
		expect(twins.length).toBeGreaterThan(0);
		expect(lost).toEqual([]);
	});
});

describe("TF2's weapons", () => {
	test("have every weapon of the random pool, none as a look", () => {
		const wrong = WEAPON_POOL.filter(({ defindex }) => {
			const weapon = weapons.get(defindex);
			return !weapon || weapon.lookOf !== undefined;
		});
		expect(wrong.map(({ name }) => name)).toEqual([]);
	});

	test("are read back as they were written", () => {
		const again = [...weapons].map(([id, weapon]) => [
			String(id),
			weaponRow(weapon),
		]);
		expect(Object.fromEntries(again)).toEqual({ ...rows });
	});

	test("are a look of a weapon that stands by itself", () => {
		const lost = [...weapons.values()].filter(
			({ lookOf }) =>
				lookOf !== undefined && weapons.get(lookOf)?.lookOf !== undefined
		);
		expect(lost).toEqual([]);
	});
});

test("a name is a hat of TF2 in any case, or unknown", () => {
	expect(
		sortOthers(["the hat", "No Such Hat"], ["The Hat", "Other"], ["Old Hat"])
	).toEqual({ hats: ["Old Hat", "The Hat"], unknown: ["No Such Hat"] });
});
