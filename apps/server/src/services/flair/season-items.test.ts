// A season item is a real inventory item (#1506): the turn-in that reaches
// the goal puts one copy, marked New, in the inventory with one notification;
// players who earned it before get it once; it stays with its player.
import { beforeEach, describe, expect, test } from "bun:test";
import { CHRISTMAS_2026 } from "@hype/contracts/flair-catalog";
import { siteItemFunction, siteItemLegacyId } from "@hype/contracts/site-items";
import {
	ContractModel,
	ContractRunModel,
	FlairUnlockModel,
	InventoryItemModel,
	type mongoose,
	NotificationModel,
	StoreItemModel,
} from "@hype/db";

import {
	makeUser,
	profileOf,
	race,
	setupTestDb,
} from "../commerce/test-helpers";
import { sellItem } from "../inventory/items";
import { ensureSiteItems } from "../inventory/site-items";
import { itemiseFlairUnlocks } from "../inventory/site-unlocks";
import { giftBlockReason, isFlairLocked } from "../market/tradable";
import { assertNoMedals } from "../medals/locked";
import { equipFlair } from "./flair";
import { ownsFlair } from "./ownership";
import { giveMissedSeasonRewards, grantSeasonContractRewards } from "./season";

setupTestDb("flair-season-items");

type Id = mongoose.Types.ObjectId;

const SANTA = "hat-santa-2026";
const NEED = CHRISTMAS_2026.contracts;
const DURING = new Date(Date.UTC(2026, 11, 20, 12));

let festive: Id;

beforeEach(async () => {
	await ensureSiteItems();
	const doc = await ContractModel.create({
		name: "Naughty List",
		season: CHRISTMAS_2026.id,
	});
	festive = doc._id as Id;
});

/** A player who turned in `runs` festive contracts, as the runs say. */
async function player(runs: number) {
	const userId = (await makeUser()) as Id;
	const steamId = (await profileOf(userId))?.steamId ?? "";
	await ContractRunModel.create(
		Array.from({ length: runs }, () => ({
			contractId: festive,
			rewardedAt: DURING,
			status: "rewarded" as const,
			steamId,
			userId,
		}))
	);
	return { steamId, userId };
}

const storeItem = async () => {
	const doc = await StoreItemModel.findOne({
		legacyId: siteItemLegacyId({ id: SANTA, source: "flair" }),
	}).lean();
	if (!doc) {
		throw new Error("the hat is not in the catalogue");
	}
	return doc;
};

const copies = async (userId: Id) =>
	InventoryItemModel.find({ itemId: (await storeItem())._id, userId }).lean();

const news = (userId: Id) =>
	NotificationModel.countDocuments({
		recipientId: userId,
		type: "flair.season-reward",
	});

const turnIn = (p: Awaited<ReturnType<typeof player>>) =>
	grantSeasonContractRewards({ at: DURING, contractId: festive, ...p });

describe("earning the hat", () => {
	test("puts one new copy in the inventory, with one notification", async () => {
		const p = await player(NEED);
		expect(await turnIn(p)).toEqual([SANTA]);
		expect(await turnIn(p)).toEqual([]);
		await itemiseFlairUnlocks();
		const rows = await copies(p.userId);
		expect(rows).toHaveLength(1);
		expect(rows[0]).toMatchObject({ unseen: true });
		expect(await news(p.userId)).toBe(1);
		expect(await ownsFlair(p.steamId, SANTA)).toBe(true);
	});

	test("does not put it on: the player does", async () => {
		const p = await player(NEED);
		await turnIn(p);
		expect((await profileOf(p.userId))?.flair?.hat).toBeUndefined();
		await equipFlair(p.steamId, "hat", SANTA);
		expect((await profileOf(p.userId))?.flair?.hat).toBe(SANTA);
	});
});

describe("players who earned it before", () => {
	test("get one copy, however often the job runs", async () => {
		const p = await player(NEED);
		await FlairUnlockModel.create({
			itemId: SANTA,
			source: "contract",
			steamId: p.steamId,
		});
		await race(5, () => itemiseFlairUnlocks());
		await itemiseFlairUnlocks();
		expect(await copies(p.userId)).toHaveLength(1);
		expect(await news(p.userId)).toBe(1);
	});

	test("a missed player gets it once, one short of the goal gets nothing", async () => {
		const missed = await player(NEED);
		const short = await player(NEED - 1);
		expect(await giveMissedSeasonRewards(DURING)).toBeGreaterThan(0);
		expect(await giveMissedSeasonRewards(DURING)).toBe(0);
		await itemiseFlairUnlocks();
		await itemiseFlairUnlocks();
		expect(await copies(missed.userId)).toHaveLength(1);
		expect(await copies(short.userId)).toHaveLength(0);
		expect(await ownsFlair(short.steamId, SANTA)).toBe(false);
	});
});

describe("the hat stays with its player", () => {
	test("no sale, trade, stake or gift", async () => {
		const p = await player(NEED);
		await turnIn(p);
		const item = await storeItem();
		expect(item).toMatchObject({
			isGiftable: false,
			isMarketable: false,
			isTradable: false,
			price: 0,
		});
		expect(isFlairLocked(item)).toBe(true);
		expect(giftBlockReason(item)).not.toBeNull();
		await expect(assertNoMedals([item._id])).rejects.toMatchObject({
			code: "NOT_TRADABLE",
		});
		const [copy] = await copies(p.userId);
		await expect(sellItem(p, copy?._id ?? "")).rejects.toThrow();
	});

	test("a look sold for credits is not locked", () => {
		const sold = siteItemFunction({ id: "hat-party", source: "flair" });
		expect(isFlairLocked({ function: sold })).toBe(false);
	});
});
