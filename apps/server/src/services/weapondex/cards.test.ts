// The cards of the Weapondex (#4586): each weapon once, none left out.
import { afterEach, beforeEach, expect, test } from "bun:test";
import type { WeaponDexCard } from "@hype/contracts/weapons/dex";
import { MissionPoolModel, mongoose, ServerMissionModel } from "@hype/db";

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
	clearCache("mission-times:");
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

test("the robots are read again only when the missions change (#5724)", async () => {
	const first = await robotIndex();
	const again = () => {
		clearCache("mission-times:");
		clearCache("weapondex:");
		return robotIndex();
	};
	expect(await again()).toBe(first);
	await ServerMissionModel.create({
		bytes: 5,
		label: "One More",
		makerId: new mongoose.Types.ObjectId(),
		map: "mvm_decoy",
		name: "mvm_decoy_adv_one_more",
		needsRafmod: false,
		popfile: "pop\n\n",
		sha256: "a".repeat(64),
		source: "maker",
		tier: "advanced",
		waves: 1,
	});
	// On no pool yet, so no server plays it.
	expect(await again()).toBe(first);
	await MissionPoolModel.create({
		entries: [
			{
				map: "mvm_decoy",
				mission: "mvm_decoy_adv_one_more",
				on: true,
				weight: 1,
			},
		],
		forAll: true,
		name: "All",
	});
	expect(await again()).not.toBe(first);
});

test("a weapon that nobody can get says so", async () => {
	const { byCard } = await robotIndex();
	for (const { id, obtainable, sources, tiers } of await weaponDexCards()) {
		const drops = byCard.get(id)?.some(({ noDrop }) => noDrop === null);
		expect(obtainable).toBe(sources.includes("finds") || drops === true);
		expect(tiers.length > 0).toBe(obtainable);
	}
});

test("the robots of a weapon are on its page once each, as counted (#6476)", async () => {
	const count = ({ robots }: WeaponDexCard) => robots?.robots ?? 0;
	const [most] = (await weaponDexCards()).sort((a, b) => count(b) - count(a));
	if (!most) {
		throw new Error("no cards");
	}
	const shown: string[] = [];
	for (let page = 1, pages = 1; page <= pages; page += 1) {
		// biome-ignore lint/performance/noAwaitInLoops: a page after the other
		const found = await weaponRobots(most.id, { drops: false, page });
		({ pages } = found);
		expect(found.total).toBe(count(most));
		shown.push(...found.robots.map((robot) => JSON.stringify(robot)));
	}
	expect(shown).toHaveLength(count(most));
	expect(new Set(shown).size).toBe(shown.length);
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
