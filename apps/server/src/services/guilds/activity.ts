// GET /api/guilds/:tag/activity: the guild log, newest first, a page at a
// time (cursor on the row id). Everyone sees joins, leaves, kicks, ranks and
// hand-overs; contract lines (the public page shows no contracts either) and
// removed posts are for members only. A rare drop is left out while its finder keeps their
// profile or inventory private, as in the public drops feed; the query leaves
// those lines out, so a page is never short or empty with older lines below it.
//
// Members who joined before the log existed have no "joined" line. The first
// page writes one for each from their member row (`joinedAt`, the real join
// date; "founded" for the owner when the guild has none), once: the row id
// is made from the join time and the guild and player, so the log stays in
// time order and a second reader's insert is a duplicate that is skipped.
import { createHash } from "node:crypto";

import {
	GUILD_MEMBER_EVENT_KINDS,
	type GuildActivity,
	type GuildDropHow,
	type GuildEvent,
} from "@hype/contracts/guild-social";
import type { ItemCopyView } from "@hype/contracts/item-copy";
import { GuildEventModel, GuildMemberModel, mongoose } from "@hype/db";
import { isDuplicateKeyError } from "@hype/db/lib/errors";
import { type OwnerPageViewer, opensEveryPage } from "../../lib/owner-or-root";
import { copyStates } from "../core/item-links";
import { loadUserCards } from "../core/user-cards";
import { loadHistoryItems } from "../inventory/history-items";
import { loadHistoryPlayers } from "../inventory/history-players";
import { serialCopies, withCopy } from "../inventory/item-copies";
import type { GuildLean, MemberLean } from "./dto";
import { loadGuildByTag, type ObjectId, oid } from "./guards";
import { toPlayer } from "./read";

interface EventLean {
	_id: ObjectId;
	byId?: ObjectId | null;
	contract?: string | null;
	createdAt: Date;
	giveaway?: GuildEvent["giveaway"] | null;
	how?: GuildDropHow | null;
	itemId?: ObjectId | null;
	items?: string[] | null;
	kind: GuildEvent["kind"];
	level?: number | null;
	medal?: GuildEvent["medal"];
	/** The copy, on drop lines written since #1621. */
	serial?: number | null;
	userId?: ObjectId | null;
	via?: GuildEvent["via"];
}

/** Row id from a time and a stable key: same inputs, same id. */
function stableId(at: Date, key: string): ObjectId {
	const seconds = Math.max(0, Math.floor(at.getTime() / 1000));
	const time = seconds.toString(16).padStart(8, "0").slice(-8);
	const rest = createHash("sha1").update(key).digest("hex").slice(0, 16);
	return new mongoose.Types.ObjectId(`${time}${rest}`);
}

/** Write the missing "joined" / "founded" lines of current members (see top). */
async function backfillJoins(guild: GuildLean): Promise<void> {
	const members = await GuildMemberModel.find(
		{ guildId: guild._id },
		"joinedAt rank userId"
	).lean<MemberLean[]>();
	if (members.length === 0) {
		return;
	}
	const logged = new Set(
		(
			await GuildEventModel.distinct("userId", {
				guildId: guild._id,
				kind: { $in: ["founded", "joined"] },
				userId: { $in: members.map((m) => m.userId) },
			})
		).map(String)
	);
	const missing = members.filter((m) => !logged.has(String(m.userId)));
	if (missing.length === 0) {
		return;
	}
	const founded = await GuildEventModel.exists({
		guildId: guild._id,
		kind: "founded",
	});
	const rows = missing.map((m) => {
		const owner = !founded && String(m.userId) === String(guild.ownerId);
		const at = m.joinedAt ?? new Date(0);
		return {
			_id: stableId(at, `${guild._id}:${m.userId}`),
			createdAt: at,
			guildId: guild._id,
			kind: owner ? "founded" : "joined",
			userId: m.userId,
		};
	});
	try {
		// Driver insert: keeps the join date as `createdAt` (no timestamps).
		await GuildEventModel.collection.insertMany(rows, { ordered: false });
	} catch (error) {
		if (!isDuplicateKeyError(error)) {
			throw error;
		}
	}
}

/** The viewer is a member of `guild`. */
/** Who reads the members' lines of the log too: a member, and root (#5077). */
async function readsAll(
	guild: GuildLean,
	viewer: OwnerPageViewer | null
): Promise<boolean> {
	if (!viewer) {
		return false;
	}
	return (
		opensEveryPage(viewer.role) ||
		Boolean(
			await GuildMemberModel.exists({
				guildId: guild._id,
				userId: oid(viewer.id),
			})
		)
	);
}

/**
 * The details of the found copies, by serial, as they are now. None for a copy
 * in a private inventory, and none for one that somebody wrapped since: the
 * line says what was found, so it cannot show the present.
 */
async function foundCopies(
	drops: readonly EventLean[]
): Promise<Map<number, ItemCopyView>> {
	const serials = drops.flatMap((r) => r.serial ?? []);
	const [copies, states] = await Promise.all([
		serialCopies(serials, null),
		copyStates(serials.map(String)),
	]);
	return new Map(
		[...copies].filter(
			([serial, copy]) =>
				!(copy.wrap || states.get(String(serial))?.privateOwner)
		)
	);
}

/** The finders in the guild's drop lines who keep their items private. */
async function hiddenFinders(guildId: ObjectId): Promise<ObjectId[]> {
	const finders = await GuildEventModel.distinct("userId", {
		guildId,
		kind: "drop",
	});
	const players = await loadHistoryPlayers(finders, null);
	return finders.flatMap((id) => (id && players.isPrivate(id) ? [id] : []));
}

/** The items of a page's drop lines. */
async function dropsOf(
	rows: EventLean[]
): Promise<Map<string, NonNullable<GuildEvent["drop"]>>> {
	const drops = rows.filter((r) => r.kind === "drop");
	const [items, copies] = await Promise.all([
		loadHistoryItems(drops.map((r) => r.itemId)),
		foundCopies(drops),
	]);
	return new Map(
		drops.flatMap((r) => {
			const found = items.get(String(r.itemId));
			if (!found) {
				return [];
			}
			const { description: _description, ...item } = found;
			const drop = {
				how: r.how ?? ("drop" as const),
				item: withCopy(item, copies.get(r.serial ?? 0)),
			};
			return [[String(r._id), drop] as const];
		})
	);
}

export async function guildActivity(
	tag: string,
	viewer: OwnerPageViewer | null,
	{ cursor, limit }: { cursor?: string; limit: number }
): Promise<GuildActivity> {
	const guild = await loadGuildByTag(tag);
	const [all, hidden] = await Promise.all([
		readsAll(guild, viewer),
		hiddenFinders(guild._id),
		cursor ? undefined : backfillJoins(guild),
	]);
	const rows = await GuildEventModel.find({
		$nor: [{ kind: "drop", userId: { $in: hidden } }],
		guildId: guild._id,
		...(cursor ? { _id: { $lt: oid(cursor) } } : {}),
		...(all ? {} : { kind: { $nin: [...GUILD_MEMBER_EVENT_KINDS] } }),
	})
		.sort({ _id: -1 })
		.limit(limit + 1)
		.lean<EventLean[]>();
	const page = rows.slice(0, limit);
	const [cards, drops] = await Promise.all([
		loadUserCards(page.flatMap((r) => [r.userId, r.byId])),
		dropsOf(page),
	]);
	const player = (id?: ObjectId | null) =>
		id ? toPlayer(String(id), cards.get(String(id))) : null;
	const items = page.flatMap((r): GuildEvent[] => {
		const drop = drops.get(String(r._id)) ?? null;
		if (r.kind === "drop" && !drop) {
			return [];
		}
		return [
			{
				at: r.createdAt.toISOString(),
				by: player(r.byId),
				contract: r.contract ?? null,
				drop,
				...(r.giveaway ? { giveaway: r.giveaway } : {}),
				id: String(r._id),
				...(r.items ? { items: r.items } : {}),
				kind: r.kind,
				...(r.level ? { level: r.level } : {}),
				medal: r.medal ?? null,
				player: player(r.userId),
				via: r.via ?? null,
			},
		];
	});
	const last = page.at(-1);
	return {
		items,
		nextCursor: rows.length > limit && last ? String(last._id) : null,
		now: new Date().toISOString(),
	};
}
