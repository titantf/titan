// What a worn pet pays out (#1608): each perk where its reward is given, at
// most 10 %, less while hungry, and nothing while AFK, starving, not worn or
// for what the website gives; the second roll of the play timer; one present a
// UTC day.
//
// Run: bun test src/services/game/economy/pet-perks.test.ts
import { describe, expect, test } from "bun:test";
import { PET_SLOT_ID } from "@hype/contracts/pets";
import type { PetPerk } from "@hype/contracts/pets/genes";
import {
	InventoryItemModel,
	LoadoutSlotModel,
	mongoose,
	NotificationModel,
	ProfileModel,
	StoreItemModel,
} from "@hype/db";
import { withTransaction } from "@hype/db/lib/tx";

import { equipItem } from "../../inventory/loadout";
import { petCreditTenths, playCents } from "../core/play-credits";
import type { EventCtx } from "../core/registry";
import { grantRewards } from "../core/rewards";
import type { SimServer } from "../testing/sim";
import {
	A,
	bonusPct,
	joined,
	profileOf,
	serverCtx,
	setupEconomyTests,
	simServer,
} from "./economy.fixtures";
import {
	ONE_PERK_TENTHS,
	onePerk,
	playedAt,
	playerOf,
	wearPet,
} from "./pet.fixtures";
import { isLucky, luckyTimerRoll } from "./pet-luck";
import { PET_ACTIVE_MS, petExtra, petTenths } from "./pet-perks";
import { bringsPresent, petPresent } from "./pet-present";
import { petXpBoost } from "./pet-xp";

setupEconomyTests();

const DAY = 86_400_000;
const OTHER_PRESET = 5;
const nothing = () => undefined;

/** Run `fn` as the handler of a game event of A; `fields` changes the event. */
async function asEvent<T>(
	sim: SimServer,
	fn: (ctx: EventCtx, userId: mongoose.Types.ObjectId) => Promise<T>,
	fields: Partial<EventCtx> = {}
): Promise<T> {
	const { userId } = await playerOf(A);
	const server = await serverCtx(sim);
	return await withTransaction((session) => {
		const ctx = {
			afterCommit: nothing,
			audit: nothing,
			budget: nothing,
			eventId: "test:1",
			gameEventId: new mongoose.Types.ObjectId(),
			hot: nothing,
			install: { firstSeenAt: new Date(), installId: sim.installId },
			notice: nothing,
			occurredAt: new Date(),
			origin: "game",
			profile: null,
			receivedAt: new Date(),
			server,
			session,
			sessionId: null,
			steamId: A,
			touch: nothing,
			type: "counters.delta",
			userId,
			...fields,
		} as unknown as EventCtx;
		return fn(ctx, userId);
	});
}

/** A server with A on it, who just played with a pet of one perk. */
async function playing(perk: PetPerk, food = 80) {
	const sim = await simServer();
	await joined(sim, A);
	const pet = await wearPet(A, { food, genes: onePerk(perk) });
	await playedAt(A, new Date());
	return { pet, sim };
}

const tenthsOf = (sim: SimServer, perk: PetPerk, fields?: Partial<EventCtx>) =>
	asEvent(sim, (ctx, userId) => petTenths(ctx, userId, perk), fields);

describe("what the worn pet adds", () => {
	test("is its own perk only, 10 % at the most", async () => {
		const { sim } = await playing("credits");
		expect(await tenthsOf(sim, "credits")).toBe(ONE_PERK_TENTHS);
		expect(await tenthsOf(sim, "xp")).toBe(0);
		expect(await tenthsOf(sim, "luck")).toBe(0);
	});

	test("is half while it is hungry and nothing while it starves", async () => {
		const { pet, sim } = await playing("xp", 20);
		expect(await tenthsOf(sim, "xp")).toBe(ONE_PERK_TENTHS / 2);
		await InventoryItemModel.updateOne(
			{ _id: pet.id },
			{ $set: { "pet.food": 0 } }
		);
		expect(await tenthsOf(sim, "xp")).toBe(0);
	});

	test("is nothing without a fresh report of play", async () => {
		const { sim } = await playing("xp");
		await playedAt(A, new Date(Date.now() - PET_ACTIVE_MS - 30_000));
		expect(await tenthsOf(sim, "xp")).toBe(0);
	});

	test("is nothing once it is taken off, and nothing on the website", async () => {
		const { sim } = await playing("xp");
		expect(await tenthsOf(sim, "xp", { origin: "site" })).toBe(0);
		await LoadoutSlotModel.deleteMany({ slot: PET_SLOT_ID });
		expect(await tenthsOf(sim, "xp")).toBe(0);
	});

	test("is nothing for a pet put on just before, until it was played with", async () => {
		const { sim } = await playing("xp");
		await wearPet(A, { food: 80, genes: onePerk("credits") });
		expect(await tenthsOf(sim, "credits")).toBe(0);
		expect(await tenthsOf(sim, "xp")).toBe(0);
		await playedAt(A, new Date());
		expect(await tenthsOf(sim, "credits")).toBe(ONE_PERK_TENTHS);
	});

	test("goes by the preset tied to the server, not the current one", async () => {
		const { pet, sim } = await playing("xp");
		await equipItem(await playerOf(A), pet.id, OTHER_PRESET, PET_SLOT_ID);
		await LoadoutSlotModel.deleteMany({ preset: 0, slot: PET_SLOT_ID });
		expect(await tenthsOf(sim, "xp")).toBe(0);
		const link = { at: new Date(), preset: OTHER_PRESET };
		await ProfileModel.updateOne(
			{ steamId: A },
			{ $set: { [`serverPresets.${sim.serverId}`]: link } }
		);
		expect(await tenthsOf(sim, "xp")).toBe(ONE_PERK_TENTHS);
	});

	test("a share of less than one is a chance of one", () => {
		const draws = (value: number) => () => value;
		expect(petExtra(1, 50, draws(49))).toBe(1);
		expect(petExtra(1, 50, draws(50))).toBe(0);
		expect(petExtra(100, 50, draws(0))).toBe(5);
		expect(petExtra(110, 50, draws(499))).toBe(6);
		expect(petExtra(110, 50, draws(500))).toBe(5);
		expect(petExtra(100, 0, draws(0))).toBe(0);
		expect(petExtra(0, 100, draws(0))).toBe(0);
	});
});

describe("XP", () => {
	test("earned in play is 10 % more", async () => {
		const { sim } = await playing("xp");
		sim.counter(A, "xp:kill", 30_000);
		sim.flushCounters(A);
		const row = sim.outbox.at(-1);
		await sim.flush();
		const pct = await bonusPct(sim, A, new Date((row?.occurredAt ?? 0) * 1000));
		const score = (await profileOf(A))?.score ?? 0;
		const plain = (30 * (100 + pct)) / 100;
		expect(Math.abs(score - plain * 1.1)).toBeLessThan(1.01);
		expect(score).toBeGreaterThan(plain + 1);
	});

	test("that no boost raises stays as it is", async () => {
		const { sim } = await playing("xp");
		const boost = (reason: string) =>
			asEvent(sim, (ctx, userId) =>
				petXpBoost({ baseMilliXp: 1000, ctx, reason, userId })
			);
		expect(await boost("xp:kill")).toBeCloseTo(1.1, 6);
		expect(await boost("loot:xpVial")).toBe(1);
	});
});

describe("credits", () => {
	const grant = (sim: SimServer, reason: string) =>
		asEvent(sim, async (ctx, userId) => {
			await grantRewards(ctx, userId, [{ cents: 1000, kind: "credits" }], {
				reason,
			});
		});

	/** What 1000 credits of `reason` come to. */
	async function given(sim: SimServer, reason: string) {
		const before = (await profileOf(A))?.credits ?? 0;
		await grant(sim, reason);
		return ((await profileOf(A))?.credits ?? 0) - before;
	}

	test("earned by playing are 10 % more, and not while AFK", async () => {
		const { sim } = await playing("credits");
		const withPet = await given(sim, "quests.completed");
		await playedAt(A, new Date(0));
		const afk = await given(sim, "quests.completed");
		expect(afk).toBeGreaterThanOrEqual(1000);
		expect(withPet - afk).toBe(100);
	});

	test("of a sale or an arcade level are not raised", async () => {
		const { sim } = await playing("credits");
		const tenths = (reason: string, type: string) =>
			asEvent(sim, (ctx, userId) => petCreditTenths(ctx, userId, reason), {
				type,
			});
		expect(await tenths("levelUp", "counters.delta")).toBe(ONE_PERK_TENTHS);
		expect(await tenths("levelUp", "site.arcade.play")).toBe(0);
		expect(await tenths("items.sell", "items.sell")).toBe(0);
	});

	test("bonuses add up, each of the base", () => {
		const user = { petTenths: 100, rebirths: 0, welcomePct: 50 };
		expect(playCents(1000, user, "levelUp")).toBe(1600);
		expect(playCents(1000, { ...user, petTenths: 0 }, "levelUp")).toBe(1500);
	});
});

describe("luck", () => {
	/** Draws in this order; one draw too many fails the test. */
	function draws(...values: number[]) {
		return () => {
			const next = values.shift();
			if (next === undefined) {
				throw new Error("one draw too many");
			}
			return next;
		};
	}

	test("is a chance of its percent", () => {
		expect(isLucky(50, () => 49)).toBe(true);
		expect(isLucky(50, () => 50)).toBe(false);
		expect(isLucky(0, () => 0)).toBe(false);
	});

	test("gives a missed play timer one more roll", async () => {
		const { sim } = await playing("luck");
		const timer = (...values: number[]) =>
			asEvent(sim, (ctx) => luckyTimerRoll(ctx, false, draws(...values)));
		// Item missed, card missed, lucky (99 of 1000 under 100), item.
		expect(await timer(2, 2, 99, 1)).toBe("item");
		expect(await timer(2, 2, 99, 2, 2)).toBeNull();
		expect(await timer(2, 2, 100)).toBeNull();
		// A first roll that hits is left alone.
		expect(await timer(2, 1)).toBe("card");
		await playedAt(A, new Date(0));
		expect(await timer(2, 2)).toBeNull();
	});
});

describe("a present", () => {
	const always = () => 0;

	async function seedCard() {
		const card = await StoreItemModel.create({
			legacyId: 9001,
			name: "Pet Card",
			price: 0,
			quality: "Common",
			type: "Trading Card",
		});
		return card._id;
	}

	/** One minute with a pet that always brings one, at `receivedAt`. */
	const minute = (
		sim: SimServer,
		petId: string,
		fields: Partial<EventCtx> = {}
	) =>
		asEvent(
			sim,
			(ctx, userId) => {
				const rewards = {
					grant: (...args: [typeof userId, never, never]) =>
						grantRewards(ctx, ...args),
				};
				return petPresent(
					{ ...ctx, rewards } as unknown as EventCtx,
					{ petId: new mongoose.Types.ObjectId(petId), steamId: A, userId },
					{ minutes: 1, tenths: ONE_PERK_TENTHS },
					always
				);
			},
			fields
		);

	test("comes at 1 % a minute at the most", () => {
		expect(bringsPresent(100, 1, () => 99)).toBe(true);
		expect(bringsPresent(100, 1, () => 100)).toBe(false);
		expect(bringsPresent(0, 9, always)).toBe(false);
		expect(bringsPresent(100, 0, always)).toBe(false);
	});

	test("is one trading card a UTC day, and the player hears of it", async () => {
		const { pet, sim } = await playing("present");
		const itemId = await seedCard();
		const cards = () => InventoryItemModel.countDocuments({ itemId });
		expect(await minute(sim, pet.id)).toBe(true);
		expect(await minute(sim, pet.id)).toBe(false);
		expect(await cards()).toBe(1);
		const { userId } = await playerOf(A);
		const told = { recipientId: userId, type: "pet.present" };
		expect(await NotificationModel.countDocuments(told)).toBe(1);

		const tomorrow = new Date(Date.now() + DAY);
		expect(await minute(sim, pet.id, { receivedAt: tomorrow })).toBe(true);
		expect(await cards()).toBe(2);
	});

	test("is one a day for the player, also with a second pet", async () => {
		const { pet, sim } = await playing("present");
		const itemId = await seedCard();
		expect(await minute(sim, pet.id)).toBe(true);
		const second = await wearPet(A, { genes: onePerk("present") });
		await playedAt(A, new Date());
		expect(await minute(sim, second.id)).toBe(false);
		expect(await InventoryItemModel.countDocuments({ itemId })).toBe(1);
	});

	test("without a card to give, the day is not used up", async () => {
		const { pet, sim } = await playing("present");
		expect(await minute(sim, pet.id)).toBe(false);
		await seedCard();
		expect(await minute(sim, pet.id)).toBe(true);
	});

	test("comes on our own servers only", async () => {
		const { pet, sim } = await playing("present");
		await seedCard();
		const server = { ...(await serverCtx(sim)), trust: "community" };
		expect(
			await minute(sim, pet.id, { server: server as EventCtx["server"] })
		).toBe(false);
	});
});
