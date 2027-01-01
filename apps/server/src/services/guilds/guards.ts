// Shared guards of the guild writes: who is acting, the actor's rank checked
// against the rule table, the seat-guarded member insert, and the error
// mapping of the unique indexes.
//
// Permission model (the rule table is `guildCan` / `canKickRank` in
// @hype/contracts/guilds-limits; every check reads the actor's member row
// inside the same transaction as the write):
// - the actor must be a member of THIS guild (`requireRank`), else 403
//   NOT_A_MEMBER; a rank that may not do the action is 403 GUILD_RANK_TOO_LOW;
// - root is let in without a seat by ./root-access, never here;
// - writes that depend on a rank or owner read filter on it again
//   (`{ rank }`, `{ ownerId }`), so a concurrent promotion, kick or transfer
//   makes them match nothing (409 GUILD_CHANGED) instead of acting on stale
//   rights;
// - the member cap is a guarded `$inc` on Guild.memberCount against
//   Guild.seats in the same transaction as the member insert; one guild per
//   player is the unique index on GuildMember.userId.
import { guildLookKey } from "@hype/contracts/guild-keys";
import {
	GUILD_PENDING_DAYS,
	type GuildAction,
	type GuildRank,
	guildCan,
} from "@hype/contracts/guilds-limits";
import {
	GUILD_BASE_SEATS,
	GUILD_MAX_SEATS,
	guildSeats,
} from "@hype/contracts/guilds-rules";
import {
	GuildMemberModel,
	GuildModel,
	GuildPendingModel,
	mongoose,
	NotificationModel,
} from "@hype/db";
import { isDuplicateKeyError } from "@hype/db/lib/errors";

import { leaveGuildGiveaways } from "../casino/giveaway-members";
import { leaveGuildEvents } from "../events/guild-exits";
import { memberLeavesStadiums } from "../inventory/pets/stadium-exits";
import { leaveGuildPosts } from "../market/guild-post-exits";
import {
	guildChatMemberChanged,
	guildChatMemberLeft,
} from "../social/groups/guild-hooks";
import { shareGuildMoment } from "../social/moment-events";
import type { GuildLean, MemberLean } from "./dto";
import {
	alreadyInGuild,
	GuildError,
	guildChanged,
	guildFull,
	guildNotFound,
	memberNotFound,
	notAMember,
	rankTooLow,
} from "./errors";
import { type JoinedVia, logGuildEvent } from "./events";

export type ObjectId = mongoose.Types.ObjectId;
export type Session = mongoose.ClientSession;

/** The signed-in player acting (user id + SteamID64 + display name). */
export interface GuildActor {
	id: string;
	name: string;
	/** The role of the request: root opens every guild (#5077). */
	role?: string | null;
	steamId: string;
}

export const PENDING_MS = GUILD_PENDING_DAYS * 24 * 3600 * 1000;

export const oid = (id: string | ObjectId): ObjectId =>
	new mongoose.Types.ObjectId(String(id));

export const opts = (session: Session) => ({ session });

/**
 * Same account? Ids compared as ObjectIds, so an upper-case hex spelling of
 * the actor's own id is still the actor.
 */
export const sameAccount = (
	a: string | ObjectId | null | undefined,
	b: string | ObjectId | null | undefined
): boolean =>
	Boolean(a && b) &&
	mongoose.isObjectIdOrHexString(String(a)) &&
	mongoose.isObjectIdOrHexString(String(b)) &&
	oid(a as string).equals(oid(b as string));

/**
 * Guard of every transfer between two members (today: the ownership
 * transfer). Refuses when both sides are one account: the same user id, the
 * same member row, or the same SteamID. A later transfer of credits, items
 * or a guild bank must call it too, so a member can never move value to
 * themselves through the guild.
 */
export function requireOtherAccount(
	from: Pick<MemberLean, "_id" | "steamId" | "userId">,
	to: Pick<MemberLean, "_id" | "steamId" | "userId">
): void {
	if (
		sameAccount(from.userId, to.userId) ||
		String(from._id) === String(to._id) ||
		(from.steamId && from.steamId === to.steamId)
	) {
		throw new GuildError(
			400,
			"CANNOT_TRANSFER_TO_SELF",
			"You cannot transfer to yourself."
		);
	}
}

/**
 * Stored keys of a tag and name: the lower-case name and the look-alike keys
 * of both. 400 when nothing visible is left of either (the schemas refuse
 * that first; this guards the service when called directly).
 */
export function guildKeys(input: { name?: string; tag?: string }): {
	nameKey?: string;
	nameLookKey?: string;
	tagLookKey?: string;
} {
	const out: { nameKey?: string; nameLookKey?: string; tagLookKey?: string } =
		{};
	if (input.tag !== undefined) {
		out.tagLookKey = guildLookKey(input.tag);
		if (!out.tagLookKey) {
			throw new GuildError(
				400,
				"GUILD_TAG_INVALID",
				"Use visible letters or digits."
			);
		}
	}
	if (input.name !== undefined) {
		out.nameKey = input.name.toLowerCase();
		out.nameLookKey = guildLookKey(input.name);
		if (!out.nameLookKey) {
			throw new GuildError(
				400,
				"GUILD_NAME_INVALID",
				"Use visible letters or digits."
			);
		}
	}
	return out;
}

export const openPending = (now: Date) => ({ expiresAt: { $gt: now } });

const ACTION_TEXT: Record<GuildAction, string> = {
	contracts: "pick or pin guild contracts",
	disband: "disband it",
	edit: "change its settings",
	events: "plan guild events",
	invite: "invite players",
	land: "buy or plant guild land",
	leave: "leave it",
	moderate: "pin or remove posts",
	pool: "give away what is in its prize pool",
	post: "write posts",
	promote: "change ranks",
	requests: "answer join requests",
	transfer: "hand it over",
};

interface NotifyRow {
	/** Where it leads; the guild's page without it. */
	href?: string;
	message: string;
	recipientId: ObjectId | string;
	senderId?: ObjectId | string;
	tag: string;
	title: string;
	type: string;
}

/** Team notifications (push falls back to the "Team update" title). */
export async function notifyAll(
	rows: NotifyRow[],
	session?: Session
): Promise<void> {
	if (rows.length === 0) {
		return;
	}
	await NotificationModel.insertMany(
		rows.map((r) => ({
			category: "team",
			message: r.message,
			payload: { href: r.href ?? `/guilds/${r.tag}`, tag: r.tag },
			recipientId: oid(r.recipientId),
			...(r.senderId ? { senderId: oid(r.senderId) } : {}),
			title: r.title,
			type: r.type,
		})),
		session ? { session } : {}
	);
}

export async function loadGuildByTag(
	tag: string,
	session?: Session
): Promise<GuildLean> {
	const guild = await GuildModel.findOne(
		{ tag },
		null,
		session ? { session } : {}
	).lean<GuildLean>();
	if (!guild) {
		throw guildNotFound();
	}
	return guild;
}

/** The player's member row in `guild`, null without one (reads pass no session). */
export async function findMember(
	guild: GuildLean,
	userId: string,
	session?: Session
): Promise<MemberLean | null> {
	return await GuildMemberModel.findOne(
		{ guildId: guild._id, userId: oid(userId) },
		null,
		session ? opts(session) : {}
	).lean<MemberLean>();
}

/** The actor's member row in `guild`, or 403 NOT_A_MEMBER. */
export async function requireMember(
	guild: GuildLean,
	userId: string,
	session?: Session
): Promise<MemberLean> {
	const member = await findMember(guild, userId, session);
	if (!member) {
		throw notAMember();
	}
	return member;
}

/** The actor's member row, checked against the rule table for `action`. */
export async function requireRank(
	guild: GuildLean,
	userId: string,
	action: GuildAction,
	session?: Session
): Promise<MemberLean> {
	const member = await requireMember(guild, userId, session);
	if (!guildCan(member.rank, action)) {
		throw rankTooLow(ACTION_TEXT[action]);
	}
	return member;
}

/**
 * `requireRank` for a write that lets others in (a link, an invite). It also
 * writes the actor's row, so a kick or a lower rank at the same moment
 * conflicts with it instead of missing the new link or invite (#4597).
 */
export async function holdRank(
	guild: GuildLean,
	userId: string,
	action: GuildAction,
	session: Session
): Promise<MemberLean> {
	const member = await requireRank(guild, userId, action, session);
	const held = await GuildMemberModel.updateOne(
		{ _id: member._id, rank: member.rank },
		{ $set: { updatedAt: new Date() } },
		opts(session)
	);
	if (held.matchedCount === 0) {
		throw guildChanged();
	}
	return member;
}

/**
 * Writes the guild's row, for a write that depends on what the guild has now
 * (its open links, its pinned post): of two officers at once one runs again,
 * and then sees what the other left.
 */
export async function holdGuild(
	guild: GuildLean,
	session: Session
): Promise<void> {
	const held = await GuildModel.updateOne(
		{ _id: guild._id },
		{ $set: { updatedAt: new Date() } },
		opts(session)
	);
	if (held.matchedCount === 0) {
		throw guildChanged();
	}
}

/** A member of `guild` the actor acts on, or 404 MEMBER_NOT_FOUND. */
export async function targetMember(
	guild: GuildLean,
	userId: string,
	session: Session
): Promise<MemberLean> {
	if (!mongoose.isObjectIdOrHexString(userId)) {
		throw memberNotFound();
	}
	const member = await GuildMemberModel.findOne(
		{ guildId: guild._id, userId: oid(userId) },
		null,
		opts(session)
	).lean<MemberLean>();
	if (!member) {
		throw memberNotFound();
	}
	return member;
}

/** 409 GUILD_FULL when every seat is taken (pre-check before a request or invite). */
export function requireFreeSeat(guild: GuildLean): void {
	const seats = guildSeats(guild.seats);
	if ((guild.memberCount ?? 0) >= seats) {
		throw guildFull(seats);
	}
}

/**
 * Seats as the database sees them inside the guarded `$inc`: the stored
 * value (base for rows from before the field), never above the max.
 */
const SEATS_EXPR = {
	$min: [{ $ifNull: ["$seats", GUILD_BASE_SEATS] }, GUILD_MAX_SEATS],
};

/**
 * Seat-guarded member insert (same transaction as the caller's other writes).
 * Logs "founded" for the owner of a new guild, else "joined" with `joined`
 * (how the player came in; an open guild when left out).
 */
export async function addMember(
	guild: GuildLean,
	player: { id: string | ObjectId; steamId: string },
	rank: GuildRank,
	session: Session,
	joined: JoinedVia = { via: "open" }
): Promise<void> {
	const bumped = await GuildModel.updateOne(
		{ _id: guild._id, $expr: { $lt: ["$memberCount", SEATS_EXPR] } },
		{ $inc: { memberCount: 1 } },
		opts(session)
	);
	if (bumped.matchedCount === 0) {
		throw guildFull(guildSeats(guild.seats));
	}
	try {
		await GuildMemberModel.create(
			[
				{
					guildId: guild._id,
					rank,
					steamId: player.steamId,
					userId: oid(player.id),
				},
			],
			opts(session)
		);
	} catch (error) {
		if (isDuplicateKeyError(error)) {
			throw alreadyInGuild();
		}
		throw error;
	}
	// A player in a guild has no use for other invites or requests.
	await GuildPendingModel.deleteMany({ userId: oid(player.id) }, opts(session));
	await logGuildEvent(
		guild._id,
		rank === "owner" ? "founded" : "joined",
		rank === "owner"
			? { userId: player.id }
			: { byId: joined.byId, userId: player.id, via: joined.via },
		session
	);
	// A founder has their own post (./founding-post.ts).
	if (rank !== "owner") {
		await shareGuildMoment("guild_joined", player.id, guild, session);
	}
	await guildChatMemberChanged(guild._id, oid(player.id), session);
}

/** Remove a member row (guarded on its rank) and give the seat back. */
export async function removeMember(
	guild: GuildLean,
	member: MemberLean,
	session: Session
): Promise<void> {
	const removed = await GuildMemberModel.deleteOne(
		{ _id: member._id, guildId: guild._id, rank: member.rank },
		opts(session)
	);
	if (removed.deletedCount === 0) {
		throw guildChanged();
	}
	await GuildModel.updateOne(
		{ _id: guild._id },
		{ $inc: { memberCount: -1 } },
		opts(session)
	);
	await guildChatMemberLeft(guild._id, member.userId, session);
	await memberLeavesStadiums(guild._id, member.userId, session);
	await leaveGuildGiveaways(guild._id, member.userId, session);
	await leaveGuildEvents(guild._id, member.userId, session);
	await leaveGuildPosts(guild._id, member.userId, session);
}

/** User ids of the owner and the officers (join request notifications). */
export async function officerIds(
	guild: GuildLean,
	session: Session
): Promise<ObjectId[]> {
	const rows = await GuildMemberModel.find(
		{ guildId: guild._id, rank: { $in: ["owner", "officer"] } },
		"userId",
		opts(session)
	).lean<{ userId: ObjectId }[]>();
	return rows.map((r) => r.userId);
}

function duplicateField(error: unknown): string | null {
	const pattern = (error as { keyPattern?: Record<string, unknown> })
		.keyPattern;
	return pattern ? (Object.keys(pattern)[0] ?? null) : null;
}

/** 409 for a taken tag or name (pre-check and E11000 share it). */
export const tagTaken = () =>
	new GuildError(
		409,
		"GUILD_TAG_TAKEN",
		"Another guild has this tag or one that looks the same."
	);
export const nameTaken = () =>
	new GuildError(
		409,
		"GUILD_NAME_TAKEN",
		"Another guild has this name or one that looks the same."
	);

/** Filter: another guild (not `exceptId`) holds this tag or one that reads the same. */
export const tagClash = (
	tag: string,
	tagLookKey: string,
	exceptId?: ObjectId
) => ({
	$or: [{ tag }, { tagLookKey }],
	...(exceptId ? { _id: { $ne: exceptId } } : {}),
});

/** Filter: another guild holds this name (any case) or one that reads the same. */
export const nameClash = (
	nameKey: string,
	nameLookKey: string,
	exceptId?: ObjectId
) => ({
	$or: [{ nameKey }, { nameLookKey }],
	...(exceptId ? { _id: { $ne: exceptId } } : {}),
});

/** Map an E11000 on guilds / guild_members to its domain error. */
export function mapDuplicate(error: unknown): unknown {
	if (!isDuplicateKeyError(error)) {
		return error;
	}
	const field = duplicateField(error);
	if (field === "tag" || field === "tagLookKey") {
		return tagTaken();
	}
	if (field === "nameKey" || field === "nameLookKey") {
		return nameTaken();
	}
	if (field === "userId") {
		return alreadyInGuild();
	}
	return error;
}
