// Shared guards of the guild writes: who is acting, the actor's rank checked
// against the rule table, the seat-guarded member insert, and the error
// mapping of the unique indexes.
//
// Permission model (the rule table is `guildCan` / `canKickRank` in
// @hype/contracts/guilds-limits; every check reads the actor's member row
// inside the same transaction as the write):
// - the actor must be a member of THIS guild (`requireRank`), else 403
//   NOT_A_MEMBER; a rank that may not do the action is 403 GUILD_RANK_TOO_LOW;
// - writes that depend on a rank or owner read filter on it again
//   (`{ rank }`, `{ ownerId }`), so a concurrent promotion, kick or transfer
//   makes them match nothing (409 GUILD_CHANGED) instead of acting on stale
//   rights;
// - the member cap is a guarded `$inc` on Guild.memberCount against
//   Guild.seats in the same transaction as the member insert; one guild per
//   player is the unique index on GuildMember.userId.
import type { GuildAction, GuildRank } from "@hype/contracts/guilds-limits";
import { GUILD_PENDING_DAYS, guildCan } from "@hype/contracts/guilds-limits";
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

export type ObjectId = mongoose.Types.ObjectId;
export type Session = mongoose.ClientSession;

/** The signed-in player acting (user id + SteamID64 + display name). */
export interface GuildActor {
	id: string;
	name: string;
	steamId: string;
}

export const PENDING_MS = GUILD_PENDING_DAYS * 24 * 3600 * 1000;

export const oid = (id: string | ObjectId): ObjectId =>
	new mongoose.Types.ObjectId(String(id));

export const opts = (session: Session) => ({ session });

export const openPending = (now: Date) => ({ expiresAt: { $gt: now } });

const ACTION_TEXT: Record<GuildAction, string> = {
	disband: "disband it",
	edit: "change its settings",
	invite: "invite players",
	leave: "leave it",
	promote: "change ranks",
	requests: "answer join requests",
	transfer: "hand it over",
};

interface NotifyRow {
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
			payload: { href: `/guilds/${r.tag}`, tag: r.tag },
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

/** The actor's member row in `guild`, or 403 NOT_A_MEMBER. */
export async function requireMember(
	guild: GuildLean,
	userId: string,
	session: Session
): Promise<MemberLean> {
	const member = await GuildMemberModel.findOne(
		{ guildId: guild._id, userId: oid(userId) },
		null,
		opts(session)
	).lean<MemberLean>();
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
	session: Session
): Promise<MemberLean> {
	const member = await requireMember(guild, userId, session);
	if (!guildCan(member.rank, action)) {
		throw rankTooLow(ACTION_TEXT[action]);
	}
	return member;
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

/** Seat-guarded member insert (same transaction as the caller's other writes). */
export async function addMember(
	guild: GuildLean,
	player: { id: string | ObjectId; steamId: string },
	rank: GuildRank,
	session: Session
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
	new GuildError(409, "GUILD_TAG_TAKEN", "Another guild has this tag.");
export const nameTaken = () =>
	new GuildError(409, "GUILD_NAME_TAKEN", "Another guild has this name.");

/** Map an E11000 on guilds / guild_members to its domain error. */
export function mapDuplicate(error: unknown): unknown {
	if (!isDuplicateKeyError(error)) {
		return error;
	}
	const field = duplicateField(error);
	if (field === "tag") {
		return tagTaken();
	}
	if (field === "nameKey") {
		return nameTaken();
	}
	if (field === "userId") {
		return alreadyInGuild();
	}
	return error;
}
