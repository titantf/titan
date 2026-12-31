// What a player sees of a live trade (#535): the table, their own inventory
// for the picker, what waits for them, and whom they can invite. The page's own
// report (`beatAtTable`) moves a table on; a view only does when an item on it
// changed (./live-trade-items.ts).
import {
	INVITE_TTL_MS,
	inviteLeft,
	isLive,
} from "@hype/contracts/live-trade-rules";
import {
	type InviteCandidate,
	LIVE_TRADE_CANDIDATES,
	type LiveTrade,
	type LiveTradeCandidates,
	type LiveTradeInventory,
	type LiveTradeStatus,
	type TradePlayer,
} from "@hype/contracts/live-trades";
import { LiveTradeModel, ProfileModel, TradeOfferModel } from "@hype/db";
import { getBalances } from "@hype/db/lib/wallet";

import { runPromise } from "../../lib/effect/runtime";
import { blockedEitherWay } from "../social/block-checks";
import { mutualFriends } from "../social/follows";

import { type Id, type ObjectId, toObjectId, toUserSummary } from "./common";
import {
	type LiveTradeAccess,
	OPEN_TO_ALL,
	partnerAllowed,
	tableFilter,
} from "./live-trade-access";
import { SILENT_MS } from "./live-trade-checks";
import { ONLINE_MS, partnerIdOf } from "./live-trade-invite";
import { itemViews, matchedTable, valued } from "./live-trade-items";
import { loadTable, seatOf, type TableRow } from "./live-trade-store";
import { titanOfferAccess } from "./offer-rules";
import { tradeInventoryEffect } from "./trade-partner";
import { readReputations } from "./trade-reputation";
import { tradeRef } from "./trade-views";

/* --------------------------------- players -------------------------------- */

interface PlayerLean {
	avatar?: string;
	createdAt?: Date;
	legacyId?: number | string | null;
	name?: string;
	nameColor?: string;
	settings?: { tradeOffersTitan?: string };
	steamId: string;
	userId: ObjectId;
}

const PLAYER_FIELDS = {
	avatar: 1,
	createdAt: 1,
	legacyId: 1,
	name: 1,
	nameColor: 1,
	"settings.tradeOffersTitan": 1,
	steamId: 1,
	userId: 1,
} as const;

async function toPlayers(
	profiles: readonly PlayerLean[]
): Promise<Map<string, TradePlayer>> {
	const { players } = await readReputations(profiles.map((p) => p.steamId));
	return new Map(
		profiles.map((p) => [
			String(p.userId),
			{
				...toUserSummary(p),
				joinedAt: (p.createdAt ?? new Date(0)).toISOString(),
				tradesCompleted: players[p.steamId]?.trades ?? 0,
			},
		])
	);
}

const loadPlayers = async (userIds: readonly ObjectId[]) =>
	toPlayers(
		await ProfileModel.find({ userId: { $in: userIds } }, PLAYER_FIELDS).lean<
			PlayerLean[]
		>()
	);

/** A deleted account keeps its seat in the record without a name. */
const gonePlayer = (userId: ObjectId): TradePlayer => ({
	avatar: "",
	joinedAt: new Date(0).toISOString(),
	legacyId: null,
	name: "Unknown",
	nameColor: "",
	steamId: "",
	tradesCompleted: 0,
	userId: String(userId),
});

/* ---------------------------------- items --------------------------------- */

/** The viewer's own items, tradable or not, for the picker. */
export async function ownInventory(userId: Id): Promise<LiveTradeInventory> {
	const entries = await runPromise(tradeInventoryEffect(userId));
	return {
		items: await valued(
			entries.map(({ inventoryItemId, item, refusals }) => ({
				inventoryItemId,
				item,
				itemId: item.id,
				lockReason: refusals?.trade,
			}))
		),
	};
}

/* ---------------------------------- table --------------------------------- */

/**
 * One table for the player at it; null when it is not theirs. The items are
 * shown as the version in the same answer knows them: Ready and Confirm name
 * that version, so they count for what this page shows and nothing else.
 */
export async function tableView(
	table: TableRow | null,
	viewerId: Id
): Promise<LiveTrade | null> {
	const you = table && seatOf(table, viewerId);
	if (!(table && you)) {
		return null;
	}
	const { copies, row } = await matchedTable(table);
	const [items, players, balance] = await Promise.all([
		itemViews(copies, viewerId),
		loadPlayers([row.redId, row.bluId]),
		getBalances(viewerId),
	]);
	return {
		balance: { credits: balance?.credits ?? 0, gems: balance?.gems ?? 0 },
		id: String(row._id),
		items,
		messages: row.messages.map(({ at, id, seat, text }) => ({
			at,
			id,
			seat,
			text,
		})),
		now: Date.now(),
		players: {
			blu: players.get(String(row.bluId)) ?? gonePlayer(row.bluId),
			red: players.get(String(row.redId)) ?? gonePlayer(row.redId),
		},
		ref: tradeRef(row),
		rev: row.rev,
		taxPercent: row.taxPercent,
		trade: row.state,
		you,
	};
}

export const readTable = async (id: Id, viewerId: Id) =>
	tableView(await loadTable(id), viewerId);

/* --------------------------------- waiting -------------------------------- */

/** The viewer's own table and the invites they can still answer. */
export async function liveTradeStatus(
	userId: Id,
	at = new Date(),
	access: LiveTradeAccess = OPEN_TO_ALL
): Promise<LiveTradeStatus> {
	const me = toObjectId(userId);
	const time = at.getTime();
	const [own, asked] = await Promise.all([
		LiveTradeModel.findOne({
			...tableFilter(access),
			open: true,
			seatedIds: me,
		}).lean<TableRow>(),
		LiveTradeModel.find({
			...tableFilter(access),
			bluId: me,
			createdAt: { $gt: new Date(time - INVITE_TTL_MS) },
			open: true,
			// The inviter's page is still open.
			"seen.red": { $gt: new Date(time - SILENT_MS) },
			"state.phase": "invited",
		})
			.sort({ createdAt: -1 })
			.limit(5)
			.lean<TableRow[]>(),
	]);
	const current =
		own && (isLive(own.state) || inviteLeft(own.state, time) > 0) ? own : null;
	const people = await loadPlayers([
		...(current ? [partnerIdOf(current, me)] : []),
		...asked.map((row) => row.redId),
	]);
	const person = (id: ObjectId) => people.get(String(id)) ?? gonePlayer(id);
	return {
		current: current && {
			id: String(current._id),
			partner: person(partnerIdOf(current, me)),
		},
		invites: asked.map((row) => ({
			createdAt: row.state.createdAt,
			from: person(row.redId),
			id: String(row._id),
		})),
		now: time,
	};
}

/* -------------------------------- candidates ------------------------------ */

const RECENT_TRADES = 50;

/** Players the viewer traded with lately, the newest first. */
async function recentPartners(me: ObjectId): Promise<string[]> {
	const pick = { partnerId: 1, senderId: 1 } as const;
	const recent = (field: "partnerId" | "senderId") =>
		TradeOfferModel.find({ [field]: me, status: "accepted" }, pick)
			.sort({ createdAt: -1 })
			.limit(RECENT_TRADES)
			.lean<{ partnerId: ObjectId; senderId: ObjectId }[]>();
	const [sent, got] = await Promise.all([
		recent("senderId"),
		recent("partnerId"),
	]);
	return [
		...sent.map((offer) => String(offer.partnerId)),
		...got.map((offer) => String(offer.senderId)),
	];
}

/**
 * Friends and earlier trade partners who are on Titan right now. A private
 * profile never shows as online, and nobody trades with a private inventory.
 */
export async function liveTradeCandidates(
	userId: Id,
	at = new Date(),
	access: LiveTradeAccess = OPEN_TO_ALL
): Promise<LiveTradeCandidates> {
	const me = toObjectId(userId);
	const [friends, partners] = await Promise.all([
		mutualFriends(me, 200),
		recentPartners(me),
	]);
	const known = [
		...new Set([...friends.map((f) => String(f.userId)), ...partners]),
	].filter((id) => id !== String(me) && partnerAllowed(access, id));
	if (known.length === 0) {
		return { candidates: [] };
	}
	const online = await ProfileModel.find(
		{
			lastSeenWebAt: { $gte: new Date(at.getTime() - ONLINE_MS) },
			"settings.privateInventory": { $ne: true },
			"settings.privateProfile": { $ne: true },
			userId: { $in: known.map(toObjectId) },
		},
		PLAYER_FIELDS
	)
		.sort({ lastSeenWebAt: -1 })
		.limit(LIVE_TRADE_CANDIDATES * 2)
		.lean<PlayerLean[]>();
	const blocked = await blockedEitherWay(
		me,
		online.map((p) => p.userId)
	);
	const open = await Promise.all(
		online.map(
			async (p) =>
				!blocked.has(String(p.userId)) &&
				(await titanOfferAccess(
					p.settings?.tradeOffersTitan,
					false,
					me,
					p.userId
				)) === "ok"
		)
	);
	const shown = online
		.filter((_, i) => open[i])
		.slice(0, LIVE_TRADE_CANDIDATES);
	const [players, busyRows] = await Promise.all([
		toPlayers(shown),
		LiveTradeModel.find(
			{
				open: true,
				seatedIds: { $in: shown.map((p) => p.userId) },
				"state.phase": { $ne: "invited" },
			},
			{ seatedIds: 1 }
		).lean<Pick<TableRow, "seatedIds">[]>(),
	]);
	const busy = new Set(busyRows.flatMap((r) => r.seatedIds.map(String)));
	const candidates = shown.flatMap((p): InviteCandidate[] => {
		const user = players.get(String(p.userId));
		const sits = busy.has(String(p.userId));
		return user
			? [{ busy: sits, note: sits ? "In a trade" : "Online", user }]
			: [];
	});
	return { candidates };
}
