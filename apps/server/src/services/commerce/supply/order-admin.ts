// Supply Store staff tools for orders: the order queue and deliver now /
// fail / refund, after the exchange queue's pattern
// (services/commerce/exchange-admin.ts): a conditional status update per
// order, then the money, the notification and the staff log row, all in one
// transaction.
//
// deliver: queued | failed → delivered (items granted now).
// fail:    queued → failed (the job skips it; the money stays held until
//          staff deliver or refund it).
// refund:  queued | failed → refunded (full price back to the buyer, stock
//          unit and limit slot returned). A delivered order is not refunded
//          here: its items are already in an inventory.
import type {
	SupplyAdminActionResult,
	SupplyAdminOrder,
	SupplyOrderAction,
	SupplyOrderSort,
	SupplyOrderStatus,
} from "@hype/contracts/supply";
import { ProfileModel, SupplyOrderModel } from "@hype/db";
import {
	type PageParams,
	type PageResult,
	pageResult,
} from "@hype/db/lib/pagination";
import { tryToSteamId64 } from "@hype/db/lib/steamid";
import { withTransaction } from "@hype/db/lib/tx";

import { logStaffAction, type StaffActor } from "../../admin/logs";
import { notify } from "../../core/notifications";
import { caseInsensitivePrefix } from "../../core/text-search";
import { debtPaidText } from "../../tradebot/collect-debt";
import { CommerceError } from "../errors";
import { sortBy } from "../sort";
import type { ClientSession } from "../types";
import { deliverOrder, describeLines, refundAndRelease } from "./delivery";
import { type Id, type OrderLean, serializeAdminOrders } from "./dto";

const OBJECT_ID = /^[a-f0-9]{24}$/i;

const ACTION_FROM: Record<SupplyOrderAction, SupplyOrderStatus[]> = {
	deliver: ["queued", "failed"],
	fail: ["queued"],
	refund: ["queued", "failed"],
};

const amountText = (order: Pick<OrderLean, "currency" | "price">) =>
	order.currency === "gems"
		? `${order.price.toLocaleString("en-US")} gems`
		: `$${(order.price / 100).toFixed(2)} credits`;

/**
 * User ids a staff search term names: a user id, a Steam ID or a name prefix.
 * A name is looked up among the players who have an order, so the players
 * without one who share the start of that name never push a buyer out.
 */
async function playersMatching(term: string): Promise<Id[]> {
	const q = term.trim();
	if (OBJECT_ID.test(q)) {
		return [q];
	}
	const steamId = tryToSteamId64(q);
	let filter: Record<string, unknown> = { steamId };
	if (!steamId) {
		const [buyers, recipients] = await Promise.all([
			SupplyOrderModel.distinct("buyerId"),
			SupplyOrderModel.distinct("recipientId"),
		]);
		filter = {
			...caseInsensitivePrefix("name", q),
			userId: { $in: [...buyers, ...recipients] },
		};
	}
	const rows = await ProfileModel.find(filter, "userId").lean<
		{ userId: Id }[]
	>();
	return rows.map((r) => r.userId);
}

/** Sort of the queue: placed newest first unless asked otherwise. */
const ORDER_SORT: Record<SupplyOrderSort, Record<string, 1 | -1>> = {
	due: sortBy(["deliverAt", 1], ["_id", 1]),
	newest: sortBy(["_id", -1]),
	oldest: sortBy(["_id", 1]),
};

/** GET /commerce/admin/supply/orders (`offerId`: the buyers of one offer). */
export async function listAdminOrders(
	query: PageParams & {
		offerId?: string | undefined;
		player?: string | undefined;
		sort?: SupplyOrderSort | undefined;
		status?: SupplyOrderStatus | undefined;
	}
): Promise<PageResult<SupplyAdminOrder>> {
	const filter: Record<string, unknown> = {};
	if (query.offerId) {
		filter.offerId = query.offerId;
	}
	if (query.status) {
		filter.status = query.status;
	}
	if (query.player?.trim()) {
		const ids = await playersMatching(query.player);
		if (ids.length === 0) {
			return pageResult([], 0, query);
		}
		filter.$or = [{ buyerId: { $in: ids } }, { recipientId: { $in: ids } }];
	}
	const [orders, total] = await Promise.all([
		SupplyOrderModel.find(filter)
			.sort(ORDER_SORT[query.sort ?? "newest"])
			.skip(query.skip)
			.limit(query.limit)
			.lean<OrderLean[]>(),
		SupplyOrderModel.countDocuments(filter),
	]);
	return pageResult(await serializeAdminOrders(orders), total, query);
}

async function steamIdOf(userId: Id, session: ClientSession): Promise<string> {
	const profile = await ProfileModel.findOne({ userId }, "steamId", {
		session,
	}).lean<{ steamId?: string }>();
	return profile?.steamId ?? String(userId);
}

/** Stop a queued order: the delivery job leaves it alone from now on. */
async function failOrder(
	orderId: string,
	staffId: Id,
	reason: string,
	now: Date,
	session: ClientSession
): Promise<OrderLean | null> {
	const order = await SupplyOrderModel.findOneAndUpdate(
		{ _id: orderId, status: { $in: ACTION_FROM.fail } },
		{
			$set: {
				handledAt: now,
				handledById: staffId,
				reason,
				status: "failed",
			},
		},
		{ returnDocument: "after", session }
	).lean<OrderLean>();
	if (order) {
		await notify(
			{
				category: "store",
				href: "/supply/orders",
				message: `Staff stopped the delivery of your supply order: ${order.title ?? "Supply order"}. They will deliver it or refund ${amountText(order)}.`,
				payload: { orderId: String(order._id) },
				recipientId: order.buyerId,
				title: "Supply order stopped",
				type: "supply.failed",
			},
			session
		);
	}
	return order;
}

/** Refund an undelivered order in full. */
async function refundOrder(
	orderId: string,
	staffId: Id,
	reason: string,
	now: Date,
	session: ClientSession
): Promise<{ order: OrderLean; refunded: number } | null> {
	// The price never changes after the order is created: read it, then move
	// the status and record the refund in one conditional update.
	const current = await SupplyOrderModel.findById(orderId, "price", {
		session,
	}).lean<Pick<OrderLean, "_id" | "price">>();
	if (!current) {
		return null;
	}
	const order = await SupplyOrderModel.findOneAndUpdate(
		{ _id: current._id, status: { $in: ACTION_FROM.refund } },
		{
			$set: {
				handledAt: now,
				handledById: staffId,
				reason,
				refundedAmount: current.price,
				status: "refunded",
			},
		},
		{ returnDocument: "after", session }
	).lean<OrderLean>();
	if (!order) {
		return null;
	}
	const { amount: refunded, debtPaid } = await refundAndRelease(
		order,
		session,
		"supply.refund"
	);
	await notify(
		{
			category: "store",
			href: "/supply/orders",
			message: `Your supply order was refunded: ${order.title ?? "Supply order"}. ${amountText(order)} went back to your balance.${debtPaidText(debtPaid)}`,
			payload: { orderId: String(order._id), refunded },
			recipientId: order.buyerId,
			title: "Supply order refunded",
			type: "supply.refunded",
		},
		session
	);
	return { order, refunded };
}

/** POST /commerce/admin/supply/orders/:id/:action { reason } */
export async function actOnOrder(
	action: SupplyOrderAction,
	orderId: string,
	actor: StaffActor,
	reason: string,
	now = new Date()
): Promise<SupplyAdminActionResult> {
	const notFound = () =>
		new CommerceError(404, "ORDER_NOT_FOUND", "Order not found");
	if (!OBJECT_ID.test(orderId)) {
		throw notFound();
	}
	const done = await withTransaction(async (session) => {
		let order: OrderLean | null = null;
		let refunded = 0;
		if (action === "deliver") {
			order = await deliverOrder(orderId, session, {
				from: ACTION_FROM.deliver,
				now,
				staff: { id: actor.id, reason },
			});
		} else if (action === "fail") {
			order = await failOrder(orderId, actor.id, reason, now, session);
		} else {
			const result = await refundOrder(orderId, actor.id, reason, now, session);
			order = result?.order ?? null;
			refunded = result?.refunded ?? 0;
		}
		if (!order) {
			const current = await SupplyOrderModel.findById(orderId, "status", {
				session,
			}).lean<Pick<OrderLean, "status">>();
			if (!current) {
				throw notFound();
			}
			throw new CommerceError(
				409,
				"ORDER_NOT_ACTIONABLE",
				`This order is ${current.status}: it cannot be ${action === "deliver" ? "delivered" : `${action}ed`}`,
				{ details: { status: current.status } }
			);
		}
		const buyer = await steamIdOf(order.buyerId, session);
		const what = `supply order ${String(order._id)} of "${buyer}" (${order.title ?? ""}: ${describeLines(order.items)}, paid ${amountText(order)})`;
		const verb = { deliver: "delivered", fail: "failed", refund: "refunded" };
		await logStaffAction(
			actor,
			`${verb[action]} ${what}${action === "refund" ? `; returned ${amountText({ currency: order.currency, price: refunded })}` : ""}; reason: ${reason}`,
			{ session }
		);
		return { order, refunded };
	});
	const [dto] = await serializeAdminOrders([done.order]);
	if (!dto) {
		throw notFound();
	}
	return { order: dto, refunded: done.refunded };
}
