// Pet stadiums (#3613): pets go in and come home as the same copies, two
// requests at once give a stadium to one of them, and the hours are paid once,
// up to a day's limit.
//
// Run: bun test src/services/inventory/pets/stadiums.test.ts
import { beforeEach, describe, expect, test } from "bun:test";
import { PET_FOOD_ITEM_TYPE, type PetCopy } from "@hype/contracts/pets";
import { PET_FOODS, petFoodFunction } from "@hype/contracts/pets/care";
import { STADIUM } from "@hype/contracts/pets/stadiums";
import {
	InventoryItemModel,
	NotificationModel,
	PetStadiumBattleModel,
	PetStadiumDayModel,
	PetStadiumModel,
	PetStadiumReignModel,
	ProfileModel,
} from "@hype/db";

import {
	entriesOf,
	giveCopy,
	lastAgrees,
	makePlayer,
	makeStoreItem,
	type Player,
	serialOfRow,
	setupHistoryDb,
	whereIs,
} from "../history-test-helpers";
import { stadiumForGame } from "./stadium-game";
import { makeGuild, openServer, playOn } from "./stadium-testing";
import { payStadiumDays, settleDueStadiums } from "./stadium-upkeep";
import { listStadiums, stadiumDetail, stadiumFight } from "./stadium-views";
import {
	callPetBack,
	challengeStadium,
	feedStadiumPet,
	placePet,
} from "./stadiums";
import { givePet } from "./testing";

setupHistoryDb();

const MAP = "pl_upward";
const NOW = new Date("2026-12-28T06:00:00Z");
const HOUR_MS = 3_600_000;
const DUSTBOWL = /dustbowl/i;
const later = (hours: number) => new Date(NOW.getTime() + hours * HOUR_MS);
const live = new AbortController().signal;

let holder: Player;
let rival: Player;
let server: Awaited<ReturnType<typeof openServer>>;

beforeEach(async () => {
	holder = await makePlayer("holder");
	rival = await makePlayer("rival");
	server = await openServer([MAP, "ctf_2fort", "koth_harvest_final"]);
	await playOn(server, MAP, [holder, rival], NOW);
});

const refused = (press: Promise<unknown>, code: string) =>
	expect(press).rejects.toMatchObject({ code });

/** One pet of `player` with its serial. */
async function pet(player: Player, fields: Partial<PetCopy> = {}) {
	const { id } = await givePet(player, fields);
	return { id, serial: await serialOfRow(id) };
}

/** `player` puts a new pet into the stadium. */
async function enter(player: Player, now = NOW, map = MAP) {
	const mine = await pet(player);
	await placePet(player, map, mine.id, now);
	return mine;
}

const fight = (player: Player, petIds: string[], now: Date) =>
	challengeStadium(player, MAP, petIds, player.name, now);

/** The pets in the stadium win or lose every fight from now on. */
const makeDefenders = (stat: number, map = MAP) =>
	PetStadiumModel.updateOne(
		{ map },
		{
			$set: {
				"pets.$[].stats": { attack: stat, defence: stat, health: stat },
			},
		}
	);

const stadium = (map = MAP) => PetStadiumModel.findOne({ map }).lean();

const credits = async (player: Player) =>
	(await ProfileModel.findOne({ userId: player.userId }).lean())?.credits;

const earned = async (player: Player) =>
	(await PetStadiumDayModel.findOne({ userId: player.userId }).lean())?.cents ??
	0;

describe("going in", () => {
	test("holds the pet, and it comes home as the same copy", async () => {
		const { serial } = await enter(holder);
		expect(await whereIs(serial)).toEqual({
			holderId: String(holder.userId),
			location: "bank",
		});
		const detail = await stadiumDetail(holder, MAP, NOW);
		expect(detail.holder?.player?.name).toBe("holder");
		expect(detail.defenders).toHaveLength(1);
		expect(detail.you).toMatchObject({ here: true, own: true });

		await callPetBack(holder, MAP, later(1));
		expect((await whereIs(serial)).location).toBe("inventory");
		expect(await lastAgrees(serial)).toBe(true);
		expect((await entriesOf(serial)).map(({ via }) => via).slice(-2)).toEqual([
			"stadium",
			"stadium",
		]);
		// An hour costs 4 food.
		const row = await InventoryItemModel.findOne({ serial }).lean();
		expect(row?.pet?.food).toBe(76);
		expect((await stadium())?.holder ?? null).toBeNull();
	});

	test("needs the player on that map, and a map in the rotation", async () => {
		const { id } = await pet(holder);
		await refused(placePet(holder, "ctf_2fort", id, NOW), "NOT_ON_MAP");
		await refused(placePet(holder, "pl_nowhere", id, NOW), "STADIUM_NOT_FOUND");
		expect((await stadiumDetail(null, MAP, NOW)).inRotation).toBe(true);
		await PetStadiumModel.create({ map: "pl_nowhere" });
		expect((await stadiumDetail(null, "pl_nowhere", NOW)).inRotation).toBe(
			false
		);
		await playOn(server, MAP, [rival], NOW);
		await refused(placePet(holder, MAP, id, NOW), "NOT_ON_MAP");
	});

	test("refuses a hungry pet, a pet of others and a second one", async () => {
		const hungry = await pet(holder, { food: STADIUM.foodToEnter - 1 });
		const others = await pet(rival);
		await refused(placePet(holder, MAP, hungry.id, NOW), "TOO_HUNGRY");
		await refused(placePet(holder, MAP, others.id, NOW), "ITEM_NOT_FOUND");
		// Play takes food in parts: this one shows as much as it needs.
		const enough = await pet(holder, { food: STADIUM.foodToEnter - 0.4 });
		await placePet(holder, MAP, enough.id, NOW);
		const second = await pet(holder);
		await refused(placePet(holder, MAP, second.id, NOW), "PET_THERE");
		await refused(placePet(rival, MAP, others.id, NOW), "STADIUM_HELD");
	});

	test("two at once: one takes it, the other keeps its pet", async () => {
		const [mine, theirs] = [await pet(holder), await pet(rival)];
		const tries = await Promise.allSettled([
			placePet(holder, MAP, mine.id, NOW),
			placePet(rival, MAP, theirs.id, NOW),
		]);
		expect(tries.filter((t) => t.status === "fulfilled")).toHaveLength(1);
		const places = await Promise.all(
			[mine, theirs].map(async ({ serial }) => (await whereIs(serial)).location)
		);
		expect(places.sort()).toEqual(["bank", "inventory"]);
		expect((await stadium())?.pets).toHaveLength(1);
		expect(await PetStadiumReignModel.countDocuments({ map: MAP })).toBe(1);
	});

	test("a player alone holds only so many stadiums", async () => {
		const maps = [MAP, "ctf_2fort", "koth_harvest"];
		for (const map of maps.slice(0, STADIUM.soloStadiums)) {
			// biome-ignore lint/performance/noAwaitInLoops: they go from map to map
			await playOn(server, map, [holder], NOW);
			await enter(holder, NOW, map);
		}
		const last = maps.at(-1) ?? "";
		await playOn(server, "koth_harvest_final", [holder], NOW);
		const { id, serial } = await pet(holder);
		await refused(placePet(holder, last, id, NOW), "STADIUM_LIMIT");
		expect((await whereIs(serial)).location).toBe("inventory");
	});
});

describe("a fight", () => {
	test("won: the holder's pet goes home and the winner moves in", async () => {
		const beaten = await enter(holder);
		await makeDefenders(1);
		const { id, serial } = await pet(rival);
		await playOn(server, MAP, [holder, rival], later(1));
		const battle = await stadiumFight(await fight(rival, [id], later(1)));
		expect(battle.won).toBe(true);
		expect(battle.rounds).toHaveLength(1);
		expect((await whereIs(beaten.serial)).location).toBe("inventory");
		expect((await whereIs(serial)).location).toBe("bank");
		const now = await stadiumDetail(rival, MAP, later(1));
		expect(now.holder?.player?.name).toBe("rival");
		expect(now.battles).toHaveLength(1);
		expect(now.history.map((reign) => reign.to === null)).toEqual([
			true,
			false,
		]);
		// The fight cost the winner food too.
		expect(now.defenders[0]?.food).toBe(80 - STADIUM.foodPerFight);
		expect(
			await NotificationModel.countDocuments({
				recipientId: holder.userId,
				type: "pets.stadiumLost",
			})
		).toBe(1);
	});

	test("lost: the pets stay in the bag, a bit hungrier", async () => {
		await enter(holder);
		await makeDefenders(5000);
		const [first, second] = [await pet(rival), await pet(rival)];
		await playOn(server, MAP, [holder, rival], later(1));
		const id = await fight(rival, [first.id, second.id], later(1));
		const battle = await stadiumFight(id);
		expect(battle.won).toBe(false);
		expect(battle.rounds).toHaveLength(2);
		const rows = await InventoryItemModel.find({
			userId: rival.userId,
		}).lean();
		expect(rows.map((row) => row.pet?.food)).toEqual([65, 65]);
		expect((await stadium())?.holder).toBe(`user:${holder.userId}`);
	});

	test("two challenges at once: one of them wins it, once", async () => {
		const third = await makePlayer("third");
		await playOn(server, MAP, [holder, rival, third], later(1));
		await enter(holder);
		await makeDefenders(1);
		const [a, b] = [await pet(rival), await pet(third)];
		const tries = await Promise.allSettled([
			fight(rival, [a.id], later(1)),
			fight(third, [b.id], later(1)),
		]);
		expect(tries.filter((t) => t.status === "fulfilled")).toHaveLength(1);
		const lost = tries.find((t) => t.status === "rejected");
		expect(lost?.reason).toMatchObject({ code: "STADIUM_PROTECTED" });
		expect(await PetStadiumBattleModel.countDocuments({})).toBe(1);
		expect((await stadium())?.pets).toHaveLength(1);
		expect(
			await PetStadiumReignModel.countDocuments({ map: MAP, to: null })
		).toBe(1);
	});

	test("a new holder is safe for a while, and the loser waits longer", async () => {
		await enter(holder);
		const { id } = await pet(rival);
		await refused(fight(rival, [id], NOW), "STADIUM_PROTECTED");
		await makeDefenders(1);
		await playOn(server, MAP, [holder, rival], later(1));
		await fight(rival, [id], later(1));
		await makeDefenders(1);
		const back = await pet(holder);
		await playOn(server, MAP, [holder, rival], later(2));
		await refused(fight(holder, [back.id], later(2)), "STADIUM_BARRED");
		const after = later(1 + STADIUM.barredHours);
		await playOn(server, MAP, [holder, rival], after);
		await fight(holder, [back.id], after);
		expect((await stadium())?.holder).toBe(`user:${holder.userId}`);
	});

	test("everyone who lost it waits, not only the last one", async () => {
		const third = await makePlayer("third");
		const all = [holder, rival, third];
		await enter(holder);
		await makeDefenders(1);
		await playOn(server, MAP, all, later(1));
		await fight(rival, [(await pet(rival)).id], later(1));
		await makeDefenders(1);
		await playOn(server, MAP, all, later(2));
		await fight(third, [(await pet(third)).id], later(2));
		await makeDefenders(1);
		const back = await pet(holder);
		await playOn(server, MAP, all, later(2.75));
		await refused(fight(holder, [back.id], later(2.75)), "STADIUM_BARRED");
		const { you } = await stadiumDetail(holder, MAP, later(2.75));
		expect(you?.barredUntil).toBe(later(3).toISOString());
	});

	test("is refused before it starts when they hold the most already", async () => {
		await enter(holder);
		await playOn(server, "ctf_2fort", [rival], NOW);
		await enter(rival, NOW, "ctf_2fort");
		await playOn(server, "koth_harvest_final", [rival], NOW);
		await enter(rival, NOW, "koth_harvest");
		// They would lose it, and pay for that with food.
		await makeDefenders(5000);
		const { id, serial } = await pet(rival);
		await playOn(server, MAP, [holder, rival], later(1));
		await refused(fight(rival, [id], later(1)), "STADIUM_LIMIT");
		expect(await PetStadiumBattleModel.countDocuments({})).toBe(0);
		const row = await InventoryItemModel.findOne({ serial }).lean();
		expect(row?.pet?.food).toBe(80);
	});

	test("not with yourself, and not for an empty stadium", async () => {
		const { id } = await pet(holder);
		await refused(fight(holder, [id], NOW), "STADIUM_EMPTY");
		await enter(holder);
		await playOn(server, MAP, [holder], later(1));
		await refused(fight(holder, [id], later(1)), "STADIUM_OWN");
	});
});

describe("the pay", () => {
	test("counts full hours, more each hour, and once", async () => {
		await enter(holder);
		await settleDueStadiums(live, later(0.9));
		expect(await earned(holder)).toBe(0);
		await Promise.all([
			settleDueStadiums(live, later(3.5)),
			settleDueStadiums(live, later(3.5)),
		]);
		expect(await earned(holder)).toBe(10 + 12 + 14);
	});

	test("is paid once, after the day", async () => {
		await enter(holder);
		await callPetBack(holder, MAP, later(3));
		expect((await payStadiumDays(live, later(4))).paid).toBe(0);
		expect(await credits(holder)).toBe(0);
		const tomorrow = new Date("2026-12-29T00:30:00Z");
		await Promise.all([
			payStadiumDays(live, tomorrow),
			payStadiumDays(live, tomorrow),
		]);
		expect((await payStadiumDays(live, tomorrow)).paid).toBe(0);
		expect(await credits(holder)).toBe(36);
	});

	test("that fails for one player does not hold up the others", async () => {
		const gone = await makePlayer("gone");
		for (const { userId } of [gone, holder]) {
			// biome-ignore lint/performance/noAwaitInLoops: the one that fails is first
			await PetStadiumDayModel.create({ cents: 36, day: "2026-12-28", userId });
		}
		await ProfileModel.deleteOne({ userId: gone.userId });
		const tomorrow = new Date("2026-12-29T00:30:00Z");
		const first = await payStadiumDays(live, tomorrow);
		expect(first).toEqual({ failed: 1, paid: 1 });
		expect(await credits(holder)).toBe(36);
		const again = await payStadiumDays(live, tomorrow);
		expect(again).toEqual({ failed: 1, paid: 0 });
	});

	test("stops at the most a day can bring", async () => {
		await enter(holder);
		await PetStadiumDayModel.create({
			cents: STADIUM.dayCents - 5,
			day: "2026-12-28",
			userId: holder.userId,
		});
		await settleDueStadiums(live, later(3));
		expect(await earned(holder)).toBe(STADIUM.dayCents);
	});

	test("an hour counts for the day it ends in, or the next when that is paid", async () => {
		const evening = new Date("2026-12-28T20:57:00Z");
		await playOn(server, MAP, [holder, rival], evening);
		await enter(holder, evening);
		await settleDueStadiums(live, new Date("2026-12-29T00:02:00Z"));
		const days = async () =>
			(
				await PetStadiumDayModel.find({ userId: holder.userId })
					.sort({ day: 1 })
					.lean()
			).map(({ cents, day }) => [day, cents]);
		expect(await days()).toEqual([["2026-12-28", 10 + 12 + 14]]);

		await PetStadiumDayModel.updateMany({}, { cents: 0, open: false });
		await PetStadiumModel.updateOne(
			{ map: MAP },
			{ $set: { "pets.$[].paidHours": 0 } }
		);
		await callPetBack(holder, MAP, new Date("2026-12-29T00:30:00Z"));
		expect(await days()).toEqual([
			["2026-12-28", 0],
			["2026-12-29", 10 + 12 + 14],
		]);
	});

	test("a pet without food goes home and earns no more", async () => {
		const { serial } = await enter(holder);
		// 80 food last 20 hours.
		await settleDueStadiums(live, later(40));
		expect((await whereIs(serial)).location).toBe("inventory");
		const row = await InventoryItemModel.findOne({ serial }).lean();
		expect(row?.pet?.food).toBe(0);
		expect((await stadium())?.holder ?? null).toBeNull();
		expect(
			await NotificationModel.countDocuments({
				recipientId: holder.userId,
				type: "pets.stadiumHome",
			})
		).toBe(1);
	});

	test("a meal lets it stay longer", async () => {
		await enter(holder);
		await refused(feedStadiumPet(holder, MAP, "bread", NOW), "NOT_OWNED");
		const item = await makeStoreItem({
			function: petFoodFunction("bread"),
			name: PET_FOODS.bread.name,
			type: PET_FOOD_ITEM_TYPE,
		});
		await giveCopy(holder, item._id);
		const before = (await stadium())?.pets[0]?.homeAt.getTime() ?? 0;
		await feedStadiumPet(holder, MAP, "bread", later(5));
		const after = await stadium();
		expect(after?.pets[0]?.food).toBe(80);
		expect(after?.pets[0]?.homeAt.getTime()).toBeGreaterThan(before);
		await refused(
			feedStadiumPet(rival, MAP, "bread", later(5)),
			"NO_PET_THERE"
		);
	});
});

describe("a guild", () => {
	test("holds it with pets of different members", async () => {
		await makeGuild("PETS", [holder, rival]);
		await enter(holder);
		await enter(rival);
		const detail = await stadiumDetail(rival, MAP, NOW);
		expect(detail.holder?.guild?.tag).toBe("PETS");
		expect(detail.defenders.map(({ mine }) => mine)).toEqual([false, true]);
		const list = await listStadiums(rival, { page: 1, q: "" }, NOW);
		expect(list.mine.map(({ map }) => map)).toEqual([MAP]);
		expect(list.here).toBe(MAP);
		expect(list.rows[0]?.pets).toBe(2);
		expect(list.total).toBe(3);
	});
});

test("a game server reads who holds its map, whatever its version", async () => {
	expect(await stadiumForGame("koth_harvest_final", "SEA", NOW)).toMatchObject({
		holder: "",
		leadPet: null,
		pets: 0,
		stadium: true,
	});
	await enter(holder);
	expect(await stadiumForGame(MAP, "SEA", NOW)).toMatchObject({
		holder: "holder",
		lead: "Seal",
		leadPet: { size: expect.any(Number), skin: expect.any(Number) },
		pets: 1,
		stadium: true,
	});
	expect((await stadiumForGame("pl_nowhere", "SEA", NOW)).stadium).toBe(false);
});

test("a game server reads the stadium of the day of its own region", async () => {
	await openServer(["cp_dustbowl"], { region: "EU" });
	expect(await stadiumForGame("cp_dustbowl", "EU", NOW)).toMatchObject({
		today: true,
		todayMap: "cp_dustbowl",
		todayName: expect.stringMatching(DUSTBOWL),
	});
	expect(await stadiumForGame(MAP, "EU", NOW)).toMatchObject({
		today: false,
		todayMap: "cp_dustbowl",
	});
	expect(await stadiumForGame(MAP, "nowhere", NOW)).toMatchObject({
		today: false,
		todayMap: "",
		todayName: "",
	});
});
