// Supply Store: the one place an order becomes items, and the one place its
// money goes back.
//
// Both start with a conditional update on the order's status inside the
// caller's transaction, so each happens at most once per order: the delivery
// job, a staff "deliver now", a player's cancel and a staff refund all race on
// the same document, and the loser's update matches
// nothing (or its transaction is retried and then matches nothing).
import type { SupplyOrderStatus } from "@hype/contracts/supply";
import {
	ProfileModel,
	StoreItemModel,
	SupplyBuyerCountModel,
	SupplyOfferModel,
	SupplyOrderModel,
} from "@hype/db";
import { withTransaction } from "@hype/db/lib/tx";
import { credit } from "@hype/db/lib/wallet";

import { logEvent } from "../../../lib/request-log";
import { notify } from "../../core/notifications";
import { grantItems, type ItemCause } from "../../inventory";
import { gemHoldUntil } from "../../market/item-hold";
import { transferBlocked } from "../../market/transfer-guard";
import { eitherBlocked } from "../../social/block-checks";
import { collectDebt, debtPaidText } from "../../tradebot/collect-debt";
import { SELL_GEM_CREDIT_CENTS } from "../constants";
import { dayKey } from "../daily-sales-pick";
import { CommerceError } from "../errors";
import { returnCopies } from "../sale-rules";
import { sortBy } from "../sort";
import type { ClientSession, ObjectId } from "../types";
import type { Id, OrderLean } from "./dto";

/** Due orders one job run delivers (the next run takes the rest). */
const DELIVERY_BATCH = 200;

/** "2 × Sandvich, 1 × Fire Trail" */
export const describeLines = (
	items: Pick<OrderLean["items"][number], "name" | "quantity">[]
): string => items.map((l) => `${l.quantity} × ${l.name ?? "item"}`).join(", ");

/**
 * Credit value of what one unit of the order cost, in cents (gems at the
 * rate they sell for). Stored on each granted inventory row, where it caps
 * the 60% shop buy-back: selling supply goods back never returns more than
 * 60% of what was paid for them.
 */
export function unitPaidCents(
	order: Pick<OrderLean, "currency" | "items" | "price">
): number {
	const units = order.items.reduce((n, l) => n + l.quantity, 0);
	const cents =
		order.currency === "gems"
			? order.price * SELL_GEM_CREDIT_CENTS
			: order.price;
	return units > 0 ? Math.floor(cents / units) : 0;
}

interface PartyRow {
	name?: string | null;
	steamId: string;
	userId: Id;
}

async function notifyArrival(
	order: OrderLean,
	parties: Map<string, PartyRow>,
	session: ClientSession
): Promise<void> {
	const what = `${order.title ?? "Supply order"} (${describeLines(order.items)})`;
	const payload = {
		offerId: String(order.offerId),
		orderId: String(order._id),
	};
	const gift = String(order.recipientId) !== String(order.buyerId);
	if (!gift) {
		await notify(
			{
				category: "store",
				href: "/supply/orders",
				message: `Your supply order arrived: ${what}. It is in your inventory.`,
				payload,
				recipientId: order.buyerId,
				title: "Supply order arrived",
				type: "supply.delivered",
			},
			session
		);
		return;
	}
	const buyerName = parties.get(String(order.buyerId))?.name || "A player";
	const recipientName =
		parties.get(String(order.recipientId))?.name || "the player you chose";
	await notify(
		{
			category: "store",
			href: "/inventory",
			message: `${buyerName} sent you a supply order: ${what}. It is in your inventory.`,
			payload,
			recipientId: order.recipientId,
			senderId: order.buyerId,
			title: "Supply delivery",
			type: "supply.gift",
		},
		session
	);
	await notify(
		{
			category: "store",
			href: "/supply/orders",
			message: `Your supply order for ${recipientName} arrived: ${what}.`,
			payload,
			recipientId: order.buyerId,
			title: "Supply order arrived",
			type: "supply.delivered",
		},
		session
	);
}

/**
 * Whether a gift may no longer go from its buyer to its recipient: a ban, a
 * trade ban or a block that came after the order. The order itself asked the
 * same rules (../purchase.ts), days before the delivery.
 */
async function giftStopped(
	order: OrderLean,
	parties: Map<string, PartyRow>,
	now: Date,
	session: ClientSession
): Promise<boolean> {
	const { buyerId, recipientId } = order;
	if (String(buyerId) === String(recipientId)) {
		return false;
	}
	const stopped = await transferBlocked(
		[buyerId, recipientId].map((userId) => ({
			steamId: parties.get(String(userId))?.steamId,
			userId,
		})),
		now,
		session
	);
	return stopped.some(Boolean) || (await eitherBlocked(buyerId, recipientId));
}

export interface DeliverOptions {
	/** Only deliver when the delivery time has come (the job). */
	dueBy?: Date;
	/** Statuses the order may be delivered from. */
	from: SupplyOrderStatus[];
	now: Date;
	/** Staff "deliver now": recorded on the order, and goes past a ban or a block. */
	staff?: { id: Id; reason: string };
}

/**
 * Move one order to `delivered` and put its items into the recipient's
 * inventory, in the caller's transaction. Returns null, granting nothing,
 * when the order is not (or no longer) in a deliverable status.
 */
export async function deliverOrder(
	orderId: Id,
	session: ClientSession,
	options: DeliverOptions
): Promise<OrderLean | null> {
	const order = await SupplyOrderModel.findOneAndUpdate(
		{
			_id: orderId,
			status: { $in: options.from },
			...(options.dueBy ? { deliverAt: { $lte: options.dueBy } } : {}),
		},
		{
			$set: {
				deliveredAt: options.now,
				status: "delivered",
				...(options.staff
					? {
							handledAt: options.now,
							handledById: options.staff.id,
							reason: options.staff.reason,
						}
					: {}),
			},
		},
		{ returnDocument: "after", session }
	).lean<OrderLean>();
	if (!order) {
		return null;
	}
	const rows = await ProfileModel.find(
		{ userId: { $in: [order.buyerId, order.recipientId] } },
		"userId steamId name",
		{ session }
	).lean<PartyRow[]>();
	const parties = new Map(rows.map((p) => [String(p.userId), p]));
	const recipient = parties.get(String(order.recipientId));
	if (!recipient) {
		throw new CommerceError(
			409,
			"RECIPIENT_GONE",
			"The player this order goes to no longer exists"
		);
	}
	if (
		!options.staff &&
		(await giftStopped(order, parties, options.now, session))
	) {
		throw new CommerceError(
			409,
			"GIFT_STOPPED",
			"A ban or a block came between the two players of this order"
		);
	}
	const itemIds = [...new Set(order.items.map((l) => String(l.itemId)))];
	const known = await StoreItemModel.countDocuments(
		{ _id: { $in: itemIds } },
		{ session }
	);
	if (known !== itemIds.length) {
		throw new CommerceError(
			409,
			"ITEM_GONE",
			"An item of this order no longer exists"
		);
	}
	const paidPrice = unitPaidCents(order);
	const heldUntil =
		order.currency === "gems"
			? await gemHoldUntil(order.buyerId, order.orderedAt, session)
			: undefined;
	const ref = { id: String(order._id), type: "SupplyOrder" };
	// An order for another player is the buyer's gift (#1106): the copies
	// carry the gift origin and the drops feed shows them as a gift, unless
	// the buyer kept it off the feed (#1061).
	const cause: ItemCause =
		String(order.recipientId) === String(order.buyerId)
			? { origin: "shop", ref }
			: {
					actorId: order.buyerId,
					giftVia: "supply",
					origin: "gift",
					ref,
					...(order.offFeed ? { feed: false } : {}),
				};
	const inventoryIds: ObjectId[] = [];
	for (const line of order.items) {
		// biome-ignore lint/performance/noAwaitInLoops: writes share one transaction session
		const ids = await grantItems(
			{ steamId: recipient.steamId, userId: order.recipientId },
			line.itemId,
			line.quantity,
			session,
			{ cause, heldUntil, paidPrice }
		);
		inventoryIds.push(...ids);
	}
	await SupplyOrderModel.updateOne(
		{ _id: order._id },
		{ $set: { inventoryIds } },
		{ session }
	);
	await notifyArrival(order, parties, session);
	return { ...order, inventoryIds };
}

/**
 * Give back what an order holds: the charged amount to the buyer (ledger
 * credit, ref = the order), its stock unit to the offer, its copies to the
 * items sold in a limited number and its slot of the per-player limit. Call only after the order's status was moved out of
 * `queued` / `failed` by a conditional update in the same `session`: that
 * update is what makes this run once per order. Gems pay what the buyer still
 * owes first: `debtPaid` of the `amount` went there.
 */
export async function refundAndRelease(
	order: OrderLean,
	session: ClientSession,
	reason: "supply.cancel" | "supply.refund"
): Promise<{ amount: number; debtPaid: number }> {
	const amount = order.price;
	let debtPaid = 0;
	if (amount > 0) {
		await credit(order.buyerId, order.currency, amount, {
			meta: {
				offerId: String(order.offerId),
				purchaseId: String(order.purchaseId),
			},
			reason,
			ref: { id: order._id, type: "SupplyOrder" },
			session,
		});
		if (order.currency === "gems") {
			debtPaid = await collectDebt(order.buyerId, amount, session);
		}
	}
	if (order.stockTaken) {
		await SupplyOfferModel.updateOne(
			{ _id: order.offerId, stockTotal: { $ne: null } },
			{ $inc: { stockRemaining: 1 }, $set: { soldOutAt: null } },
			{ session }
		);
	}
	for (const line of order.items) {
		if (line.limited) {
			// biome-ignore lint/performance/noAwaitInLoops: writes share one transaction session
			await returnCopies(
				line.itemId,
				line.quantity,
				new Date(order.orderedAt),
				session
			);
		}
	}
	// A daily limit only gives back a slot of the day the order was placed:
	// yesterday's order does not free a slot of today's.
	const offer = await SupplyOfferModel.findById(order.offerId, "limitPeriod", {
		session,
	}).lean<{ limitPeriod?: string | null }>();
	await SupplyBuyerCountModel.updateOne(
		{
			count: { $gte: 1 },
			offerId: order.offerId,
			userId: order.buyerId,
			...(offer?.limitPeriod === "day"
				? { day: dayKey(new Date(order.orderedAt)) }
				: {}),
		},
		{ $inc: { count: -1 } },
		{ session }
	);
	return { amount, debtPaid };
}

/** Why an order can never arrive: for staff, and what its buyer reads. */
const UNDELIVERABLE = new Map([
	[
		"GIFT_STOPPED",
		{
			notice: "It can no longer go to the player it was for",
			reason: "A ban or a block came between the two players",
		},
	],
	[
		"RECIPIENT_GONE",
		{
			notice: "The player it was for is no longer on Titan",
			reason: "The recipient's account no longer exists",
		},
	],
]);
type Undeliverable = NonNullable<ReturnType<typeof UNDELIVERABLE.get>>;

/**
 * An order whose recipient deleted their account, or may not get this gift any
 * more (`giftStopped`), can never arrive. The buyer
 * gets the full price back and a notice, once (the status update decides).
 * When the buyer is gone too, which is every order for oneself, nobody can be
 * paid: the order is stopped, so the job does not try it again. Returns true
 * when the buyer was refunded.
 */
async function settleUndeliverable(
	orderId: Id,
	why: Undeliverable,
	now: Date
): Promise<boolean> {
	return await withTransaction(async (session) => {
		const queued = await SupplyOrderModel.findOne(
			{ _id: orderId, status: "queued" },
			"buyerId price",
			{ session }
		).lean<Pick<OrderLean, "_id" | "buyerId" | "price">>();
		if (!queued) {
			return false;
		}
		const buyer = await ProfileModel.exists({
			userId: queued.buyerId,
		}).session(session);
		const order = await SupplyOrderModel.findOneAndUpdate(
			{ _id: queued._id, status: "queued" },
			{
				$set: {
					handledAt: now,
					reason: why.reason,
					status: buyer ? "refunded" : "failed",
					...(buyer ? { refundedAmount: queued.price } : {}),
				},
			},
			{ returnDocument: "after", session }
		).lean<OrderLean>();
		if (!(order && buyer)) {
			return false;
		}
		const { amount, debtPaid } = await refundAndRelease(
			order,
			session,
			"supply.refund"
		);
		await notify(
			{
				category: "store",
				href: "/supply/orders",
				message: `Your supply order could not be delivered: ${order.title ?? "Supply order"}. ${why.notice}, so you got the full price back.${debtPaidText(debtPaid)}`,
				payload: { orderId: String(order._id), refunded: amount },
				recipientId: order.buyerId,
				title: "Supply order refunded",
				type: "supply.refunded",
			},
			session
		);
		return true;
	});
}

/** Deliver one due order, or settle it when it can never arrive. */
async function deliverDue(orderId: Id, now: Date): Promise<boolean> {
	try {
		const done = await withTransaction((session) =>
			deliverOrder(orderId, session, { dueBy: now, from: ["queued"], now })
		);
		return done !== null;
	} catch (error) {
		const why =
			error instanceof CommerceError
				? UNDELIVERABLE.get(error.code)
				: undefined;
		if (why && (await settleUndeliverable(orderId, why, now))) {
			return false;
		}
		throw error;
	}
}

export interface DeliveryRun {
	delivered: number;
	due: number;
	failed: { error: string; orderId: string }[];
}

/**
 * Deliver every queued order whose delivery time has come, one transaction
 * per order (a broken order never holds the others back). Safe to run twice
 * or on two replicas: each order is delivered by the run whose status update
 * matched.
 */
export async function deliverDueOrders(
	now = new Date(),
	signal?: AbortSignal
): Promise<DeliveryRun> {
	const due = await SupplyOrderModel.find(
		{ deliverAt: { $lte: now }, status: "queued" },
		"_id"
	)
		.sort(sortBy(["deliverAt", 1], ["_id", 1]))
		.limit(DELIVERY_BATCH)
		.lean<{ _id: Id }[]>();
	const run: DeliveryRun = { delivered: 0, due: due.length, failed: [] };
	for (const { _id } of due) {
		if (signal?.aborted) {
			break;
		}
		try {
			// biome-ignore lint/performance/noAwaitInLoops: one transaction per order, in delivery order
			if (await deliverDue(_id, now)) {
				run.delivered += 1;
			}
		} catch (error) {
			run.failed.push({
				error: error instanceof Error ? error.message : String(error),
				orderId: String(_id),
			});
			logEvent(
				"warn",
				{ action: "supply.delivery_failed", orderId: String(_id) },
				error
			);
		}
	}
	return run;
}
