// Dated, Titan+ only and limited looks (#312, #1811) bought from the Loadout or
// the Flair route: the same rules as in the shop, and nothing is charged.
import { beforeAll, beforeEach, describe, expect, test } from "bun:test";
import {
	type SiteItemSource,
	siteItemLegacyId,
} from "@hype/contracts/site-items";
import {
	FlairUnlockModel,
	LedgerEntryModel,
	StoreItemModel,
	WardrobeUnlockModel,
} from "@hype/db";

import { buyFlair } from "../flair/buy";
import { ensureSiteItems } from "../inventory/site-items";
import { unlockItem } from "../wardrobe/wardrobe";
import {
	makeUser,
	type Oid,
	profileOf,
	race,
	setupTestDb,
} from "./test-helpers";

setupTestDb("look-sale-rules");

const DAY_MS = 86_400_000;
const CREDITS = 10_000;
const key = () => crypto.randomUUID();
const creditsOf = async (userId: Oid) => (await profileOf(userId))?.credits;

const NO_RULES = {
	limitSold: 0,
	plusOnly: false,
	saleEndsAt: 0,
	saleStartsAt: 0,
	shopLimit: 0,
};

interface Way {
	buy: (userId: Oid, requestId: string) => Promise<{ replayed: boolean }>;
	id: string;
	name: string;
	price: number;
	source: SiteItemSource;
	unlocks: () => Promise<number>;
}

const WAYS: Way[] = [
	{
		buy: async (userId, requestId) =>
			buyFlair(
				(await profileOf(userId))?.steamId ?? "",
				"hat-party",
				requestId
			),
		id: "hat-party",
		name: "flair",
		price: 3000,
		source: "flair",
		unlocks: () => FlairUnlockModel.countDocuments({}),
	},
	{
		buy: (userId, requestId) => unlockItem(userId, "stance-1", requestId),
		id: "stance-1",
		name: "wardrobe",
		price: 1800,
		source: "wardrobe",
		unlocks: () => WardrobeUnlockModel.countDocuments({}),
	},
];

const REFUSALS = [
	{ code: "SALE_ENDED", rule: { saleEndsAt: 1000 }, status: 409 },
	{
		code: "SALE_NOT_STARTED",
		rule: { saleStartsAt: Date.now() + DAY_MS },
		status: 409,
	},
	{ code: "PLUS_REQUIRED", rule: { plusOnly: true }, status: 403 },
	{ code: "SOLD_OUT", rule: { limitSold: 2, shopLimit: 2 }, status: 409 },
];

beforeAll(async () => {
	await ensureSiteItems();
});

beforeEach(async () => {
	await Promise.all([
		FlairUnlockModel.deleteMany({}),
		LedgerEntryModel.deleteMany({}),
		WardrobeUnlockModel.deleteMany({}),
	]);
});

for (const way of WAYS) {
	const { id, price, source } = way;
	const setRules = async (rule: Record<string, unknown>) => {
		const { matchedCount } = await StoreItemModel.updateOne(
			{ legacyId: siteItemLegacyId({ id, source }) },
			{ $set: { ...NO_RULES, ...rule } }
		);
		expect(matchedCount).toBe(1);
	};

	describe(`${way.name}: a look with sale rules`, () => {
		for (const { code, rule, status } of REFUSALS) {
			test(`${code}: nothing is charged and nothing is given`, async () => {
				await setRules(rule);
				const userId = await makeUser({ credits: CREDITS });
				await expect(way.buy(userId, key())).rejects.toMatchObject({
					code,
					status,
				});
				expect(await creditsOf(userId)).toBe(CREDITS);
				expect(await way.unlocks()).toBe(0);
				expect(await LedgerEntryModel.countDocuments({ userId })).toBe(0);
			});
		}

		test("before its end it is sold; a retry after the end replays it", async () => {
			await setRules({ saleEndsAt: Date.now() + DAY_MS });
			const userId = await makeUser({ credits: CREDITS });
			const requestId = key();
			expect((await way.buy(userId, requestId)).replayed).toBe(false);
			await setRules({ saleEndsAt: 1000 });
			expect((await way.buy(userId, requestId)).replayed).toBe(true);
			expect(await creditsOf(userId)).toBe(CREDITS - price);
			expect(await way.unlocks()).toBe(1);
		});

		test("two buyers of the last copy: one gets it, the other keeps their credits", async () => {
			await setRules({ limitSold: 4, shopLimit: 5 });
			const buyers = [
				await makeUser({ credits: CREDITS }),
				await makeUser({ credits: CREDITS }),
			];
			const { failed, ok } = await race(2, (i) =>
				way.buy(buyers[i] as Oid, key())
			);
			expect(ok).toHaveLength(1);
			expect(failed[0]).toMatchObject({ code: "SOLD_OUT" });
			expect(await way.unlocks()).toBe(1);
			const left = await Promise.all(buyers.map(creditsOf));
			expect(left).toContain(CREDITS);
			expect(left).toContain(CREDITS - price);
		});
	});
}
