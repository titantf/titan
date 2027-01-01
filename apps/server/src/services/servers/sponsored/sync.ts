// Backfill and upkeep of `sponsored_servers` from Startup orders
// (titantf/titan#672 S2). Run hourly by the sponsored-servers-sync job
// (jobs/pkg-support.ts); safe to run again at any time.
//
// - Every active Startup order whose IP matches a registry GameServer gets a
//   row keyed by that server's `_id` (upsert, so a second run changes
//   nothing). The address must match "host:port" exactly; a bare host
//   matches only when one server has that host. Orders that match no server
//   are counted as `unmatched`. They get no new row, but keep the server they
//   have: staff may change its address, or add a second server on its host.
// - Rows adopted by staff win over an order; a row staff removed stays off
//   while the same order lasts.
// - Order rows whose order is no longer active, or moved to another server,
//   end (`active: false`), as do adopted rows whose paid time is over. Rows
//   are never deleted.
import {
	GameServerModel,
	ProfileModel,
	SponsoredServerModel,
	StartupOrderModel,
} from "@hype/db";
import type { Types } from "mongoose";

import { hostOf } from "./lookup";

export interface SponsoredSyncResult {
	created: number;
	ended: number;
	skipped: number;
	unmatched: number;
	updated: number;
}

interface ActiveOrder {
	_id: Types.ObjectId;
	ip: string;
	nextPaymentAt: Date;
	plan: string;
	startedAt: Date;
	steamId: string;
	userId: Types.ObjectId;
}

interface Row {
	active: boolean;
	endedAt?: Date | null;
	orderId?: Types.ObjectId | null;
	paidUntil?: Date | null;
	plan: string;
	removedById?: Types.ObjectId | null;
	source: string;
	steamId: string;
	userId: Types.ObjectId;
}

async function loadActiveOrders(): Promise<ActiveOrder[]> {
	const orders = await StartupOrderModel.find({ status: "active" })
		.select({
			ip: 1,
			nextPaymentAt: 1,
			plan: 1,
			startedAt: 1,
			steamId: 1,
			userId: 1,
		})
		.sort({ startedAt: -1, _id: -1 })
		.lean();
	const missing = orders.filter((o) => !o.steamId).map((o) => o.userId);
	const profiles = missing.length
		? await ProfileModel.find({ userId: { $in: missing } })
				.select({ steamId: 1, userId: 1 })
				.lean()
		: [];
	const steamOf = new Map(profiles.map((p) => [String(p.userId), p.steamId]));
	return orders.map((o) => ({
		_id: o._id,
		ip: (o.ip ?? "").trim(),
		nextPaymentAt: o.nextPaymentAt,
		plan: o.plan,
		startedAt: o.startedAt ?? o.nextPaymentAt,
		steamId: o.steamId || steamOf.get(String(o.userId)) || "",
		userId: o.userId,
	}));
}

/**
 * `match`: GameServer id of an order's IP, or null when none (or several)
 * match. `exists`: a server with this id is in the registry.
 */
async function serverMatcher() {
	const servers = await GameServerModel.find({}).select({ address: 1 }).lean();
	const byAddress = new Map(servers.map((s) => [s.address, String(s._id)]));
	const byHost = new Map<string, string[]>();
	for (const s of servers) {
		const host = hostOf(s.address);
		byHost.set(host, [...(byHost.get(host) ?? []), String(s._id)]);
	}
	const ids = new Set(servers.map((s) => String(s._id)));
	return {
		exists: (serverId: string) => ids.has(serverId),
		match: (ip: string): string | null => {
			const exact = byAddress.get(ip);
			if (exact) {
				return exact;
			}
			const sameHost = ip.includes(":") ? [] : (byHost.get(ip) ?? []);
			return sameHost.length === 1 ? (sameHost[0] ?? null) : null;
		},
	};
}

/** The active order rows of these orders, as [server id, order]. */
async function serversHeldBy(orders: ActiveOrder[]) {
	const rows = await SponsoredServerModel.find({
		active: true,
		orderId: { $in: orders.map((o) => o._id) },
		source: "order",
	})
		.select({ gameServerId: 1, orderId: 1 })
		.lean();
	const byId = new Map(orders.map((o) => [String(o._id), o]));
	return rows.flatMap((row): [string, ActiveOrder][] => {
		const order = byId.get(String(row.orderId));
		return order ? [[String(row.gameServerId), order]] : [];
	});
}

/**
 * The newest active order of each matched server. An order whose address
 * matches no server stays with the server it has, unless that one is gone or
 * another order matched it. Without an address it has no server.
 */
async function matchOrders(orders: ActiveOrder[]) {
	const matched = new Map<string, ActiveOrder>();
	let unmatched = 0;
	let skipped = 0;
	if (orders.length === 0) {
		return { matched, skipped, unmatched };
	}
	const { exists, match } = await serverMatcher();
	const lost: ActiveOrder[] = [];
	for (const order of orders) {
		const serverId = order.ip ? match(order.ip) : null;
		if (!serverId) {
			unmatched += 1;
			if (order.ip) {
				lost.push(order);
			}
		} else if (matched.has(serverId)) {
			skipped += 1;
		} else {
			matched.set(serverId, order);
		}
	}
	const held = lost.length > 0 ? await serversHeldBy(lost) : [];
	for (const [serverId, order] of held) {
		if (exists(serverId) && !matched.has(serverId)) {
			matched.set(serverId, order);
		}
	}
	return { matched, skipped, unmatched };
}

const orderFields = (order: ActiveOrder) => ({
	orderId: order._id,
	paidUntil: order.nextPaymentAt,
	plan: order.plan,
	steamId: order.steamId,
	userId: order.userId,
});

const sameOrderFields = (row: Row, order: ActiveOrder) =>
	row.plan === order.plan &&
	row.steamId === order.steamId &&
	String(row.userId) === String(order.userId) &&
	row.paidUntil?.getTime() === order.nextPaymentAt.getTime();

/**
 * Staff removed this player while the order ran. A row they had made their own
 * (./admin) no longer names the order, so its owner and the time tell.
 */
function removedDuring(row: Row, order: ActiveOrder): boolean {
	if (!row.removedById) {
		return false;
	}
	if (String(row.orderId) === String(order._id)) {
		return true;
	}
	return (
		row.source === "adopted" &&
		String(row.userId) === String(order.userId) &&
		Boolean(row.endedAt && row.endedAt >= order.startedAt)
	);
}

type Action = "create" | "replace" | "skip" | "update" | "none";

function actionFor(row: Row | undefined, order: ActiveOrder): Action {
	if (!row) {
		return "create";
	}
	const sameOrder = String(row.orderId) === String(order._id);
	if (row.source === "adopted" && row.active) {
		return "skip";
	}
	if (removedDuring(row, order)) {
		return "skip";
	}
	if (!(sameOrder && row.active)) {
		return "replace";
	}
	return sameOrderFields(row, order) ? "none" : "update";
}

/**
 * When the owner's time on this server began. An order can be older than the
 * end of the last owner's time; what that owner did stays theirs
 * (./map-uploads, ./map-review, ./changes).
 */
function ownerSince(row: Row | undefined, order: ActiveOrder, now: Date): Date {
	if (!row || String(row.userId) === String(order.userId)) {
		return order.startedAt;
	}
	const lastEnd = row.active ? now : (row.endedAt ?? now);
	return lastEnd > order.startedAt ? lastEnd : order.startedAt;
}

async function writeOrderRows(matched: Map<string, ActiveOrder>, now: Date) {
	const existing = await SponsoredServerModel.find({
		gameServerId: { $in: [...matched.keys()] },
	})
		.select({
			active: 1,
			endedAt: 1,
			gameServerId: 1,
			orderId: 1,
			paidUntil: 1,
			plan: 1,
			removedById: 1,
			source: 1,
			steamId: 1,
			userId: 1,
		})
		.lean();
	const rows = new Map(existing.map((r) => [String(r.gameServerId), r as Row]));
	const counts = { created: 0, skipped: 0, updated: 0 };
	const creates: Record<string, unknown>[] = [];
	const updates: PromiseLike<unknown>[] = [];
	for (const [serverId, order] of matched) {
		const action = actionFor(rows.get(serverId), order);
		if (action === "create") {
			counts.created += 1;
			creates.push({
				...orderFields(order),
				gameServerId: serverId,
				source: "order",
				startedAt: order.startedAt,
			});
		} else if (action === "skip") {
			counts.skipped += 1;
		} else if (action !== "none") {
			counts.updated += 1;
			const restart =
				action === "replace"
					? {
							active: true,
							endedAt: null,
							note: "",
							removedById: null,
							source: "order",
							startedAt: ownerSince(rows.get(serverId), order, now),
						}
					: {};
			// The last owner's co-admins do not run a new owner's server.
			const sameOwner =
				String(rows.get(serverId)?.userId) === String(order.userId);
			updates.push(
				SponsoredServerModel.updateOne(
					{ gameServerId: serverId },
					{
						$set: {
							...orderFields(order),
							...restart,
							...(sameOwner ? {} : { coAdminSteamIds: [] }),
						},
					}
				)
			);
		}
	}
	if (creates.length > 0) {
		updates.push(SponsoredServerModel.insertMany(creates, { ordered: false }));
	}
	await Promise.all(updates);
	return counts;
}

/**
 * End lapsed adopted rows, and the order rows of every server that has no
 * order now: also the old one of an order that moved to another server.
 */
async function endStaleRows(serverIds: string[], now: Date) {
	const end = { $set: { active: false, endedAt: now } };
	const [orders, adopted] = await Promise.all([
		SponsoredServerModel.updateMany(
			{ active: true, gameServerId: { $nin: serverIds }, source: "order" },
			end
		),
		SponsoredServerModel.updateMany(
			{ active: true, paidUntil: { $lt: now }, source: "adopted" },
			end
		),
	]);
	return orders.modifiedCount + adopted.modifiedCount;
}

/** Bring `sponsored_servers` in line with the active Startup orders. */
export async function syncSponsoredServers(
	now = new Date()
): Promise<SponsoredSyncResult> {
	const orders = await loadActiveOrders();
	const { matched, skipped, unmatched } = await matchOrders(orders);
	const written =
		matched.size > 0
			? await writeOrderRows(matched, now)
			: { created: 0, skipped: 0, updated: 0 };
	const ended = await endStaleRows([...matched.keys()], now);
	return {
		created: written.created,
		ended,
		skipped: skipped + written.skipped,
		unmatched,
		updated: written.updated,
	};
}
