// The daily shop deals against the database: one roll a day, staff sales left
// alone, and one price in the row, the shop list, the cart and at checkout.
import { beforeEach, describe, expect, test } from "bun:test";

import {
	DAILY_SALE_DEFAULTS,
	type DailySaleSettings,
} from "@hype/contracts/daily-sales";
import {
	DAILY_SALE_SETTINGS_KEY,
	ServerLogModel,
	ShopDailySaleModel,
	ShopDailySalePlanModel,
	ShopSaleSettingsModel,
	StoreItemModel,
	SupplyOfferModel,
} from "@hype/db";
import { withTransaction } from "@hype/db/lib/tx";

import { NO_COPIES, recordChange } from "../inventory/staff-items/audit";
import { clearCache } from "../stats/cache";
import { addToCart, checkoutCart, getCart } from "./cart";
import { listCatalog } from "./catalog";
import { ensureDailySales, getDailySales } from "./daily-sales";
import {
	getDailySalesAdmin,
	putSalePlan,
	rerollDailySales,
	searchSaleItems,
	updateDailySaleSettings,
} from "./daily-sales-admin";
import { buyItem } from "./shop";
import {
	makeItem,
	makeUser,
	profileOf,
	race,
	setupTestDb,
} from "./test-helpers";

setupTestDb("daily-sales");

const DAY = new Date("2031-05-01T10:00:00.000Z");
const NEXT_DAY = new Date("2031-05-02T00:00:30.000Z");
const actor = { id: "a".repeat(24), name: "Staff" };
const key = () => crypto.randomUUID();
const OFF: DailySaleSettings = { ...DAILY_SALE_DEFAULTS, enabled: false };

const saleOf = async (id: string) =>
	(await StoreItemModel.findById(id).lean())?.sale ?? 0;
const onSale = () => StoreItemModel.countDocuments({ sale: { $gt: 0 } });
const makeItems = (count: number) =>
	Promise.all(Array.from({ length: count }, () => makeItem({ price: 999 })));

/** Staff set an item's sale the way the item editor does. */
async function setSale(id: string, sale: number) {
	await withTransaction(async (session) => {
		const item = await StoreItemModel.findById(id).session(session);
		if (!item) {
			throw new Error("no item");
		}
		const before = item.sale ?? 0;
		item.sale = sale;
		await item.save({ session });
		await recordChange(
			session,
			{ ...actor, isRoot: false, role: "admin" },
			{
				action: "edit",
				changes: [{ after: sale, before, field: "sale" }],
				item: { _id: item._id, name: item.name, quality: "Rare" },
				owned: NO_COPIES,
				reason: "Test",
			}
		);
	});
}

beforeEach(async () => {
	await Promise.all([
		ServerLogModel.deleteMany({}),
		ShopDailySaleModel.deleteMany({}),
		ShopDailySalePlanModel.deleteMany({}),
		ShopSaleSettingsModel.deleteMany({}),
		StoreItemModel.deleteMany({}),
		SupplyOfferModel.deleteMany({}),
	]);
	clearCache();
});

describe("the roll of the day", () => {
	test("puts six items on sale once, however often the job runs", async () => {
		await makeItems(10);
		const result = await ensureDailySales({ now: DAY });
		expect(result).toEqual({
			applied: 6,
			changed: true,
			day: "2031-05-01",
			ended: 0,
		});
		const before = await getDailySales(DAY);
		expect(before.items).toHaveLength(6);
		expect(before.endsAt).toBe("2031-05-02T00:00:00.000Z");
		for (const item of before.items) {
			expect(item.sale).toBeGreaterThanOrEqual(0.15);
			expect(item.sale).toBeLessThanOrEqual(0.4);
		}
		expect((await ensureDailySales({ now: DAY })).changed).toBe(false);
		expect((await getDailySales(DAY)).items).toEqual(before.items);
		expect(await onSale()).toBe(6);
	});

	test("two servers at the same moment roll one day", async () => {
		await makeItems(10);
		const { failed, ok } = await race(4, () => ensureDailySales({ now: DAY }));
		expect(failed).toEqual([]);
		expect(ok.filter((r) => r.changed)).toHaveLength(1);
		expect(await ShopDailySaleModel.countDocuments({})).toBe(1);
		expect(await onSale()).toBe(6);
	});

	test("the next day takes the discounts off and picks other items", async () => {
		await makeItems(12);
		await ensureDailySales({ now: DAY });
		const first = (await getDailySales(DAY)).items.map((i) => i.id);
		const result = await ensureDailySales({ now: NEXT_DAY });
		expect(result).toMatchObject({ applied: 6, ended: 1 });
		const second = (await getDailySales(NEXT_DAY)).items.map((i) => i.id);
		expect(second).toHaveLength(6);
		expect(second.some((id) => first.includes(id))).toBe(false);
		expect(await onSale()).toBe(6);
	});
});

describe("items that are never a deal", () => {
	test("medals, free and retired items, items with a sale, Supply Store deals", async () => {
		const staffSale = await makeItem({ price: 1000, sale: 0.5 });
		const supply = await makeItem({ price: 1000 });
		const never = await Promise.all([
			makeItem({ medalKey: "test-medal", price: 1000 }),
			makeItem({ price: 0 }),
			makeItem({ price: 1000, retiredAt: new Date() }),
			makeItem({ function: "Item_GiftCard_10", price: 1000 }),
		]);
		await SupplyOfferModel.create({
			currency: "credits",
			deliveryHours: 24,
			endsAt: NEXT_DAY,
			items: [{ itemId: supply, quantity: 1 }],
			price: 500,
			rotation: "deal",
			startsAt: DAY,
			title: "Deal",
		});
		const ordinary = await makeItem({ price: 1000 });
		await ensureDailySales({ now: DAY });
		const { items } = await getDailySales(DAY);
		expect(items.map((i) => i.id)).toEqual([ordinary]);
		expect(await saleOf(staffSale)).toBe(0.5);
		for (const id of [...never, supply]) {
			// biome-ignore lint/performance/noAwaitInLoops: a handful of reads
			expect(await saleOf(id)).toBe(0);
		}
	});
});

describe("a sale set by staff", () => {
	test("wins over the deal and stays when the day ends", async () => {
		const id = await makeItem({ price: 1000 });
		await ensureDailySales({ now: DAY });
		expect((await getDailySales(DAY)).items).toHaveLength(1);
		await setSale(id, 0.5);
		expect((await getDailySales(DAY)).items).toEqual([]);
		await ensureDailySales({ now: NEXT_DAY });
		expect(await saleOf(id)).toBe(0.5);
	});

	test("taking the sale off an item keeps it off for the day", async () => {
		const id = await makeItem({ price: 1000 });
		await ensureDailySales({ now: DAY });
		await setSale(id, 0);
		await ensureDailySales({ now: DAY });
		expect(await saleOf(id)).toBe(0);
	});
});

describe("staff controls", () => {
	test("switching off takes today's discounts off at once; on rolls again", async () => {
		await makeItems(9);
		await ensureDailySales({ now: DAY });
		const off = await updateDailySaleSettings(actor, OFF, { now: DAY });
		expect(off.settings.enabled).toBe(false);
		expect(off.today.items).toEqual([]);
		expect(await onSale()).toBe(0);
		expect((await ensureDailySales({ now: NEXT_DAY })).changed).toBe(false);
		await expect(rerollDailySales(actor, { now: DAY })).rejects.toMatchObject({
			code: "DAILY_SALES_OFF",
		});
		const on = await updateDailySaleSettings(
			actor,
			{ ...DAILY_SALE_DEFAULTS, count: 3 },
			{ now: NEXT_DAY }
		);
		expect(on.today.items).toHaveLength(3);
		expect(
			await ServerLogModel.countDocuments({
				message: { $regex: "changed the daily shop sales" },
			})
		).toBe(2);
	});

	test("two forms open at once: both changes stay, the same setting is refused (#5850)", async () => {
		const seen = DAILY_SALE_DEFAULTS;
		await updateDailySaleSettings(actor, { ...seen, count: 10, seen });
		const both = await updateDailySaleSettings(actor, {
			...seen,
			maxPercent: 30,
			seen,
		});
		expect(both.settings).toEqual({ ...seen, count: 10, maxPercent: 30 });

		const mine = { ...seen, count: 8 };
		await expect(
			updateDailySaleSettings(actor, { ...mine, seen })
		).rejects.toMatchObject({
			code: "CHANGED_MEANWHILE",
			details: { stored: both.settings },
			message: expect.stringContaining("Deals a day is now 10"),
			status: 409,
		});
		expect((await getDailySalesAdmin()).settings).toEqual(both.settings);
		const saved = await updateDailySaleSettings(actor, {
			...both.settings,
			count: 8,
			seen: both.settings,
		});
		expect(saved.settings).toEqual({ ...both.settings, count: 8 });
	});

	test("a reroll replaces today's items", async () => {
		await makeItems(12);
		await ensureDailySales({ now: DAY });
		const before = (await getDailySales(DAY)).items.map((i) => i.id);
		const after = await rerollDailySales(actor, { now: DAY });
		expect(after.today.items).toHaveLength(6);
		expect(after.today.items.some((i) => before.includes(i.id))).toBe(false);
		expect(after.history[0]).toMatchObject({ day: "2031-05-01", rolls: 2 });
		expect(await onSale()).toBe(6);
	});

	test("a category that does not exist is refused", async () => {
		await expect(
			updateDailySaleSettings(actor, {
				...DAILY_SALE_DEFAULTS,
				excludedTypes: ["Nonsense"],
			})
		).rejects.toMatchObject({ code: "UNKNOWN_CATEGORY" });
		expect((await getDailySalesAdmin()).settings).toEqual(DAILY_SALE_DEFAULTS);
	});

	test("leaving out Consumable leaves out its tools and Paint Cans too (#1829)", async () => {
		await makeItem({ price: 999, type: "Paint Can" });
		await makeItem({ price: 999, type: "Strangifier" });
		const trail = await makeItem({ price: 999, type: "Trail" });
		await updateDailySaleSettings(actor, {
			...DAILY_SALE_DEFAULTS,
			excludedTypes: ["Consumable"],
		});
		await ensureDailySales({ now: DAY });
		const { today } = await getDailySalesAdmin(DAY);
		expect(today.items.map((item) => item.id)).toEqual([trail]);
	});
});

describe("day plans", () => {
	test("a pin is on sale that day, a skip is not, and the plan can be cleared", async () => {
		const [pin = "", skip = "", ...rest] = await makeItems(6);
		const view = await putSalePlan(
			actor,
			"2031-05-02",
			{ pins: [pin], skips: [skip] },
			DAY
		);
		expect(view.plans).toMatchObject([
			{ day: "2031-05-02", pins: [{ id: pin }], skips: [{ id: skip }] },
		]);
		await ensureDailySales({ now: NEXT_DAY });
		const { history, today } = await getDailySalesAdmin(NEXT_DAY);
		expect(new Set(today.items.map((i) => i.id))).toEqual(
			new Set([pin, ...rest])
		);
		// The first pin is the headline deal.
		expect(today.items.find((i) => i.id === pin)?.sale).toBe(0.4);
		expect(history[0]?.picks.filter((p) => p.pinned).map((p) => p.id)).toEqual([
			pin,
		]);
		const cleared = await putSalePlan(
			actor,
			"2031-05-02",
			{ pins: [], skips: [] },
			DAY
		);
		expect(cleared.plans).toEqual([]);
	});

	test("what can never be a deal cannot be pinned", async () => {
		const never = await Promise.all([
			makeItem({ function: "Item_GiftCard_10", price: 1000 }),
			makeItem({ medalKey: "test-medal", price: 1000 }),
			makeItem({ price: 0 }),
		]);
		for (const id of never) {
			// biome-ignore lint/performance/noAwaitInLoops: a handful of writes
			await expect(
				putSalePlan(actor, "2031-05-02", { pins: [id], skips: [] }, DAY)
			).rejects.toMatchObject({ code: "NOT_PINNABLE" });
		}
		await makeItem({ name: "Plain Hat", price: 1000 });
		const { items } = await searchSaleItems("plain hat");
		expect(items).toMatchObject([{ blocked: null, price: 1000 }]);
	});

	test("a day that passed, or one too far ahead, is refused", async () => {
		for (const day of ["2031-04-30", "2031-05-16"]) {
			// biome-ignore lint/performance/noAwaitInLoops: two refused writes
			await expect(
				putSalePlan(actor, day, { pins: [], skips: [] }, DAY)
			).rejects.toMatchObject({ code: "PLAN_DAY_OUT_OF_RANGE" });
		}
	});
});

test("settings saved with a deeper discount are held to 40%", async () => {
	await ShopSaleSettingsModel.create({
		...DAILY_SALE_DEFAULTS,
		key: DAILY_SALE_SETTINGS_KEY,
		maxPercent: 75,
		minPercent: 50,
	});
	expect((await getDailySalesAdmin(DAY)).settings).toEqual({
		...DAILY_SALE_DEFAULTS,
		maxPercent: 40,
		minPercent: 40,
	});
});

describe("one price everywhere", () => {
	test("the row, the shop list, the cart, buy now and checkout agree", async () => {
		// 999 cents: every discount has to round the same way.
		const id = await makeItem({ price: 999 });
		await ensureDailySales({ now: DAY });
		const [deal] = (await getDailySales(DAY)).items;
		const price = deal?.salePrice ?? 0;
		expect(deal?.id).toBe(id);
		expect(price).toBe(Math.round(999 * (1 - (deal?.sale ?? 0))));
		expect(price).toBeLessThan(999);

		const list = await listCatalog({
			category: "Any",
			limit: 60,
			order: 1,
			page: 1,
			search: "",
		});
		expect(list.items.find((i) => i.id === id)?.salePrice).toBe(price);

		const buyer = await makeUser({ credits: 10_000 });
		expect((await buyItem(buyer, id, key(), price)).total).toBe(price);
		await addToCart(buyer, id);
		await addToCart(buyer, id);
		const cart = await getCart(buyer);
		expect(cart.total).toBe(price * 2);
		const paid = await checkoutCart(buyer, key(), null, false, cart.total);
		expect(paid.total).toBe(price * 2);
		expect((await profileOf(buyer))?.credits).toBe(10_000 - price * 3);
	});

	test("a deal that ended while the page was open charges nothing", async () => {
		const id = await makeItem({ price: 1000 });
		await ensureDailySales({ now: DAY });
		const shown = (await getDailySales(DAY)).items[0]?.salePrice ?? 0;
		const buyer = await makeUser({ credits: 5000 });
		await addToCart(buyer, id);
		const { total } = await getCart(buyer);
		await updateDailySaleSettings(actor, OFF, { now: DAY });
		const refusal = {
			code: "PRICE_CHANGED",
			details: { currency: "credits", price: 1000 },
			status: 409,
		};
		await expect(buyItem(buyer, id, key(), shown)).rejects.toMatchObject(
			refusal
		);
		await expect(
			checkoutCart(buyer, key(), null, false, total)
		).rejects.toMatchObject(refusal);
		expect((await profileOf(buyer))?.credits).toBe(5000);
		// The cart is kept, and the new price can be paid.
		expect((await getCart(buyer)).count).toBe(1);
		expect((await buyItem(buyer, id, key(), 1000)).total).toBe(1000);
	});

	test("a price that went down is simply charged", async () => {
		const id = await makeItem({ price: 1000, sale: 0.25 });
		const buyer = await makeUser({ credits: 5000 });
		expect((await buyItem(buyer, id, key(), 1000)).total).toBe(750);
	});
});
