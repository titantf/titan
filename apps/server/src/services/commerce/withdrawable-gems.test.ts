// The two parts of a gem balance at the Bank and the Supply Store (#524): a
// withdrawal takes only gems that can be withdrawn and writes how many on the
// order, and a refund or a cancel gives each part its own gems back.
import { beforeAll, beforeEach, describe, expect, test } from "bun:test";
import { BOT_GEMS_HOLD_DAYS } from "@hype/contracts/withdrawal-limits";
import {
	ExchangeOrderModel,
	KeyPaymentModel,
	LedgerEntryModel,
	mongoose,
	NotificationModel,
	ServerLogModel,
	StockModel,
} from "@hype/db";

import { owedBy } from "../tradebot/owed";
import { settleDebt } from "../tradebot/settle-debt";
import { exchangeOverview, getStock, withdrawGems } from "./exchange";
import { processOrders } from "./exchange-admin";
import { cancelWithdrawal } from "./exchange-cancel";
import { confirmMetalOrder } from "./metal-orders";
import { actOnOrder } from "./supply/order-admin";
import { buySupplyOffer, cancelSupplyOrder } from "./supply/orders";
import { key, makeOffer } from "./supply/supply-fixtures";
import {
	makeUser,
	type Oid,
	profileOf,
	race,
	setupTestDb,
} from "./test-helpers";
import { openWithdrawals } from "./testing/open-withdrawals";
import { checkWithdrawals, withdrawalRequirements } from "./withdrawal-rules";

setupTestDb("withdrawable-gems");
beforeAll(openWithdrawals);
beforeEach(async () => {
	await StockModel.deleteMany({});
	await StockModel.create({ priceCents: 5, quantity: 50, type: "refined" });
});

const makePlayer = (gems: number, gemsWithdrawable: number) =>
	makeUser({ gems }, { gemsWithdrawable });

const CLEARED = /cleared a debt of 5000 gems .*paid back/;
const root = { id: new mongoose.Types.ObjectId(), name: "root" };

/** [all gems, the part that can be withdrawn]. */
const partsOf = async (userId: Oid) => {
	const profile = await profileOf(userId);
	return [profile?.gems, profile?.gemsWithdrawable];
};

describe("withdrawing", () => {
	test("the order says how many gems came from the withdrawable part", async () => {
		const player = await makePlayer(5000, 3000);
		const { order } = await withdrawGems(player, 2, key());
		expect(await partsOf(player)).toEqual([3000, 1000]);
		const stored = await ExchangeOrderModel.findById(order.id).lean();
		expect(stored).toMatchObject({ gemsSpent: 2000, gemsWithdrawable: 2000 });
	});

	test("gems for spending here only are refused, with nothing taken", async () => {
		const player = await makePlayer(5000, 1000);
		await expect(withdrawGems(player, 2, key())).rejects.toMatchObject({
			code: "REQUIREMENTS_NOT_MET",
			details: { requirements: [{ have: 1000, key: "gems", need: 2000 }] },
			message:
				"You cannot withdraw this yet. Gems that can be withdrawn. You have 1,000 and need 2,000.",
		});
		expect(await partsOf(player)).toEqual([5000, 1000]);
		expect(await ExchangeOrderModel.countDocuments({ userId: player })).toBe(0);
		expect((await getStock()).refined.quantity).toBe(50);
	});

	test("two requests at once with gems for one make one order", async () => {
		const player = await makePlayer(5000, 1000);
		const { ok } = await race(2, () => withdrawGems(player, 1, key()));
		expect(ok).toHaveLength(1);
		expect(await partsOf(player)).toEqual([4000, 0]);
		expect((await getStock()).refined.quantity).toBe(49);
	});

	test("the Bank page gets both amounts", async () => {
		const player = await makePlayer(5000, 1000);
		expect((await exchangeOverview(player)).wallets).toMatchObject({
			gems: 5000,
			gemsWithdrawable: 1000,
		});
	});
});

describe("the requirement", () => {
	test("the Bank page asks for any at all: items can cost less than 1 refined", async () => {
		const some = await makePlayer(5000, 1);
		const none = await makePlayer(5000, 0);
		expect((await withdrawalRequirements(some)).allowed).toBe(true);
		const { allowed, requirements } = await withdrawalRequirements(none);
		expect(allowed).toBe(false);
		expect(requirements.filter((r) => r.state !== "met")).toEqual([
			{ have: 0, key: "gems", need: 1, state: "missing" },
		]);
	});

	test("an order that exists is judged by its own gems, not by what is left", async () => {
		const userId = await makePlayer(5000, 0);
		const amounts = [2000, 1999, null];
		const lists = await checkWithdrawals(
			amounts.map((gemsWithdrawable) => ({
				gems: 2000,
				order: {
					gemsWithdrawable,
					id: new mongoose.Types.ObjectId(),
					placedAt: new Date(),
				},
				refined: 2,
				userId,
			})),
			new Map(),
			new Date()
		);
		expect(
			lists.map((list) => list.find((r) => r.key === "gems")?.state)
		).toEqual(["met", "missing", "unknown"]);
	});
});

/** One order that exists: which of the two rules about bot gems it meets. */
const ruleNow = async (
	userId: Oid,
	order: { id: string; placedAt?: Date },
	rule: "gems" | "newGems"
) => {
	const [list] = await checkWithdrawals(
		[
			{
				gems: 2000,
				order: {
					gemsWithdrawable: 2000,
					id: order.id,
					placedAt: order.placedAt ?? new Date(),
				},
				refined: 2,
				userId,
			},
		],
		new Map(),
		new Date()
	);
	return list?.find((r) => r.key === rule)?.state;
};

describe("gems bought with TF2 items in the last 7 days", () => {
	const HOLD = BOT_GEMS_HOLD_DAYS * 86_400_000;
	const paid = (userId: Oid, ago: number, product = "gems") =>
		KeyPaymentModel.collection.insertOne({
			createdAt: new Date(Date.now() - ago),
			orderId: new mongoose.Types.ObjectId(),
			product,
			tradeOfferId: crypto.randomUUID(),
			userId,
		});

	test("no withdrawal, and the player reads when there can be one", async () => {
		const player = await makePlayer(5000, 5000);
		// Two hours of the wait are left.
		await paid(player, HOLD - 2 * 3_600_000 + 60_000);
		await expect(withdrawGems(player, 1, key())).rejects.toMatchObject({
			code: "REQUIREMENTS_NOT_MET",
			details: {
				requirements: [{ have: 2, key: "newGems", need: BOT_GEMS_HOLD_DAYS }],
			},
			message: expect.stringContaining("You can withdraw in 2 hours."),
		});
		expect(await partsOf(player)).toEqual([5000, 5000]);
	});

	test("older ones, and credits from the bot, stop nothing", async () => {
		const player = await makePlayer(5000, 5000);
		await paid(player, HOLD);
		await paid(player, 1000, "credits");
		const { requirements } = await withdrawalRequirements(player);
		expect(requirements.map((r) => r.key)).not.toContain("newGems");
		await withdrawGems(player, 1, key());
		expect(await partsOf(player)).toEqual([4000, 4000]);
	});

	test("an order waits for what was bought before it, not after", async () => {
		const player = await makePlayer(5000, 5000);
		const { order } = await withdrawGems(player, 2, key());
		await paid(player, 60_000);
		const before = new Date(Date.now() - 120_000);
		expect(
			await ruleNow(player, { id: order.id, placedAt: before }, "newGems")
		).toBeUndefined();
		expect(await ruleNow(player, order, "newGems")).toBe("missing");
	});

	/** Gems for a metal order that staff confirmed, this long ago. */
	const confirmed = async (userId: Oid, ago: number) => {
		const waiting = await ExchangeOrderModel.create({
			amount: 900,
			metalRefined: 1,
			status: "awaiting_trade",
			type: "Buy Gems",
			userId,
		});
		await confirmMetalOrder(String(waiting._id), root);
		// The ledger keeps its dates: only the driver itself can move one back.
		await LedgerEntryModel.collection.updateOne(
			{ reason: "exchange.buy", refId: String(waiting._id), userId },
			{ $set: { createdAt: new Date(Date.now() - ago) } }
		);
	};

	test("a metal order that staff confirmed waits just as long", async () => {
		const player = await makePlayer(5000, 5000);
		await confirmed(player, HOLD - 2 * 3_600_000 + 60_000);
		expect(await partsOf(player)).toEqual([5900, 5900]);
		await expect(withdrawGems(player, 1, key())).rejects.toMatchObject({
			code: "REQUIREMENTS_NOT_MET",
			details: {
				requirements: [{ have: 2, key: "newGems", need: BOT_GEMS_HOLD_DAYS }],
			},
		});
		expect(await partsOf(player)).toEqual([5900, 5900]);
	});

	test("one that staff confirmed longer ago, or later than the order, stops nothing", async () => {
		const player = await makePlayer(5000, 5000);
		await confirmed(player, HOLD);
		const { order } = await withdrawGems(player, 2, key());
		await confirmed(player, 60_000);
		const before = new Date(Date.now() - 120_000);
		expect(
			await ruleNow(player, { id: order.id, placedAt: before }, "newGems")
		).toBeUndefined();
		expect(await ruleNow(player, order, "newGems")).toBe("missing");
	});
});

describe("a payment that was taken back", () => {
	/** The player had spent this much of it already. */
	const owes = (
		userId: Oid,
		owed: number,
		currency: "credits" | "gems" = "gems",
		reason = "exchange.bot-reversed-owed"
	) =>
		LedgerEntryModel.create({
			balanceAfter: 0,
			currency,
			delta: 0,
			meta: { owed },
			reason,
			userId,
		});

	test("what is owed cannot be withdrawn", async () => {
		const player = await makePlayer(5000, 5000);
		await owes(player, 9000, "credits");
		await owes(player, 4500);
		await expect(withdrawGems(player, 1, key())).rejects.toMatchObject({
			code: "REQUIREMENTS_NOT_MET",
			details: { requirements: [{ have: 500, key: "gems", need: 1000 }] },
		});
		expect(await partsOf(player)).toEqual([5000, 5000]);
	});

	test("it stops an order placed before, at the check before sending", async () => {
		const player = await makePlayer(5000, 5000);
		const { order } = await withdrawGems(player, 2, key());
		expect(await ruleNow(player, order, "gems")).toBe("met");
		await owes(player, 1);
		expect(await ruleNow(player, order, "gems")).toBe("missing");
	});

	test("it stops an order placed in between, also when nothing is owed", async () => {
		const player = await makePlayer(5000, 5000);
		const { order } = await withdrawGems(player, 2, key());
		const placedAt = new Date();
		const reversed = (from: number, to: number) =>
			KeyPaymentModel.collection.insertOne({
				createdAt: new Date(placedAt.getTime() + from),
				orderId: new mongoose.Types.ObjectId(),
				product: "gems",
				refund: { flaggedAt: new Date(placedAt.getTime() + to), owedAmount: 0 },
				tradeOfferId: crypto.randomUUID(),
				userId: player,
			});
		const now = { id: order.id, placedAt };
		await reversed(-9000, -5000);
		await reversed(5000, 9000);
		expect(await ruleNow(player, now, "gems")).toBe("met");
		await reversed(-9000, 5000);
		expect(await ruleNow(player, now, "gems")).toBe("missing");
	});

	test("gems that come back pay it first, and a rest stays open", async () => {
		const player = await makePlayer(5000, 5000);
		const { order: first } = await withdrawGems(player, 2, key());
		const { order: second } = await withdrawGems(player, 2, key());
		await owes(player, 500);
		await owes(player, 3000);
		await owes(player, 900, "credits");
		await processOrders("refund", { orderId: first.id }, root);
		expect(await partsOf(player)).toEqual([1000, 1000]);
		const between = await owedBy([player]);
		expect(between(player, "gems")).toBe(1500);
		expect(await cancelWithdrawal(player, second.id)).toMatchObject({
			gems: 1500,
			refundedGems: 500,
		});
		expect(await partsOf(player)).toEqual([1500, 1500]);
		const after = await owedBy([player]);
		expect([after(player, "gems"), after(player, "credits")]).toEqual([0, 900]);
	});

	test("so do gems of a cancelled Supply Store order, once", async () => {
		const player = await makePlayer(1000, 1000);
		const price = { currency: "gems" as const, price: 700 };
		const offerId = await makeOffer(price);
		const { order } = await buySupplyOffer(player, offerId, price, key());
		await owes(player, 500);
		expect((await cancelSupplyOrder(player, order.id)).refunded).toBe(200);
		expect((await cancelSupplyOrder(player, order.id)).refunded).toBe(0);
		expect(await partsOf(player)).toEqual([500, 500]);
		expect((await owedBy([player]))(player, "gems")).toBe(0);
	});

	test("and of one that staff refunded: the notice says so, a rest stays open", async () => {
		const player = await makePlayer(1000, 1000);
		const price = { currency: "gems" as const, price: 700 };
		const offerId = await makeOffer(price);
		const { order } = await buySupplyOffer(player, offerId, price, key());
		await owes(player, 900);
		await actOnOrder("refund", order.id, root, "out of stock");
		expect(await partsOf(player)).toEqual([300, 300]);
		expect((await owedBy([player]))(player, "gems")).toBe(200);
		const notice = await NotificationModel.findOne({
			recipientId: player,
			type: "supply.refunded",
		}).lean();
		expect(notice?.message).toEndWith(
			"700 gems went back to your balance. 700 gems of that paid what you still owed for a payment that was taken back."
		);
	});

	test("an order paid in credits pays no gems that are owed", async () => {
		const player = await makeUser({ credits: 500, gems: 50 });
		const price = { currency: "credits" as const, price: 500 };
		const offerId = await makeOffer(price);
		const { order } = await buySupplyOffer(player, offerId, price, key());
		await owes(player, 100);
		expect((await cancelSupplyOrder(player, order.id)).refunded).toBe(500);
		expect(await profileOf(player)).toMatchObject({ credits: 500, gems: 50 });
		expect((await owedBy([player]))(player, "gems")).toBe(100);
	});

	test("a card payment that was refunded counts the same", async () => {
		const player = await makePlayer(5000, 5000);
		await owes(player, 3000, "gems", "exchange.card-refunded-owed");
		await owes(player, 1500);
		await expect(withdrawGems(player, 1, key())).rejects.toMatchObject({
			details: { requirements: [{ have: 500, key: "gems", need: 1000 }] },
		});
	});

	test("root clears it in one currency; a later one counts again", async () => {
		const player = await makePlayer(5000, 5000);
		await owes(player, 700, "credits");
		await owes(player, 3000);
		await owes(player, 2000, "gems", "exchange.card-refunded-owed");
		const input = {
			currency: "gems" as const,
			reason: "paid back",
			userId: String(player),
		};
		expect(await settleDebt(input, root)).toEqual({ settled: 5000 });
		await expect(settleDebt(input, root)).rejects.toMatchObject({
			code: "NOTHING_OWED",
		});
		const owed = await owedBy([player]);
		expect([owed(player, "gems"), owed(player, "credits")]).toEqual([0, 700]);
		expect(
			await ServerLogModel.countDocuments({
				actorId: root.id,
				message: CLEARED,
			})
		).toBe(1);
		await withdrawGems(player, 1, key());
		expect(await partsOf(player)).toEqual([4000, 4000]);
		await owes(player, 4000);
		await expect(withdrawGems(player, 1, key())).rejects.toMatchObject({
			code: "REQUIREMENTS_NOT_MET",
		});
	});

	test("nobody clears their own", async () => {
		const player = await makePlayer(0, 0);
		await owes(player, 10);
		await expect(
			settleDebt(
				{ currency: "gems", reason: "mine", userId: String(player) },
				{ id: player, name: "root" }
			)
		).rejects.toMatchObject({ code: "DEBT_OWN", status: 403 });
	});
});

describe("giving gems back", () => {
	test("a cancelled withdrawal can be withdrawn again", async () => {
		const player = await makePlayer(5000, 2000);
		const { order } = await withdrawGems(player, 2, key());
		await cancelWithdrawal(player, order.id);
		await cancelWithdrawal(player, order.id);
		expect(await partsOf(player)).toEqual([5000, 2000]);
	});

	test("so can one that staff refunded", async () => {
		const player = await makePlayer(5000, 2000);
		const { order } = await withdrawGems(player, 2, key());
		await processOrders("refund", { orderId: order.id }, root);
		expect(await partsOf(player)).toEqual([5000, 2000]);
	});

	test("a cancelled Supply Store order gives each part its own gems", async () => {
		const player = await makePlayer(1000, 600);
		const price = { currency: "gems" as const, price: 700 };
		const offerId = await makeOffer(price);
		const { order } = await buySupplyOffer(player, offerId, price, key());
		expect(await partsOf(player)).toEqual([300, 300]);
		await cancelSupplyOrder(player, order.id);
		expect(await partsOf(player)).toEqual([1000, 600]);
	});
});
