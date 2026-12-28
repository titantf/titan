// The cards of the Weapondex (#4586): each weapon once, none left out.
import { afterEach, beforeEach, expect, test } from "bun:test";

import { setupHistoryDb } from "../inventory/history-test-helpers";
import { WEAPON_POOL } from "../inventory/random-weapons/pool";
import { setRandomWeaponsForTests } from "../inventory/random-weapons/settings";
import { clearCache } from "../stats/cache";
import { weaponDexCards } from "./cards";
import { carriedCards, robotIndex, robotNames, weaponRobots } from "./robots";
import { cardWeapon } from "./weapons";

/** The addresses below /api/weapons that are no weapon. */
const TAKEN = ["carried", "found", "missions", "robots"];

setupHistoryDb();

beforeEach(() => {
	setRandomWeaponsForTests(true);
	clearCache("weapondex:");
});

afterEach(() => {
	setRandomWeaponsForTests(false);
	clearCache("weapondex:");
});

test("every weapon of the pool and of a robot has one card", async () => {
	const cards = await weaponDexCards();
	const ids = cards.map(({ id }) => id);
	expect(new Set(ids).size).toBe(ids.length);
	const pool = WEAPON_POOL.map(({ defindex }) => cardWeapon(defindex)?.id);
	const { byCard } = await robotIndex();
	expect(byCard.size).toBeGreaterThan(0);
	const wanted = new Set([...pool, ...byCard.keys()]);
	expect(new Set<number | undefined>(ids)).toEqual(wanted);
});

test("every card has an address of its own", async () => {
	const slugs = (await weaponDexCards()).map(({ slug }) => slug);
	expect(new Set(slugs).size).toBe(slugs.length);
	expect(slugs.filter((slug) => !slug || TAKEN.includes(slug))).toEqual([]);
});

test("a weapon that nobody can get says so", async () => {
	const { byCard } = await robotIndex();
	for (const { id, obtainable, sources, tiers } of await weaponDexCards()) {
		const drops = byCard.get(id)?.some(({ noDrop }) => noDrop === null);
		expect(obtainable).toBe(sources.includes("finds") || drops === true);
		expect(tiers.length > 0).toBe(obtainable);
	}
});

test("the filter by robot finds the weapons on the robots' own list", async () => {
	const [name = ""] = await robotNames("");
	const [card = 0] = await carriedCards({ robot: name });
	const all = { drops: false, page: 1 };
	const { robots, total } = await weaponRobots(card, { ...all, robot: name });
	expect(total).toBeGreaterThan(0);
	const names = new Set(robots.map((robot) => robot.name.toLowerCase()));
	expect(names).toEqual(new Set([name.toLowerCase()]));
	const none = await weaponRobots(card, { ...all, mission: "no_mission" });
	expect(none).toMatchObject({ page: 1, pages: 1, robots: [], total: 0 });
});
