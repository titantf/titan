// The prize pool of a guild (#6339). It has no rows of its own: an item in the
// pool is a held copy, held by the guild, and its row still names the member
// who put it in. It leaves in one way, into a guild-only giveaway an Officer
// or the Guildmaster starts (./giveaway.ts). It comes back when nobody wins,
// and a disbanded guild gives every item back to the member who added it, or to
// its Guildmaster when that member deleted their account.
import { GUILD_POOL, type GuildPool } from "@hype/contracts/guild-pool";
import { type GuildRank, guildCan } from "@hype/contracts/guilds-limits";
import {
	BankItemModel,
	GuildMemberModel,
	GuildModel,
	NotificationModel,
	UserModel,
} from "@hype/db";
import { withTransaction } from "@hype/db/lib/tx";

import { assertNotTradeBanned } from "../core/trade-bans";
import { claimMembership } from "../guilds/claim";
import { logGuildEvent } from "../guilds/events";
import { awardHeldItems, releaseHeldItems } from "../inventory/holds";
import { heldCopies, withCopy } from "../inventory/item-copies";
import { holdFilter } from "../inventory/item-gateway-hold";
import { transferBlocked } from "../market/transfer-guard";
import {
	heldItemViews,
	type ItemView,
	summaryOf,
	userSummaries,
} from "./common";
import { CasinoError } from "./errors";
import { holdItems, type LockRef, reholdItems } from "./round-holds";
import type { GiveawayDoc, ObjectId, Session } from "./types";

/** What holds the items of a pool. */
const poolLock = (guildId: ObjectId): LockRef => ({
	refId: guildId,
	refType: "GuildPool",
});

interface PoolRow {
	_id: ObjectId;
	depositedAt?: Date | null;
	steamId?: string | null;
	userId: ObjectId;
}

const rowsHeldBy = (ref: LockRef, session?: Session) =>
	BankItemModel.find(
		holdFilter(ref),
		{ depositedAt: 1, steamId: 1, userId: 1 },
		{ session }
	).lean<PoolRow[]>();

export const noGuild = () =>
	new CasinoError(403, "NO_GUILD", "You are not in a guild.");

/** To look, a player without a guild has no pool: nothing to find. */
const noPool = () =>
	new CasinoError(404, "NO_GUILD", "You are not in a guild.");

/**
 * A member puts items of their inventory in the pool of their guild, for
 * good. `holdItems` refuses what no giveaway takes either: favourites, medals
 * and items that may not be traded.
 */
export function addToPool(
	userId: string,
	itemIds: readonly string[]
): Promise<{ added: number; total: number }> {
	return withTransaction(async (session) => {
		await assertNotTradeBanned({ userId }, [], new Date(), session);
		const membership = await claimMembership(userId, session);
		if (!membership) {
			throw noGuild();
		}
		const { guildId } = membership;
		// Of two members at once one runs again, and counts what the other added.
		await GuildModel.updateOne(
			{ _id: guildId },
			{ $set: { updatedAt: new Date() } },
			{ session }
		);
		const pool = poolLock(guildId);
		const adding = new Set(itemIds).size;
		const total =
			adding +
			(await BankItemModel.countDocuments(holdFilter(pool), { session }));
		if (total > GUILD_POOL.maxItems) {
			throw new CasinoError(
				409,
				"POOL_FULL",
				`The prize pool holds up to ${GUILD_POOL.maxItems.toLocaleString("en-US")} items. Give some away first.`
			);
		}
		const items = await holdItems(userId, itemIds, pool, session);
		await logGuildEvent(
			guildId,
			"pool_added",
			{ items: await namesOf(items, session), userId },
			session
		);
		return { added: items.length, total };
	});
}

/** The items as the log names them: a wrapped present stays a present. */
async function namesOf(
	items: readonly ItemView[],
	session: Session
): Promise<string[]> {
	const copies = await heldCopies(
		items.map(({ id }) => id),
		null,
		session
	);
	return items.map((item) => withCopy(item, copies.get(item.id)).name);
}

/** What lies in the pool of the viewer's guild and who added it, newest first. */
export async function guildPool(userId: string): Promise<GuildPool> {
	const member = await GuildMemberModel.findOne(
		{ userId },
		{ guildId: 1, rank: 1 }
	).lean<{ guildId: ObjectId; rank: GuildRank }>();
	if (!member) {
		throw noPool();
	}
	const rows = await rowsHeldBy(poolLock(member.guildId));
	const ids = rows.map(({ _id }) => _id);
	const [views, copies, givers] = await Promise.all([
		heldItemViews(ids),
		heldCopies(ids, null),
		userSummaries(rows.map((row) => row.userId)),
	]);
	const byId = new Map(views.map((view) => [view.id, view]));
	const items = rows
		.toSorted(
			(a, b) =>
				(b.depositedAt?.getTime() ?? 0) - (a.depositedAt?.getTime() ?? 0)
		)
		.flatMap((row) => {
			const view = byId.get(String(row._id));
			return view
				? [
						{
							...withCopy(view, copies.get(view.id)),
							addedAt: (
								row.depositedAt ?? row._id.getTimestamp()
							).toISOString(),
							giver: summaryOf(givers, row.userId),
						},
					]
				: [];
		});
	return { canGive: guildCan(member.rank, "pool"), items };
}

/** An item of the pool in a giveaway, with the member who put it in. */
type PooledItem = ItemView & { giverId: ObjectId };

/**
 * Move items out of the pool into the giveaway `to`: all of them, or none.
 * What a member with a trade ban added stays where it is, as nobody enters
 * the giveaway of a banned host.
 */
export async function takeFromPool(
	guildId: ObjectId,
	itemIds: readonly string[],
	to: LockRef,
	session: Session
): Promise<PooledItem[]> {
	const wanted = new Set(itemIds);
	const rows = (await rowsHeldBy(poolLock(guildId), session)).filter((row) =>
		wanted.has(String(row._id))
	);
	const ids = rows.map(({ _id }) => _id);
	const moved =
		rows.length === wanted.size
			? await reholdItems(ids, poolLock(guildId), to, session)
			: 0;
	if (moved !== wanted.size) {
		throw new CasinoError(
			409,
			"ITEM_UNAVAILABLE",
			"One or more of the selected items is not in the prize pool any more."
		);
	}
	const blocked = await transferBlocked(rows, new Date(), session);
	if (blocked.some(Boolean)) {
		throw new CasinoError(
			409,
			"GIVER_BLOCKED",
			"One or more of the selected items is from a player who cannot trade now. Pick other items."
		);
	}
	const giverOf = new Map(rows.map((row) => [String(row._id), row.userId]));
	const items = await heldItemViews(ids, session);
	return items.flatMap((item) => {
		const giverId = giverOf.get(item.id);
		return giverId ? [{ ...item, giverId }] : [];
	});
}

/** The members whose items a giveaway from the pool holds. */
export const giversOf = (from: LockRef, session: Session) =>
	rowsHeldBy(from, session);

/** Nobody won: the items lie in the pool again, each still from its giver. */
export async function returnToPool(
	{ guildId }: Pick<GiveawayDoc, "guildId">,
	from: LockRef,
	session: Session
): Promise<void> {
	if (!guildId) {
		throw new Error("returnToPool: a giveaway from a pool has a guild");
	}
	const rows = await rowsHeldBy(from, session);
	await reholdItems(
		rows.map(({ _id }) => _id),
		from,
		poolLock(guildId),
		session
	);
}

const itemCount = (count: number) =>
	count === 1 ? "the item" : `the ${count} items`;

/**
 * The guild is disbanded: each item goes back to the member who added it. What
 * is from a deleted account goes to the Guildmaster, who cannot delete theirs.
 */
export async function emptyPool(
	guild: { _id: ObjectId; ownerId: ObjectId },
	session: Session
): Promise<void> {
	const pool = poolLock(guild._id);
	const rows = await rowsHeldBy(pool, session);
	if (rows.length === 0) {
		return;
	}
	const users = await UserModel.find(
		{ _id: { $in: [guild.ownerId, ...rows.map(({ userId }) => userId)] } },
		{ steamId: 1 },
		{ session }
	).lean<{ _id: ObjectId; steamId?: string | null }[]>();
	const steamIds = new Map(users.map((u) => [String(u._id), u.steamId]));
	const back = new Map<string, number>();
	const left: ObjectId[] = [];
	for (const { _id, userId } of rows) {
		const giver = String(userId);
		if (steamIds.has(giver)) {
			back.set(giver, (back.get(giver) ?? 0) + 1);
		} else {
			left.push(_id);
		}
	}
	const notices = [...back].map(([recipientId, count]) => ({
		message: `Your guild was disbanded, so we returned ${itemCount(count)} you added to its prize pool to your inventory.`,
		recipientId,
	}));
	if (left.length > 0) {
		const recipientId = String(guild.ownerId);
		await awardHeldItems(
			pool,
			{ steamId: steamIds.get(recipientId), userId: recipientId },
			session,
			{ scope: { ids: left } }
		);
		notices.push({
			message: `Your guild was disbanded, so you got ${itemCount(left.length)} in its prize pool from players who deleted their account.`,
			recipientId,
		});
	}
	await releaseHeldItems(pool, session);
	await NotificationModel.insertMany(
		notices.map((notice) => ({
			...notice,
			category: "system",
			payload: { href: "/inventory" },
			title: "Prize pool",
			type: "guild.pool.returned",
		})),
		{ session }
	);
}
