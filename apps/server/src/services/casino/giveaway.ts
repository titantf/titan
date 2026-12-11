// User-hosted item giveaways (legacy new_giveaway.php, join_giveaway.php,
// draw_giveaways.php, load_giveaways.php, load_more_giveaways.php,
// load_new_giveaways.php, view_giveaway.php, get_giveaway_status.php).

import type { GiveawayDetail, GiveawayRow } from "@hype/contracts/casino";
import type { Giveaway } from "@hype/db";
import {
	GIVEAWAY_RULES,
	GiveawayEntryModel,
	GiveawayItemModel,
	GiveawayModel,
	NotificationModel,
} from "@hype/db";
import {
	generateClientSeed,
	generateServerSeed,
	hashSeed,
	rollInt,
	verifySeed,
} from "@hype/db/lib/fair";
import { withTransaction } from "@hype/db/lib/tx";
import { cleanText } from "../../lib/sanitize";
import { renderContentMarkdown } from "../core/format";
import { cached, clearCache } from "../stats/cache";
import {
	ACTIVITY_TYPES,
	dollars,
	groupedItemViews,
	NUMBER_DESC,
	nextRoundNumber,
	numberCursorFilter,
	numberCursorPage,
	recordActivity,
	summaryOf,
	userSummaries,
} from "./common";
import { CasinoError, isDuplicateKey } from "./errors";
import { awardRoundItems, holdItems, releaseGiveawayWin } from "./round-holds";
import type { ObjectId, Session } from "./types";

const NUMBER_RE = /^\d{1,9}$/u;

type GiveawayDoc = Giveaway & { _id: ObjectId };

const lockRefOf = (g: { _id: ObjectId }) => ({
	refId: g._id,
	refType: "Giveaway",
});

export interface CreateGiveawayInput {
	durationSec: number;
	/** Inventory row ids of the host. */
	itemIds: string[];
	maxEntries: number;
	message: string;
	title: string;
}

/** new_giveaway.php: hold the host's items, create the giveaway, post an activity. */
export function createGiveaway(
	user: { id: string; steamId?: string | null },
	input: CreateGiveawayInput
) {
	const title = cleanText(input.title, GIVEAWAY_RULES.maxTitle);
	const message = input.message.slice(0, GIVEAWAY_RULES.maxMessage);
	if (!title) {
		throw new CasinoError(400, "MISSING", "A title is required.");
	}
	if (
		!(GIVEAWAY_RULES.lengths as readonly number[]).includes(input.durationSec)
	) {
		throw new CasinoError(400, "MISSING", "Invalid giveaway length.");
	}
	if (
		!Number.isInteger(input.maxEntries) ||
		input.maxEntries < 0 ||
		input.maxEntries > GIVEAWAY_RULES.maxEntries
	) {
		throw new CasinoError(400, "MISSING", "Invalid maximum entries.");
	}
	if (input.itemIds.length === 0) {
		throw new CasinoError(400, "MIN", "You have not added any items!");
	}
	if (input.itemIds.length > GIVEAWAY_RULES.maxItems) {
		throw new CasinoError(
			400,
			"TOO_MANY_ITEMS",
			`At most ${GIVEAWAY_RULES.maxItems} items per giveaway.`
		);
	}
	return withTransaction(async (session) => {
		const number = await nextRoundNumber("seq:giveaway", session);
		const serverSeed = generateServerSeed();
		const now = new Date();
		const [doc] = await GiveawayModel.create(
			[
				{
					clientSeed: generateClientSeed(),
					durationSec: input.durationSec,
					endsAt: new Date(now.getTime() + input.durationSec * 1000),
					hostId: user.id,
					hostSteamId: user.steamId ?? undefined,
					maxEntries: input.maxEntries,
					message,
					number,
					serverSeed,
					serverSeedHash: hashSeed(serverSeed),
					startedAt: now,
					status: "active",
					title,
				},
			],
			{ session }
		);
		if (!doc) {
			throw new Error("createGiveaway: insert failed");
		}
		const items = await holdItems(
			user.id,
			input.itemIds,
			lockRefOf(doc),
			session
		);
		const pot = items.reduce((acc, i) => acc + i.price, 0);
		await GiveawayItemModel.insertMany(
			items.map((i) => ({
				bankItemId: i.id,
				createdAt: now,
				giveawayId: doc._id,
				price: i.price,
				steamId: user.steamId ?? undefined,
				userId: user.id,
			})),
			{ session }
		);
		await GiveawayModel.updateOne(
			{ _id: doc._id },
			{ $set: { itemCount: items.length, pot } },
			{ session }
		);
		await recordActivity(
			{
				actorId: user.id,
				payload: { number, pot, title },
				refId: doc._id,
				refType: "Giveaway",
				type: ACTIVITY_TYPES.giveawayCreated,
			},
			session
		);
		return { id: String(doc._id), number, pot };
	}).finally(invalidateGiveawayList);
}

/** Pick the winner (provably fair) and hand out the items. Inside a transaction. */
async function resolveGiveaway(
	giveawayId: ObjectId,
	session: Session,
	opts: { requireExpired?: Date } = {}
) {
	const filter: Record<string, unknown> = {
		_id: giveawayId,
		status: "active",
	};
	if (opts.requireExpired) {
		filter.endsAt = { $lte: opts.requireExpired };
	}
	const now = new Date();
	const g = await GiveawayModel.findOneAndUpdate(
		filter,
		{ $set: { endedAt: now, status: "ended" } },
		{ returnDocument: "after", session }
	)
		.select("+serverSeed")
		.lean<GiveawayDoc>();
	if (!g) {
		return null;
	}
	const ref = lockRefOf(g);
	const entryCount = await GiveawayEntryModel.countDocuments(
		{ giveawayId: g._id },
		{ session }
	);
	if (entryCount === 0) {
		// Nobody entered: the items go back to the host's inventory.
		await awardRoundItems(
			ref,
			{ steamId: g.hostSteamId, userId: g.hostId },
			session
		);
		await GiveawayModel.updateOne(
			{ _id: g._id },
			{
				$set: {
					entryCount: 0,
					returnedToHost: true,
					winnerId: g.hostId,
					winnerSteamId: g.hostSteamId,
				},
			},
			{ session }
		);
		await NotificationModel.create(
			[
				{
					category: "system",
					message: `No one entered your giveaway so we returned $${dollars(g.pot, 2)} worth of items to your inventory.`,
					payload: {
						giveaway: g.number,
						giveawayId: String(g._id),
						href: `/casino/giveaways/${g.number}`,
					},
					recipientId: g.hostId,
					title: `Giveaway #${g.number}`,
					type: "casino.giveaway.returned",
				},
			],
			{ session }
		);
		return { number: g.number, returned: true, winnerId: String(g.hostId) };
	}
	const index = rollInt(g.serverSeed, g.clientSeed, g.number, entryCount);
	const winner = await GiveawayEntryModel.findOne(
		{ giveawayId: g._id },
		{ steamId: 1, userId: 1 },
		{ session }
	)
		.sort({ _id: 1 })
		.skip(index)
		.lean();
	if (!winner) {
		throw new Error("resolveGiveaway: winner entry not found");
	}
	await releaseGiveawayWin(ref, winner, g.hostId, session);
	await GiveawayModel.updateOne(
		{ _id: g._id },
		{
			$set: {
				entryCount,
				winnerId: winner.userId,
				winnerSteamId: winner.steamId,
			},
		},
		{ session }
	);
	await NotificationModel.create(
		[
			{
				category: "system",
				message: `You won $${dollars(g.pot, 2)} worth of items.`,
				payload: {
					giveaway: g.number,
					giveawayId: String(g._id),
					href: `/casino/giveaways/${g.number}`,
				},
				recipientId: winner.userId,
				title: `Giveaway #${g.number}`,
				type: "casino.giveaway.won",
			},
		],
		{ session }
	);
	return { number: g.number, returned: false, winnerId: String(winner.userId) };
}

/**
 * join_giveaway.php — one entry per user, not your own, respects max entries;
 * reaching the cap draws immediately. Entry, counter and draw are atomic so the
 * cap cannot be exceeded and the draw cannot happen twice.
 */
export function joinGiveaway(
	user: { id: string; steamId?: string | null },
	giveawayId: string
) {
	return withTransaction(async (session) => {
		const g = await GiveawayModel.findOne(
			{ _id: giveawayId },
			{ endsAt: 1, hostId: 1, maxEntries: 1, status: 1 },
			{ session }
		).lean();
		if (!g) {
			throw new CasinoError(404, "NOT_FOUND", "Giveaway not found.");
		}
		if (g.status !== "active" || g.endsAt.getTime() <= Date.now()) {
			throw new CasinoError(409, "ENDED", "This giveaway has already ended.");
		}
		if (String(g.hostId) === user.id) {
			throw new CasinoError(403, "OWN", "You cannot join your own giveaway.");
		}
		try {
			await GiveawayEntryModel.create(
				[{ giveawayId: g._id, steamId: user.steamId, userId: user.id }],
				{ session }
			);
		} catch (error) {
			if (isDuplicateKey(error)) {
				throw CasinoError.wrap(
					error,
					409,
					"ENTERED",
					"You have already entered this giveaway."
				);
			}
			throw error;
		}
		const updated = await GiveawayModel.findOneAndUpdate(
			{
				_id: g._id,
				$or: [
					{ maxEntries: 0 },
					{ $expr: { $lt: ["$entryCount", "$maxEntries"] } },
				],
				status: "active",
			},
			{ $inc: { entryCount: 1 } },
			{ returnDocument: "after", session }
		).lean();
		if (!updated) {
			throw new CasinoError(409, "ENDED", "This giveaway is full.");
		}
		let drawn: Awaited<ReturnType<typeof resolveGiveaway>> = null;
		if (updated.maxEntries !== 0 && updated.entryCount >= updated.maxEntries) {
			drawn = await resolveGiveaway(g._id, session);
		}
		return {
			drawn: Boolean(drawn),
			entryCount: updated.entryCount,
			won: drawn?.winnerId === user.id,
		};
	}).finally(invalidateGiveawayList);
}

/** draw_giveaways.php job body: resolve every expired active giveaway. Idempotent. */
export async function drawExpiredGiveaways(now = new Date()) {
	const due = await GiveawayModel.find(
		{ endsAt: { $lte: now }, status: "active" },
		{ _id: 1 }
	)
		.sort({ endsAt: 1 })
		.limit(500)
		.lean();
	const results: { number: number; returned: boolean; winnerId: string }[] = [];
	for (const g of due) {
		// biome-ignore lint/performance/noAwaitInLoops: one transaction per giveaway
		const r = await withTransaction((session) =>
			resolveGiveaway(g._id, session, { requireExpired: now })
		);
		if (r) {
			results.push(r);
		}
	}
	if (due.length > 0) {
		invalidateGiveawayList();
	}
	return results;
}

/* --------------------------------- reads ---------------------------------- */

async function itemsFor(ids: ObjectId[]) {
	const rows = await GiveawayItemModel.find(
		{ giveawayId: { $in: ids } },
		{ bankItemId: 1, giveawayId: 1, price: 1 }
	).lean();
	return groupedItemViews(
		rows.map((r) => ({
			bankItemId: r.bankItemId,
			group: r.giveawayId,
			price: r.price,
		}))
	);
}

const isoDate = (d: Date | string) => new Date(d).toISOString();

async function toRows(docs: GiveawayDoc[]): Promise<GiveawayRow[]> {
	const [users, items] = await Promise.all([
		userSummaries(docs.flatMap((d) => [d.hostId, d.winnerId])),
		itemsFor(docs.map((d) => d._id)),
	]);
	return docs.map((d) => ({
		endedAt: d.endedAt ? isoDate(d.endedAt) : null,
		endsAt: isoDate(d.endsAt),
		entryCount: d.entryCount,
		host: summaryOf(users, d.hostId),
		id: String(d._id),
		items: items.get(String(d._id)) ?? [],
		maxEntries: d.maxEntries,
		number: d.number,
		pot: d.pot,
		returnedToHost: d.returnedToHost,
		// `startedAt` has a schema default; raw inserts without it fall back to the end.
		startedAt: isoDate(d.startedAt ?? d.endsAt),
		status: d.status,
		title: d.title,
		winner: d.returnedToHost ? null : summaryOf(users, d.winnerId),
	}));
}

/** Freshness of the shared active-giveaway list (the lobby polls every 3 s). */
export const GIVEAWAY_LIST_TTL_MS = 1500;
const GIVEAWAY_LIST_KEY = "casino:giveaways:active";

/** Dropped by every giveaway write so the acting player sees it at once. */
export const invalidateGiveawayList = () => clearCache(GIVEAWAY_LIST_KEY);

/**
 * Active giveaways ending soonest first; `afterNumber` → only newer ones
 * (polling). The full list is the same for every viewer → shared micro-cache.
 */
export function listActiveGiveaways(opts: { afterNumber?: number } = {}) {
	if (opts.afterNumber) {
		return loadActiveGiveaways(opts.afterNumber);
	}
	return cached(GIVEAWAY_LIST_KEY, GIVEAWAY_LIST_TTL_MS, () =>
		loadActiveGiveaways()
	);
}

async function loadActiveGiveaways(afterNumber?: number) {
	const filter: Record<string, unknown> = { status: "active" };
	if (afterNumber) {
		filter.number = { $gt: afterNumber };
	}
	const docs = await GiveawayModel.find(filter)
		.sort({ endsAt: 1 })
		.limit(200)
		.lean<GiveawayDoc[]>();
	return toRows(docs);
}

/** Ended giveaways, newest first, cursor-paginated (load_more_giveaways.php). */
export async function listEndedGiveaways(opts: {
	cursor?: string;
	limit?: number;
}) {
	const limit = opts.limit ?? GIVEAWAY_RULES.pageSize;
	const docs = await GiveawayModel.find({
		status: "ended",
		...numberCursorFilter(opts.cursor),
	})
		.sort(NUMBER_DESC)
		.limit(limit + 1)
		.lean<GiveawayDoc[]>();
	return numberCursorPage(docs, limit, toRows);
}

/** Status of several giveaways (get_giveaway_status.php). */
export async function giveawayStatuses(ids: string[]) {
	const docs = await GiveawayModel.find(
		{ _id: { $in: ids } },
		{ endsAt: 1, entryCount: 1, status: 1 }
	).lean();
	return docs.map((d) => ({
		endsAt: d.endsAt,
		entryCount: d.entryCount,
		id: String(d._id),
		status: d.status,
	}));
}

/** Detail (view_giveaway.php) — `id` may be an ObjectId or the giveaway number. */
export async function giveawayDetail(
	idOrNumber: string,
	viewer?: { id: string } | null
): Promise<GiveawayDetail | null> {
	const isNumber = NUMBER_RE.test(idOrNumber);
	const doc = await GiveawayModel.findOne(
		isNumber ? { number: Number(idOrNumber) } : { _id: idOrNumber }
	)
		.select("+serverSeed")
		.lean<GiveawayDoc>();
	if (!doc) {
		return null;
	}
	const [row] = await toRows([doc]);
	if (!row) {
		return null;
	}
	const entered = viewer
		? Boolean(
				await GiveawayEntryModel.exists({
					giveawayId: doc._id,
					userId: viewer.id,
				})
			)
		: false;
	const ended = doc.status === "ended";
	return {
		...row,
		clientSeed: doc.clientSeed,
		entered,
		isHost: viewer ? String(doc.hostId) === viewer.id : false,
		messageHtml: renderContentMarkdown(doc.message ?? ""),
		seedValid:
			ended && doc.legacyId === undefined
				? verifySeed(doc.serverSeed, doc.serverSeedHash)
				: null,
		serverSeed: ended && doc.legacyId === undefined ? doc.serverSeed : null,
		serverSeedHash: doc.serverSeedHash,
	};
}

/** Entrants of a giveaway (newest first). */
export async function giveawayEntries(giveawayId: string, limit = 100) {
	const rows = await GiveawayEntryModel.find({ giveawayId })
		.sort({ _id: -1 })
		.limit(limit)
		.lean();
	const users = await userSummaries(rows.map((r) => r.userId));
	return rows.map((r) => ({
		createdAt: r.createdAt,
		id: String(r._id),
		user: summaryOf(users, r.userId),
	}));
}
