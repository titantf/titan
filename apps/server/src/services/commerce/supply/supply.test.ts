// Supply Store, buying: charged once (replay, double click), limited stock is
// never oversold, the per-player limit holds under concurrency, the sale
// window edges, the confirmed price, the wallet a buy charges, the 1 day
// delivery floor, and what a failed buy leaves behind.
import { describe, expect, test } from "bun:test";

import { SUPPLY_ORDER_STATUSES } from "@hype/contracts/supply";
import {
	InventoryItemModel,
	ShopPurchaseModel,
	StoreItemModel,
	SUPPLY_ORDER_STATUS_VALUES,
	SupplyBuyerCountModel,
	SupplyOrderModel,
} from "@hype/db";

import {
	makeItem,
	makeUser,
	profileOf,
	race,
	setupTestDb,
} from "../test-helpers";
import { offerState } from "./dto";
import { supplyPage } from "./offers";
import { buySupplyOffer } from "./orders";
import {
	codeOf,
	HOUR,
	isConflict,
	key,
	ledgerSumOf,
	makeOffer,
	offerOf,
	ordersOf,
} from "./supply-fixtures";

setupTestDb("supply");

const credits = { currency: "credits" as const, price: 500 };

describe("contract", () => {
	test("order statuses match the mongoose enum", () => {
		expect([...SUPPLY_ORDER_STATUSES]).toEqual([...SUPPLY_ORDER_STATUS_VALUES]);
	});
});

describe("buying an offer", () => {
	test("charges the price once, queues the order and grants nothing yet", async () => {
		const u = await makeUser({ credits: 2000 });
		const offerId = await makeOffer({ deliveryHours: 48, stock: 10 });
		const now = new Date();
		const res = await buySupplyOffer(u, offerId, credits, key(), now);
		expect(res.replayed).toBe(false);
		expect(res.order.status).toBe("queued");
		expect(res.order.price).toBe(500);
		expect(res.order.recipient).toBeNull();
		expect(new Date(res.order.deliverAt).getTime()).toBe(
			now.getTime() + 48 * HOUR
		);
		expect((await profileOf(u))?.credits).toBe(1500);
		expect(await InventoryItemModel.countDocuments({ userId: u })).toBe(0);
		expect((await offerOf(offerId))?.stockRemaining).toBe(9);
		const [order] = await ordersOf(u);
		expect(order?.stockTaken).toBe(true);
		const purchase = await ShopPurchaseModel.findById(order?.purchaseId).lean();
		expect(purchase?.kind).toBe("supply");
		expect(purchase?.total).toBe(500);
		// The ledger holds exactly the price for this order.
		expect(await ledgerSumOf(order as NonNullable<typeof order>)).toBe(-500);
	});

	test("a replay of the same request returns the first order and charges nothing", async () => {
		const u = await makeUser({ credits: 2000 });
		const offerId = await makeOffer({ stock: 3 });
		const requestId = key();
		const first = await buySupplyOffer(u, offerId, credits, requestId);
		const again = await buySupplyOffer(u, offerId, credits, requestId);
		expect(again.replayed).toBe(true);
		expect(again.order.id).toBe(first.order.id);
		expect((await profileOf(u))?.credits).toBe(1500);
		expect(await SupplyOrderModel.countDocuments({ buyerId: u })).toBe(1);
		expect((await offerOf(offerId))?.stockRemaining).toBe(2);
	});

	test("a double click (same request, at once) charges once", async () => {
		const u = await makeUser({ credits: 2000 });
		const offerId = await makeOffer({ stock: 5 });
		const requestId = key();
		const { ok, failed } = await race(4, () =>
			buySupplyOffer(u, offerId, credits, requestId)
		);
		// Losers either replay the winner's order or give up on write conflicts.
		expect(failed.every(isConflict)).toBe(true);
		expect(new Set(ok.map((r) => r.order.id)).size).toBe(1);
		expect((await profileOf(u))?.credits).toBe(1500);
		expect(await SupplyOrderModel.countDocuments({ buyerId: u })).toBe(1);
		expect(await ShopPurchaseModel.countDocuments({ userId: u })).toBe(1);
		expect((await offerOf(offerId))?.stockRemaining).toBe(4);
	});

	test("the same request id for another offer is refused, not replayed", async () => {
		const u = await makeUser({ credits: 2000 });
		const a = await makeOffer();
		const b = await makeOffer();
		const requestId = key();
		await buySupplyOffer(u, a, credits, requestId);
		await expect(
			buySupplyOffer(u, b, credits, requestId)
		).rejects.toMatchObject({ code: "IDEMPOTENCY_KEY_REUSED" });
		expect((await profileOf(u))?.credits).toBe(1500);
	});

	test("50 buyers at once on a stock of 5: never oversold, every sale charged once", async () => {
		const offerId = await makeOffer({ stock: 5 });
		const buyers = await Promise.all(
			Array.from({ length: 50 }, () => makeUser({ credits: 500 }))
		);
		const { ok, failed } = await race(50, (i) =>
			buySupplyOffer(
				buyers[i] as (typeof buyers)[number],
				offerId,
				credits,
				key()
			)
		);
		expect(ok.length).toBeLessThanOrEqual(5);
		for (const error of failed) {
			expect(codeOf(error) === "SOLD_OUT" || isConflict(error)).toBe(true);
		}
		const after = await offerOf(offerId);
		expect(after?.stockRemaining).toBe(5 - ok.length);
		expect(await SupplyOrderModel.countDocuments({ offerId })).toBe(ok.length);
		// Whoever conflicted out can still buy what is left; then it is sold out.
		const late = await Promise.all(
			Array.from({ length: 6 }, () => makeUser({ credits: 500 }))
		);
		for (const u of late) {
			// biome-ignore lint/performance/noAwaitInLoops: fill the stock one by one
			await buySupplyOffer(u, offerId, credits, key()).catch((error) => {
				expect(codeOf(error)).toBe("SOLD_OUT");
			});
		}
		const done = await offerOf(offerId);
		expect(done?.stockRemaining).toBe(0);
		expect(done?.soldOutAt).toBeInstanceOf(Date);
		expect(await SupplyOrderModel.countDocuments({ offerId })).toBe(5);
		// Exactly five players paid, 500 each; nobody else was charged.
		const everyone = [...buyers, ...late];
		const balances = await Promise.all(everyone.map((u) => profileOf(u)));
		const paid = balances.filter((p) => p?.credits === 0).length;
		expect(paid).toBe(5);
		expect(balances.filter((p) => p?.credits === 500).length).toBe(
			everyone.length - 5
		);
		expect(
			await ShopPurchaseModel.countDocuments({
				kind: "supply",
				total: 500,
				userId: { $in: everyone },
			})
		).toBe(5);
	});

	test("many buyers of an unlimited offer at once all succeed", async () => {
		const offerId = await makeOffer();
		const buyers = await Promise.all(
			Array.from({ length: 20 }, () => makeUser({ credits: 500 }))
		);
		const { ok } = await race(20, (i) =>
			buySupplyOffer(
				buyers[i] as (typeof buyers)[number],
				offerId,
				credits,
				key()
			)
		);
		expect(ok).toHaveLength(20);
		expect(await SupplyOrderModel.countDocuments({ offerId })).toBe(20);
	});

	test("not enough credits: nothing charged, the stock unit and the limit slot stay", async () => {
		const u = await makeUser({ credits: 499 });
		const offerId = await makeOffer({ perPlayerLimit: 1, stock: 2 });
		await expect(
			buySupplyOffer(u, offerId, credits, key())
		).rejects.toMatchObject({ code: "INSUFFICIENT_FUNDS" });
		expect((await profileOf(u))?.credits).toBe(499);
		expect((await offerOf(offerId))?.stockRemaining).toBe(2);
		expect(await SupplyOrderModel.countDocuments({ buyerId: u })).toBe(0);
		const counter = await SupplyBuyerCountModel.findOne({ userId: u }).lean();
		expect(counter?.count ?? 0).toBe(0);
	});

	test("a price staff changed after the player confirmed is refused", async () => {
		const u = await makeUser({ credits: 5000 });
		const offerId = await makeOffer({ price: 900 });
		await expect(
			buySupplyOffer(u, offerId, credits, key())
		).rejects.toMatchObject({ code: "PRICE_CHANGED" });
		await expect(
			buySupplyOffer(u, offerId, { currency: "gems", price: 900 }, key())
		).rejects.toMatchObject({ code: "PRICE_CHANGED" });
		expect((await profileOf(u))?.credits).toBe(5000);
	});

	test("a gems offer debits gems, not credits", async () => {
		const u = await makeUser({ credits: 100, gems: 300 });
		const offerId = await makeOffer({ currency: "gems", price: 250 });
		const res = await buySupplyOffer(
			u,
			offerId,
			{ currency: "gems", price: 250 },
			key()
		);
		const p = await profileOf(u);
		expect(p?.gems).toBe(50);
		expect(p?.credits).toBe(100);
		expect(res.order.currency).toBe("gems");
		expect(res.order.price).toBe(250);
	});

	test("a gems offer refuses a buyer short of gems, whatever their credits", async () => {
		const u = await makeUser({ credits: 1_000_000, gems: 100 });
		const offerId = await makeOffer({ currency: "gems", price: 250, stock: 5 });
		await expect(
			buySupplyOffer(u, offerId, { currency: "gems", price: 250 }, key())
		).rejects.toMatchObject({ code: "INSUFFICIENT_FUNDS" });
		const p = await profileOf(u);
		expect(p?.gems).toBe(100);
		expect(p?.credits).toBe(1_000_000);
		expect((await offerOf(offerId))?.stockRemaining).toBe(5);
	});
});

describe("per-player limit", () => {
	test("the third order of a limit of 2 is refused", async () => {
		const u = await makeUser({ credits: 5000 });
		const offerId = await makeOffer({ perPlayerLimit: 2 });
		await buySupplyOffer(u, offerId, credits, key());
		await buySupplyOffer(u, offerId, credits, key());
		await expect(
			buySupplyOffer(u, offerId, credits, key())
		).rejects.toMatchObject({ code: "LIMIT_REACHED" });
		expect((await profileOf(u))?.credits).toBe(4000);
		const page = await supplyPage(u);
		expect(page.offers.find((o) => o.id === offerId)?.bought).toBe(2);
	});

	test("8 orders at once with a limit of 1: one order, one charge", async () => {
		const u = await makeUser({ credits: 5000 });
		const offerId = await makeOffer({ perPlayerLimit: 1 });
		const { ok, failed } = await race(8, () =>
			buySupplyOffer(u, offerId, credits, key())
		);
		expect(ok.length).toBeLessThanOrEqual(1);
		for (const error of failed) {
			expect(codeOf(error) === "LIMIT_REACHED" || isConflict(error)).toBe(true);
		}
		expect(await SupplyOrderModel.countDocuments({ buyerId: u })).toBe(
			ok.length
		);
		expect((await profileOf(u))?.credits).toBe(5000 - 500 * ok.length);
	});

	test("the limit is per buyer: another player can still order", async () => {
		const a = await makeUser({ credits: 500 });
		const b = await makeUser({ credits: 500 });
		const offerId = await makeOffer({ perPlayerLimit: 1 });
		await buySupplyOffer(a, offerId, credits, key());
		await buySupplyOffer(b, offerId, credits, key());
		expect(await SupplyOrderModel.countDocuments({ offerId })).toBe(2);
	});
});

describe("sale window (UTC instants, start inclusive, end exclusive)", () => {
	const startsAt = new Date("2027-03-01T12:00:00.000Z");
	const endsAt = new Date("2027-03-02T12:00:00.000Z");
	const at = (iso: string) => new Date(iso);

	test("one millisecond before the start: not on sale yet", async () => {
		const u = await makeUser({ credits: 1000 });
		const offerId = await makeOffer({ endsAt, startsAt });
		await expect(
			buySupplyOffer(u, offerId, credits, key(), at("2027-03-01T11:59:59.999Z"))
		).rejects.toMatchObject({ code: "NOT_ON_SALE_YET" });
		expect((await profileOf(u))?.credits).toBe(1000);
	});

	test("at the start and one millisecond before the end: on sale", async () => {
		const u = await makeUser({ credits: 1000 });
		const offerId = await makeOffer({ endsAt, startsAt });
		await buySupplyOffer(u, offerId, credits, key(), startsAt);
		await buySupplyOffer(
			u,
			offerId,
			credits,
			key(),
			at("2027-03-02T11:59:59.999Z")
		);
		expect((await profileOf(u))?.credits).toBe(0);
	});

	test("at the end: ended", async () => {
		const u = await makeUser({ credits: 1000 });
		const offerId = await makeOffer({ endsAt, startsAt });
		await expect(
			buySupplyOffer(u, offerId, credits, key(), endsAt)
		).rejects.toMatchObject({ code: "SALE_ENDED" });
		expect((await profileOf(u))?.credits).toBe(1000);
	});

	test("the derived state follows the same edges; sold out wins over ended", async () => {
		const offerId = await makeOffer({ endsAt, startsAt, stock: 1 });
		const offer = (await offerOf(offerId)) as unknown as Parameters<
			typeof offerState
		>[0];
		expect(offerState(offer, at("2027-03-01T11:59:59.999Z"))).toBe("scheduled");
		expect(offerState(offer, startsAt)).toBe("live");
		expect(offerState(offer, endsAt)).toBe("ended");
		expect(offerState({ ...offer, stockRemaining: 0 }, endsAt)).toBe(
			"sold_out"
		);
	});

	test("ended before it opened: over at once, and players never see it (#5320)", async () => {
		const early = at("2027-03-01T11:00:00Z");
		const [ended, planned] = [
			await makeOffer({ endsAt: early, startsAt }),
			await makeOffer({ endsAt, startsAt }),
		];
		const offer = (await offerOf(ended)) as unknown as Parameters<
			typeof offerState
		>[0];
		for (const now of [early, startsAt]) {
			expect(offerState(offer, now)).toBe("ended");
			// biome-ignore lint/performance/noAwaitInLoops: one moment at a time
			const { offers } = await supplyPage(null, now);
			const ids = offers.map(({ id }) => id);
			expect(ids).toContain(planned);
			expect(ids).not.toContain(ended);
		}
	});
});

describe("sale rules of the items in an offer (#5185)", () => {
	test("Titan+ only is said, and too few copies left is sold out", async () => {
		const offerWith = async (fields: Record<string, unknown>, quantity = 1) =>
			await makeOffer({
				items: [{ itemId: await makeItem(fields), quantity }],
				stock: 5,
			});
		const plain = await offerWith({});
		const plus = await offerWith({ plusOnly: true });
		const enough = await offerWith({ limitSold: 1, shopLimit: 3 }, 2);
		const short = await offerWith({ limitSold: 2, shopLimit: 3 }, 2);
		const { offers } = await supplyPage(null);
		const seen = new Map(offers.map((o) => [o.id, [o.state, o.plusOnly]]));
		expect(seen.get(plain)).toEqual(["live", undefined]);
		expect(seen.get(plus)).toEqual(["live", true]);
		expect(seen.get(enough)).toEqual(["live", undefined]);
		expect(seen.get(short)).toEqual(["sold_out", undefined]);
		const shelf = await supplyPage(null, new Date(), { limitedOnly: true });
		const onShelf = new Set(shelf.offers.map(({ id }) => id));
		expect(
			[plain, plus, enough, short].filter((id) => onShelf.has(id))
		).toEqual([plain, plus, enough]);
	});
});

describe("the page's one read (#1459)", () => {
	test("each offer has its own items and only the viewer's own orders", async () => {
		const [a, b] = [
			await makeUser({ credits: 5000 }),
			await makeUser({ credits: 5000 }),
		];
		const shared = await makeItem({ name: "Shared hat" });
		const gone = await makeItem({ name: "Removed hat" });
		const pair = await makeOffer({
			items: [
				{ itemId: gone, quantity: 2 },
				{ itemId: shared, quantity: 1 },
			],
		});
		const single = await makeOffer({
			items: [{ itemId: shared, quantity: 3 }],
		});
		await StoreItemModel.deleteOne({ _id: gone });
		await buySupplyOffer(a, single, credits, key());
		await buySupplyOffer(b, single, credits, key());
		await buySupplyOffer(b, single, credits, key());
		const seenBy = async (viewer: string | null) =>
			new Map(
				(await supplyPage(viewer)).offers.map((o) => [
					o.id,
					{ bought: o.bought, items: o.items.map((i) => [i.name, i.quantity]) },
				])
			);
		const pairItems = [
			["Unknown item", 2],
			["Shared hat", 1],
		];
		const forA = await seenBy(String(a));
		expect(forA.get(pair)).toEqual({ bought: 0, items: pairItems });
		expect(forA.get(single)).toEqual({
			bought: 1,
			items: [["Shared hat", 3]],
		});
		expect((await seenBy(String(b))).get(single)?.bought).toBe(2);
		const signedOut = await seenBy(null);
		expect(signedOut.get(pair)).toEqual({ bought: 0, items: pairItems });
		expect(signedOut.get(single)?.bought).toBe(0);
	});
});

describe("no instant delivery", () => {
	test("an offer saved at 0 hours before the floor still takes a day", async () => {
		const u = await makeUser({ credits: 1000 });
		const itemId = await makeItem({ price: 2000 });
		const offerId = await makeOffer({
			deliveryHours: 0,
			items: [{ itemId, quantity: 2 }],
		});
		const now = new Date();
		const res = await buySupplyOffer(u, offerId, credits, key(), now);
		expect(res.order.status).toBe("queued");
		expect(new Date(res.order.deliverAt).getTime()).toBe(
			now.getTime() + 24 * HOUR
		);
		expect(await InventoryItemModel.countDocuments({ userId: u })).toBe(0);
	});
});
