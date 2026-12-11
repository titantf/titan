// Staff lists of the key payment console (/admin/commerce/key-payments):
// orders and the ledger of received keys, numbered pages, newest first. The
// order list is searchable: each word must appear in the order code, SteamID
// or trade offer id, or in the player's name or SteamID.
import { KeyPaymentModel, KeyPaymentOrderModel, ProfileModel } from "@hype/db";
import { pageResult, parsePage } from "@hype/db/lib/pagination";

import type { ObjectId } from "../commerce/types";
import { searchWords } from "../core/list-search";
import type { RowsSearch } from "../core/list-search-rows";
import { findRowsPage } from "../core/list-search-rows";
import type { TradebotConfig } from "./config";
import { STUCK_AFTER_MS } from "./config";
import type { OrderLean, PaymentLean } from "./orders";
import { serializeOrder, serializePayment } from "./orders";

interface ProfileName {
	avatar?: string;
	name?: string;
	userId: ObjectId;
}

async function namesFor(userIds: ObjectId[]) {
	const rows = await ProfileModel.find(
		{ userId: { $in: userIds } },
		"userId name avatar"
	).lean<ProfileName[]>();
	return new Map(
		rows.map((p) => [
			String(p.userId),
			{ avatar: p.avatar ?? "", name: p.name ?? "" },
		])
	);
}

const NEWEST = { createdAt: -1, _id: -1 } as const;

/** Where an order search looks: code, SteamID, trade offer id, player. */
const ORDER_SEARCH: RowsSearch = {
	fields: ["code", "steamId", "tradeOfferId"],
	person: { by: "userId", field: "userId" },
};

export async function adminListOrders(
	query: {
		limit?: number | undefined;
		page?: number | undefined;
		q?: string | undefined;
		status?: string | undefined;
		stuck?: boolean | undefined;
	},
	config: TradebotConfig,
	now = new Date()
) {
	const { page, limit, skip } = parsePage(query);
	const base: Record<string, unknown> = {};
	if (query.status) {
		base.status = query.status;
	}
	if (query.stuck) {
		base.status = "accepted";
		base.acceptedAt = { $lt: new Date(now.getTime() - STUCK_AFTER_MS) };
	}
	const [rows, total] = await findRowsPage<OrderLean>(
		KeyPaymentOrderModel,
		base,
		searchWords(query.q),
		ORDER_SEARCH,
		{ limit, skip, sort: NEWEST }
	);
	const names = await namesFor(rows.map((r) => r.userId));
	return pageResult(
		rows.map((o) => ({
			...serializeOrder(o, config, now.getTime()),
			steamId: o.steamId,
			user: names.get(String(o.userId)) ?? { avatar: "", name: "" },
			userId: String(o.userId),
		})),
		total,
		{ limit, page }
	);
}

export async function adminListPayments(query: {
	limit?: number | undefined;
	page?: number | undefined;
}) {
	const { page, limit, skip } = parsePage(query);
	const [rows, total, totals] = await Promise.all([
		KeyPaymentModel.find({})
			.sort(NEWEST)
			.skip(skip)
			.limit(limit)
			.lean<PaymentLean[]>(),
		KeyPaymentModel.countDocuments({}),
		KeyPaymentModel.aggregate<{ keys: number; payments: number }>([
			{ $match: { "refund.flaggedAt": { $exists: false } } },
			{ $group: { _id: null, keys: { $sum: "$keys" }, payments: { $sum: 1 } } },
		]),
	]);
	const names = await namesFor(rows.map((r) => r.userId));
	return {
		...pageResult(
			rows.map((p) => ({
				...serializePayment(p),
				user: names.get(String(p.userId)) ?? { avatar: "", name: "" },
			})),
			total,
			{ limit, page }
		),
		totals: { keys: totals[0]?.keys ?? 0, payments: totals[0]?.payments ?? 0 },
	};
}
