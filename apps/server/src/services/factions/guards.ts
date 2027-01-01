// Shared by the faction mutations (./membership.ts, ./ranks.ts): who is
// acting, the rank checks, the cap-guarded member insert and removal, the
// pending-row helpers and the team notifications.
//
// Permission model (the rule table is `factionCan` / `canKickRank` in
// @hype/contracts/factions-limits; every check below reads the actor's member
// row inside the same transaction as the write):
// - the actor must be a member of THIS faction (`requireRank`), else 403
//   NOT_A_MEMBER; a rank that may not do the action is 403 FACTION_RANK_TOO_LOW;
// - writes that depend on a rank or owner read filter on it again
//   (`{ rank }`, `{ ownerId }`), so a concurrent promotion, kick or transfer
//   makes them match nothing (409 FACTION_CHANGED) instead of acting on stale
//   rights;
// - the member cap is a guarded `$inc` on Faction.memberCount in the same
//   transaction as the member insert; one faction per player is the unique
//   index on FactionMember.userId.
import {
	FACTION_MEMBER_CAP,
	FACTION_PENDING_DAYS,
	type FactionAction,
	type FactionRank,
	factionCan,
} from "@hype/contracts/factions-limits";
import {
	FactionMemberModel,
	FactionModel,
	FactionPendingModel,
	mongoose,
	NotificationModel,
} from "@hype/db";
import { isDuplicateKeyError } from "@hype/db/lib/errors";

import { lockSends } from "../support/mongo";
import type { FactionLean, MemberLean } from "./dto";
import {
	alreadyInFaction,
	FactionError,
	factionChanged,
	factionFull,
	factionNotFound,
	memberNotFound,
	notAMember,
	rankTooLow,
} from "./errors";

export type ObjectId = mongoose.Types.ObjectId;
export type Session = mongoose.ClientSession;

/** The signed-in player acting (user id + SteamID64 + display name). */
export interface FactionActor {
	id: string;
	name: string;
	steamId: string;
}

export const PENDING_MS = FACTION_PENDING_DAYS * 24 * 3600 * 1000;

export const oid = (id: string | ObjectId): ObjectId =>
	new mongoose.Types.ObjectId(String(id));

export const opts = (session: Session) => ({ session });

const ACTION_TEXT: Record<FactionAction, string> = {
	disband: "disband it",
	edit: "change its settings",
	invite: "invite players",
	leave: "leave it",
	promote: "change ranks",
	requests: "answer join requests",
	transfer: "hand it over",
};

export const KICK_TEXT: Record<FactionRank, string> = {
	member: "remove members",
	officer: "remove officers",
	owner: "remove the owner",
};

/* --------------------------------- helpers -------------------------------- */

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
			payload: { href: `/factions/${r.tag}`, tag: r.tag },
			recipientId: oid(r.recipientId),
			...(r.senderId ? { senderId: oid(r.senderId) } : {}),
			title: r.title,
			type: r.type,
		})),
		session ? { session } : {}
	);
}

export async function loadFactionByTag(
	tag: string,
	session?: Session
): Promise<FactionLean> {
	const faction = await FactionModel.findOne(
		{ tag },
		null,
		session ? { session } : {}
	).lean<FactionLean>();
	if (!faction) {
		throw factionNotFound();
	}
	return faction;
}

/** The actor's member row in `faction`, or 403 NOT_A_MEMBER. */
export async function requireMember(
	faction: FactionLean,
	userId: string,
	session: Session
): Promise<MemberLean> {
	const member = await FactionMemberModel.findOne(
		{ factionId: faction._id, userId: oid(userId) },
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
	faction: FactionLean,
	userId: string,
	action: FactionAction,
	session: Session
): Promise<MemberLean> {
	const member = await requireMember(faction, userId, session);
	if (!factionCan(member.rank, action)) {
		throw rankTooLow(ACTION_TEXT[action]);
	}
	return member;
}

export async function targetMember(
	faction: FactionLean,
	userId: string,
	session: Session
): Promise<MemberLean> {
	if (!mongoose.isObjectIdOrHexString(userId)) {
		throw memberNotFound();
	}
	const member = await FactionMemberModel.findOne(
		{ factionId: faction._id, userId: oid(userId) },
		null,
		opts(session)
	).lean<MemberLean>();
	if (!member) {
		throw memberNotFound();
	}
	return member;
}

/** Cap-guarded member insert (same transaction as the caller's other writes). */
export async function addMember(
	faction: FactionLean,
	player: { id: string | ObjectId; steamId: string },
	rank: FactionRank,
	session: Session
): Promise<void> {
	const bumped = await FactionModel.updateOne(
		{ _id: faction._id, memberCount: { $lt: FACTION_MEMBER_CAP } },
		{ $inc: { memberCount: 1 } },
		opts(session)
	);
	if (bumped.matchedCount === 0) {
		throw factionFull(FACTION_MEMBER_CAP);
	}
	try {
		await FactionMemberModel.create(
			[
				{
					factionId: faction._id,
					rank,
					steamId: player.steamId,
					userId: oid(player.id),
				},
			],
			opts(session)
		);
	} catch (error) {
		if (isDuplicateKeyError(error)) {
			throw alreadyInFaction();
		}
		throw error;
	}
	// A player in a faction has no use for other invites or requests.
	await FactionPendingModel.deleteMany(
		{ userId: oid(player.id) },
		opts(session)
	);
}

/** Remove a member row (guarded on its rank) and give the slot back. */
export async function removeMember(
	faction: FactionLean,
	member: MemberLean,
	session: Session
): Promise<void> {
	const removed = await FactionMemberModel.deleteOne(
		{ _id: member._id, factionId: faction._id, rank: member.rank },
		opts(session)
	);
	if (removed.deletedCount === 0) {
		throw factionChanged();
	}
	await FactionModel.updateOne(
		{ _id: faction._id },
		{ $inc: { memberCount: -1 } },
		opts(session)
	);
}

/**
 * Write the faction in the transaction that files an invite or a request. A
 * disband at the same moment then meets this write and one of the two runs
 * again, so no pending row outlives its faction.
 */
export async function holdFaction(
	faction: FactionLean,
	session: Session
): Promise<void> {
	const held = await FactionModel.updateOne(
		{ _id: faction._id },
		{ $set: { updatedAt: new Date() } },
		opts(session)
	);
	if (held.matchedCount === 0) {
		throw factionChanged();
	}
}

/**
 * Before the player's open requests are counted: of two requests at once, also
 * to two factions, one runs again and then counts the other.
 */
export const holdRequests = (actor: FactionActor, session: Session) =>
	lockSends(`faction-requests:${actor.id}`, session);

export const openPending = (now: Date) => ({ expiresAt: { $gt: now } });

export async function officerIds(
	faction: FactionLean,
	session: Session
): Promise<ObjectId[]> {
	const rows = await FactionMemberModel.find(
		{ factionId: faction._id, rank: { $in: ["owner", "officer"] } },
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
	new FactionError(409, "FACTION_TAG_TAKEN", "Another faction has this tag.");
export const nameTaken = () =>
	new FactionError(409, "FACTION_NAME_TAKEN", "Another faction has this name.");

/** Map an E11000 on factions / faction_members to its domain error. */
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
		return alreadyInFaction();
	}
	return error;
}
