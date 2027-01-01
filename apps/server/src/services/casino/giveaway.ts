// User-hosted item giveaways (legacy new_giveaway.php, join_giveaway.php,
// draw_giveaways.php, load_giveaways.php, load_more_giveaways.php,
// load_new_giveaways.php, view_giveaway.php, get_giveaway_status.php).
// Hosting and the draw are here, entering in ./giveaway-join, the pages and
// lists in ./giveaway-reads.
import { GUILD_POOL } from "@hype/contracts/guild-pool";
import { guildCan } from "@hype/contracts/guilds-limits";
import {
	GIVEAWAY_RULES,
	GiveawayEntryModel,
	GiveawayItemModel,
	GiveawayModel,
	NotificationModel,
	WITH_GUILD_ONLY,
} from "@hype/db";
import {
	generateClientSeed,
	generateServerSeed,
	hashSeed,
	rollInt,
} from "@hype/db/lib/fair";
import { withTransaction } from "@hype/db/lib/tx";
import { cleanText } from "../../lib/sanitize";
import { assertNotTradeBanned } from "../core/trade-bans";
import { claimMembership } from "../guilds/claim";
import { logGuildEvent } from "../guilds/events";
import {
	ACTIVITY_TYPES,
	dollars,
	type ItemView,
	nextRoundNumber,
	recordActivity,
} from "./common";
import { CasinoError } from "./errors";
import { dropEntrantsWhoCannotWin } from "./giveaway-entrants";
import { announceToGuild } from "./giveaway-guild";
import { invalidateGiveawayList } from "./giveaway-reads";
import { giveawayLock, returnToHost } from "./giveaway-return";
import { noGuild, takeFromPool } from "./guild-pool";
import { holdItems, releaseGiveawayWin } from "./round-holds";
import type { GiveawayDoc, ObjectId, Session } from "./types";

/** 5000 -> "5,000" (messages). */
const count = (n: number) => n.toLocaleString("en-US");

export interface CreateGiveawayInput {
	durationSec: number;
	/** The items are from the prize pool of the host's guild (#6339). */
	fromPool?: boolean;
	/** Only members of the host's guild see and enter it (#6337). */
	guildOnly?: boolean;
	/** Inventory row ids of the host, or items of the prize pool. */
	itemIds: string[];
	maxEntries: number;
	message: string;
	title: string;
}

/** The guild of a host who gives something away to their guild alone. */
async function guildOfHost(
	hostId: string,
	{ fromPool, guildOnly }: CreateGiveawayInput,
	session: Session
) {
	if (!(guildOnly || fromPool)) {
		return;
	}
	const membership = await claimMembership(hostId, session);
	if (!membership) {
		throw noGuild();
	}
	if (fromPool && !guildCan(membership.rank, "pool")) {
		throw new CasinoError(
			403,
			"RANK",
			"Only an Officer or the Guildmaster can give away items from the prize pool."
		);
	}
	return membership.guildId;
}

/** Whoever starts one from the prize pool cannot arrange who is in time for it. */
function assertPoolRules(input: CreateGiveawayInput): void {
	if (!input.fromPool) {
		return;
	}
	if (input.durationSec < GUILD_POOL.minLengthSec) {
		throw new CasinoError(
			400,
			"POOL_LENGTH",
			"A giveaway from the prize pool runs for at least an hour."
		);
	}
	if (input.maxEntries !== 0) {
		throw new CasinoError(
			400,
			"POOL_ENTRIES",
			"A giveaway from the prize pool takes any number of entries."
		);
	}
}

/** new_giveaway.php: hold the host's items, create the giveaway, tell the feed or the guild. */
export async function createGiveaway(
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
	assertPoolRules(input);
	if (input.itemIds.length === 0) {
		throw new CasinoError(400, "MIN", "You have not added any items!");
	}
	const picked = new Set(input.itemIds).size;
	if (picked > GIVEAWAY_RULES.maxItems) {
		throw new CasinoError(
			400,
			"TOO_MANY_ITEMS",
			`A giveaway can hold at most ${count(GIVEAWAY_RULES.maxItems)} items. You picked ${count(picked)}: remove ${count(picked - GIVEAWAY_RULES.maxItems)} and try again.`
		);
	}
	return await withTransaction(async (session) => {
		await assertNotTradeBanned({ userId: user.id }, [], new Date(), session);
		const guildId = await guildOfHost(user.id, input, session);
		const guildMark = guildId ? { guildOnly: true } : {};
		const number = await nextRoundNumber("seq:giveaway", session);
		const serverSeed = generateServerSeed();
		const now = new Date();
		const endsAt = new Date(now.getTime() + input.durationSec * 1000);
		const [doc] = await GiveawayModel.create(
			[
				{
					clientSeed: generateClientSeed(),
					durationSec: input.durationSec,
					endsAt,
					...(input.fromPool ? { fromPool: true } : {}),
					guildId,
					...guildMark,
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
		const items: (ItemView & { giverId?: ObjectId })[] =
			guildId && input.fromPool
				? await takeFromPool(guildId, input.itemIds, giveawayLock(doc), session)
				: await holdItems(user.id, input.itemIds, giveawayLock(doc), session);
		const pot = items.reduce((acc, i) => acc + i.price, 0);
		await GiveawayItemModel.insertMany(
			items.map((i) => ({
				bankItemId: i.id,
				createdAt: now,
				giveawayId: doc._id,
				...guildMark,
				price: i.price,
				...(i.giverId
					? { userId: i.giverId }
					: { steamId: user.steamId ?? undefined, userId: user.id }),
			})),
			{ session }
		);
		await GiveawayModel.updateOne(
			{ _id: doc._id },
			{ $set: { itemCount: items.length, pot } },
			{ session }
		);
		if (guildId) {
			await announceToGuild(
				{
					_id: doc._id,
					endsAt,
					fromPool: input.fromPool,
					guildId,
					items: items.map((i) => ({ bankItemId: i.id, price: i.price })),
					number,
					startedAt: now,
					title,
				},
				user,
				session
			);
		} else {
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
		}
		return { id: String(doc._id), number, pot };
	}).finally(invalidateGiveawayList);
}

/** Pick the winner (provably fair) and hand out the items. Inside a transaction. */
export async function resolveGiveaway(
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
	await dropEntrantsWhoCannotWin(g, now, session);
	const entryCount = await GiveawayEntryModel.countDocuments(
		{ giveawayId: g._id },
		{ session }
	);
	if (entryCount === 0) {
		// Nobody entered, or nobody who did can win: the items go back.
		await returnToHost(g, "Your giveaway had no winner", session);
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
	await releaseGiveawayWin(
		giveawayLock(g),
		winner,
		g.hostId,
		session,
		Boolean(g.guildOnly)
	);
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
	if (g.guildOnly && g.guildId) {
		await logGuildEvent(
			g.guildId,
			"giveaway_won",
			{
				giveaway: { number: g.number, title: g.title },
				userId: winner.userId,
			},
			session
		);
	}
	return { number: g.number, returned: false, winnerId: String(winner.userId) };
}

/**
 * draw_giveaways.php job body: resolve every expired active giveaway.
 * Idempotent. One that cannot be drawn does not hold up the others: it is
 * thrown after them, so the job counts as failed and the next run tries again.
 */
export async function drawExpiredGiveaways(now = new Date()) {
	const due = await GiveawayModel.find(
		{ endsAt: { $lte: now }, status: "active" },
		{ _id: 1 },
		WITH_GUILD_ONLY
	)
		.sort({ endsAt: 1 })
		.limit(500)
		.lean();
	const results: { number: number; returned: boolean; winnerId: string }[] = [];
	const failed: Error[] = [];
	for (const g of due) {
		try {
			// biome-ignore lint/performance/noAwaitInLoops: one transaction per giveaway
			const r = await withTransaction((session) =>
				resolveGiveaway(g._id, session, { requireExpired: now })
			);
			if (r) {
				results.push(r);
			}
		} catch (error) {
			failed.push(
				new Error(`Giveaway ${String(g._id)} was not drawn`, { cause: error })
			);
		}
	}
	if (due.length > 0) {
		invalidateGiveawayList();
	}
	if (failed.length > 0) {
		throw new AggregateError(
			failed,
			failed.map(({ message }) => message).join(", ")
		);
	}
	return results;
}
