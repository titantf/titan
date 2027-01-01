// Faction mutations by players: create, settings, join / request / invite,
// accept and decline. Ranks, transfer, kick, leave and disband are in
// ./ranks.ts; the permission model and its checks in ./guards.ts.

import type {
	CreateFactionInput,
	FactionJoinResult,
	UpdateFactionInput,
} from "@hype/contracts/factions";
import {
	FACTION_MAX_OPEN_INVITES,
	FACTION_MAX_OPEN_REQUESTS,
	FACTION_MEMBER_CAP,
} from "@hype/contracts/factions-limits";
import {
	FactionMemberModel,
	FactionModel,
	FactionPendingModel,
	mongoose,
	ProfileModel,
} from "@hype/db";
import { withTransaction } from "@hype/db/lib/tx";
import { assertNotBlocked, blockersAmong } from "../social/block-checks";
import { clearCache } from "../stats/cache";
import type { FactionLean, PendingLean } from "./dto";
import {
	alreadyInFaction,
	FactionError,
	factionChanged,
	factionFull,
} from "./errors";
import {
	addMember,
	type FactionActor,
	holdFaction,
	holdRequests,
	loadFactionByTag,
	mapDuplicate,
	nameTaken,
	notifyAll,
	type ObjectId,
	officerIds,
	oid,
	openPending,
	opts,
	PENDING_MS,
	requireRank,
	type Session,
	tagTaken,
} from "./guards";
import { afterMembershipChange, FACTION_LIST_CACHE } from "./stats";

/* --------------------------------- create --------------------------------- */

type CreateInput = Required<
	Pick<CreateFactionInput, "color" | "description" | "emblem" | "joinMode">
> & { name: string; tag: string };

/** Create a faction with the actor as its owner (actor must be in no faction). */
export async function createFaction(
	actor: FactionActor,
	input: CreateInput
): Promise<FactionLean> {
	const nameKey = input.name.toLowerCase();
	let created: FactionLean;
	try {
		created = await withTransaction(async (session) => {
			if (
				await FactionMemberModel.exists({ userId: oid(actor.id) }).session(
					session
				)
			) {
				throw alreadyInFaction();
			}
			if (await FactionModel.exists({ tag: input.tag }).session(session)) {
				throw tagTaken();
			}
			if (await FactionModel.exists({ nameKey }).session(session)) {
				throw nameTaken();
			}
			const [doc] = await FactionModel.create(
				[
					{
						color: input.color,
						description: input.description,
						emblem: input.emblem,
						joinMode: input.joinMode,
						memberCount: 0,
						name: input.name,
						nameKey,
						ownerId: oid(actor.id),
						tag: input.tag,
					},
				],
				opts(session)
			);
			if (!doc) {
				throw new Error("faction insert returned nothing");
			}
			const faction = doc.toObject() as unknown as FactionLean;
			await addMember(faction, actor, "owner", session);
			// The row read above predates the owner's seat (`$inc` in addMember).
			return { ...faction, memberCount: (faction.memberCount ?? 0) + 1 };
		});
	} catch (error) {
		throw mapDuplicate(error);
	}
	await afterMembershipChange(created._id);
	return created;
}

/* -------------------------------- settings -------------------------------- */

/** Owner: description, join mode, emblem, colour. */
export async function updateFaction(
	actor: FactionActor,
	tag: string,
	input: UpdateFactionInput
): Promise<void> {
	await withTransaction(async (session) => {
		const faction = await loadFactionByTag(tag, session);
		await requireRank(faction, actor.id, "edit", session);
		const set: Record<string, unknown> = {};
		for (const key of ["color", "description", "emblem", "joinMode"] as const) {
			if (input[key] !== undefined) {
				set[key] = input[key];
			}
		}
		const result = await FactionModel.updateOne(
			{ _id: faction._id, ownerId: oid(actor.id) },
			{ $set: set },
			opts(session)
		);
		if (result.matchedCount === 0) {
			throw factionChanged();
		}
	});
	clearCache(FACTION_LIST_CACHE);
}

/* ------------------------------ join / request ---------------------------- */

/**
 * Join `tag`: accepts the actor's open invite (any join mode), joins an open
 * faction, or files a join request on a request-only faction. Repeating a
 * request returns "requested" again (a retry is not an error).
 */
/** 409 when the actor is in any faction (ALREADY_MEMBER when it is this one). */
async function requireNoFaction(
	faction: FactionLean,
	actor: FactionActor,
	session: Session
): Promise<void> {
	const current = await FactionMemberModel.findOne(
		{ userId: oid(actor.id) },
		"factionId",
		opts(session)
	).lean<{ factionId: ObjectId }>();
	if (!current) {
		return;
	}
	if (String(current.factionId) === String(faction._id)) {
		throw new FactionError(
			409,
			"ALREADY_MEMBER",
			"You are already in this faction."
		);
	}
	throw alreadyInFaction();
}

/** File a join request (request-only faction) and tell its officers. */
async function fileRequest(
	faction: FactionLean,
	actor: FactionActor,
	now: Date,
	session: Session
): Promise<void> {
	if ((faction.memberCount ?? 0) >= FACTION_MEMBER_CAP) {
		throw factionFull(FACTION_MEMBER_CAP);
	}
	await holdRequests(actor, session);
	const open = await FactionPendingModel.countDocuments(
		{ kind: "request", userId: oid(actor.id), ...openPending(now) },
		opts(session)
	);
	if (open >= FACTION_MAX_OPEN_REQUESTS) {
		throw new FactionError(
			409,
			"FACTION_REQUEST_LIMIT",
			`You already have ${FACTION_MAX_OPEN_REQUESTS} open join requests. Cancel one first.`
		);
	}
	await holdFaction(faction, session);
	// Upsert: a lapsed row the TTL monitor has not removed yet is reused.
	await FactionPendingModel.updateOne(
		{ factionId: faction._id, userId: oid(actor.id) },
		{
			$set: {
				expiresAt: new Date(now.getTime() + PENDING_MS),
				kind: "request",
				steamId: actor.steamId,
			},
			$unset: { byId: 1 },
		},
		{ session, upsert: true }
	);
	// An officer who blocked the player is not told (#216).
	const officers = await officerIds(faction, session);
	const blockers = await blockersAmong(actor.id, officers);
	const told = officers.filter((id) => !blockers.has(String(id)));
	await notifyAll(
		told.map((recipientId) => ({
			message: `${actor.name} asked to join [${faction.tag}] ${faction.name}.`,
			recipientId,
			senderId: actor.id,
			tag: faction.tag,
			title: "New join request",
			type: "faction.request",
		})),
		session
	);
}

export async function joinFaction(
	actor: FactionActor,
	tag: string
): Promise<FactionJoinResult> {
	const now = new Date();
	const result = await withTransaction(async (session) => {
		const faction = await loadFactionByTag(tag, session);
		await requireNoFaction(faction, actor, session);
		const pending = await FactionPendingModel.findOne(
			{ factionId: faction._id, userId: oid(actor.id), ...openPending(now) },
			null,
			opts(session)
		).lean<PendingLean>();
		if (pending?.kind === "invite" || faction.joinMode === "open") {
			await addMember(faction, actor, "member", session);
			return { faction, status: "joined" as const };
		}
		if (faction.joinMode === "invite") {
			throw new FactionError(
				403,
				"FACTION_INVITE_ONLY",
				"This faction only takes invited players."
			);
		}
		// A repeated request is answered "requested" again (a retry, not an error).
		if (pending?.kind !== "request") {
			await fileRequest(faction, actor, now, session);
		}
		return { faction, status: "requested" as const };
	});
	if (result.status === "joined") {
		await afterMembershipChange(result.faction._id);
	}
	return { status: result.status };
}

/** The actor withdraws their own request or declines their own invite. */
export async function dropOwnPending(
	actor: FactionActor,
	tag: string
): Promise<void> {
	const faction = await loadFactionByTag(tag);
	await FactionPendingModel.deleteOne({
		factionId: faction._id,
		userId: oid(actor.id),
	});
}

/* --------------------------------- invites -------------------------------- */

/** The player to invite: must exist, not be the actor, and be in no faction. */
async function findInvitee(
	steamId: string,
	actor: FactionActor,
	session: Session
): Promise<{ steamId: string; userId: ObjectId }> {
	const target = await ProfileModel.findOne(
		{ steamId },
		"userId steamId",
		opts(session)
	).lean<{ steamId: string; userId: ObjectId }>();
	if (!target) {
		throw new FactionError(
			404,
			"PLAYER_NOT_FOUND",
			"No player with that SteamID."
		);
	}
	if (String(target.userId) === actor.id) {
		throw new FactionError(
			400,
			"CANNOT_INVITE_SELF",
			"You are already in this faction."
		);
	}
	if (
		await FactionMemberModel.exists({ userId: target.userId }).session(session)
	) {
		throw new FactionError(
			409,
			"PLAYER_IN_FACTION",
			"That player is already in a faction."
		);
	}
	return target;
}

/**
 * Officer or owner invites a player by SteamID64. If that player already
 * asked to join, the invite accepts the request instead.
 */
export async function invitePlayer(
	actor: FactionActor,
	tag: string,
	steamId: string
): Promise<{ status: "invited" | "joined" }> {
	const now = new Date();
	const result = await withTransaction(async (session) => {
		const faction = await loadFactionByTag(tag, session);
		await requireRank(faction, actor.id, "invite", session);
		const target = await findInvitee(steamId, actor, session);
		if ((faction.memberCount ?? 0) >= FACTION_MEMBER_CAP) {
			throw factionFull(FACTION_MEMBER_CAP);
		}
		const pending = await FactionPendingModel.findOne(
			{ factionId: faction._id, userId: target.userId, ...openPending(now) },
			"kind",
			opts(session)
		).lean<{ kind: string }>();
		if (pending?.kind === "request") {
			await addMember(
				faction,
				{ id: target.userId, steamId: target.steamId },
				"member",
				session
			);
			await notifyAll(
				[
					{
						message: `Your request to join [${faction.tag}] ${faction.name} was accepted.`,
						recipientId: target.userId,
						senderId: actor.id,
						tag: faction.tag,
						title: "Welcome to the faction",
						type: "faction.request.accepted",
					},
				],
				session
			);
			return { faction, status: "joined" as const };
		}
		// A player they blocked, or who blocked them, gets no invite (#216).
		await assertNotBlocked(actor.id, target.userId);
		if (!pending) {
			const open = await FactionPendingModel.countDocuments(
				{ factionId: faction._id, kind: "invite", ...openPending(now) },
				opts(session)
			);
			if (open >= FACTION_MAX_OPEN_INVITES) {
				throw new FactionError(
					409,
					"FACTION_INVITE_LIMIT",
					`This faction already has ${FACTION_MAX_OPEN_INVITES} open invites.`
				);
			}
		}
		await holdFaction(faction, session);
		await FactionPendingModel.updateOne(
			{ factionId: faction._id, userId: target.userId },
			{
				$set: {
					byId: oid(actor.id),
					expiresAt: new Date(now.getTime() + PENDING_MS),
					kind: "invite",
					steamId: target.steamId,
				},
			},
			{ session, upsert: true }
		);
		// A repeated invite refreshes the expiry without a second notification.
		if (!pending) {
			await notifyAll(
				[
					{
						message: `${actor.name} invited you to join [${faction.tag}] ${faction.name}.`,
						recipientId: target.userId,
						senderId: actor.id,
						tag: faction.tag,
						title: "Faction invite",
						type: "faction.invite",
					},
				],
				session
			);
		}
		return { faction, status: "invited" as const };
	});
	if (result.status === "joined") {
		await afterMembershipChange(result.faction._id);
	}
	return { status: result.status };
}

/** Officer or owner withdraws an invite. */
export async function revokeInvite(
	actor: FactionActor,
	tag: string,
	userId: string
): Promise<void> {
	await withTransaction(async (session) => {
		const faction = await loadFactionByTag(tag, session);
		await requireRank(faction, actor.id, "invite", session);
		if (!mongoose.isObjectIdOrHexString(userId)) {
			return;
		}
		await FactionPendingModel.deleteOne(
			{ factionId: faction._id, kind: "invite", userId: oid(userId) },
			opts(session)
		);
	});
}

/* ------------------------------ join requests ----------------------------- */

/** Officer or owner accepts a player's open join request. */
export async function acceptRequest(
	actor: FactionActor,
	tag: string,
	userId: string
): Promise<void> {
	const now = new Date();
	const faction = await withTransaction(async (session) => {
		const f = await loadFactionByTag(tag, session);
		await requireRank(f, actor.id, "requests", session);
		const request = mongoose.isObjectIdOrHexString(userId)
			? await FactionPendingModel.findOne(
					{
						factionId: f._id,
						kind: "request",
						userId: oid(userId),
						...openPending(now),
					},
					null,
					opts(session)
				).lean<PendingLean>()
			: null;
		if (!request) {
			throw new FactionError(
				404,
				"REQUEST_NOT_FOUND",
				"That player has no open request to join."
			);
		}
		await addMember(
			f,
			{ id: request.userId, steamId: request.steamId ?? "" },
			"member",
			session
		);
		await notifyAll(
			[
				{
					message: `Your request to join [${f.tag}] ${f.name} was accepted.`,
					recipientId: request.userId,
					senderId: actor.id,
					tag: f.tag,
					title: "Welcome to the faction",
					type: "faction.request.accepted",
				},
			],
			session
		);
		return f;
	});
	await afterMembershipChange(faction._id);
}

/** Officer or owner declines a join request (the player is not notified). */
export async function declineRequest(
	actor: FactionActor,
	tag: string,
	userId: string
): Promise<void> {
	await withTransaction(async (session) => {
		const faction = await loadFactionByTag(tag, session);
		await requireRank(faction, actor.id, "requests", session);
		if (!mongoose.isObjectIdOrHexString(userId)) {
			return;
		}
		await FactionPendingModel.deleteOne(
			{ factionId: faction._id, kind: "request", userId: oid(userId) },
			opts(session)
		);
	});
}
