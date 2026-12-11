// Guild mutations by players: create, settings, join / request, invites,
// and answering join requests. Ranks, kick, leave and disband are in
// ./ranks. Every rank check goes through ./guards (see the permission model
// there).

import type {
	CreateGuildInput,
	GuildJoinResult,
	UpdateGuildInput,
} from "@hype/contracts/guilds";
import {
	GUILD_MAX_OPEN_INVITES,
	GUILD_MAX_OPEN_REQUESTS,
} from "@hype/contracts/guilds-limits";
import {
	GuildMemberModel,
	GuildModel,
	GuildPendingModel,
	mongoose,
	ProfileModel,
} from "@hype/db";
import { withTransaction } from "@hype/db/lib/tx";

import { clearCache } from "../stats/cache";
import type { GuildLean, PendingLean } from "./dto";
import { alreadyInGuild, GuildError, guildChanged } from "./errors";
import type { GuildActor, ObjectId, Session } from "./guards";
import {
	addMember,
	loadGuildByTag,
	mapDuplicate,
	nameTaken,
	notifyAll,
	officerIds,
	oid,
	openPending,
	opts,
	PENDING_MS,
	requireFreeSeat,
	requireRank,
	tagTaken,
} from "./guards";
import { afterMembershipChange, GUILD_LIST_CACHE } from "./stats";

export type { GuildActor } from "./guards";

/* --------------------------------- create --------------------------------- */

type CreateInput = Required<
	Pick<CreateGuildInput, "color" | "description" | "emblem" | "joinMode">
> & { name: string; tag: string };

/** Create a guild with the actor as its owner (actor must be in no guild). */
export async function createGuild(
	actor: GuildActor,
	input: CreateInput
): Promise<GuildLean> {
	const nameKey = input.name.toLowerCase();
	let created: GuildLean;
	try {
		created = await withTransaction(async (session) => {
			if (
				await GuildMemberModel.exists({ userId: oid(actor.id) }).session(
					session
				)
			) {
				throw alreadyInGuild();
			}
			if (await GuildModel.exists({ tag: input.tag }).session(session)) {
				throw tagTaken();
			}
			if (await GuildModel.exists({ nameKey }).session(session)) {
				throw nameTaken();
			}
			const [doc] = await GuildModel.create(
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
				throw new Error("guild insert returned nothing");
			}
			const guild = doc.toObject() as unknown as GuildLean;
			await addMember(guild, actor, "owner", session);
			// The row read above predates the owner's seat (`$inc` in addMember).
			return { ...guild, memberCount: (guild.memberCount ?? 0) + 1 };
		});
	} catch (error) {
		throw mapDuplicate(error);
	}
	await afterMembershipChange(created._id);
	return created;
}

/* -------------------------------- settings -------------------------------- */

/** Owner: description, join mode, emblem, colour. */
export async function updateGuild(
	actor: GuildActor,
	tag: string,
	input: UpdateGuildInput
): Promise<void> {
	await withTransaction(async (session) => {
		const guild = await loadGuildByTag(tag, session);
		await requireRank(guild, actor.id, "edit", session);
		const set: Record<string, unknown> = {};
		for (const key of ["color", "description", "emblem", "joinMode"] as const) {
			if (input[key] !== undefined) {
				set[key] = input[key];
			}
		}
		const result = await GuildModel.updateOne(
			{ _id: guild._id, ownerId: oid(actor.id) },
			{ $set: set },
			opts(session)
		);
		if (result.matchedCount === 0) {
			throw guildChanged();
		}
	});
	clearCache(GUILD_LIST_CACHE);
}

/* ------------------------------ join / request ---------------------------- */

/** 409 when the actor is in any guild (ALREADY_MEMBER when it is this one). */
async function requireNoGuild(
	guild: GuildLean,
	actor: GuildActor,
	session: Session
): Promise<void> {
	const current = await GuildMemberModel.findOne(
		{ userId: oid(actor.id) },
		"guildId",
		opts(session)
	).lean<{ guildId: ObjectId }>();
	if (!current) {
		return;
	}
	if (String(current.guildId) === String(guild._id)) {
		throw new GuildError(
			409,
			"ALREADY_MEMBER",
			"You are already in this guild."
		);
	}
	throw alreadyInGuild();
}

/** File a join request (request-only guild) and tell its officers. */
async function fileRequest(
	guild: GuildLean,
	actor: GuildActor,
	now: Date,
	session: Session
): Promise<void> {
	requireFreeSeat(guild);
	const open = await GuildPendingModel.countDocuments(
		{ kind: "request", userId: oid(actor.id), ...openPending(now) },
		opts(session)
	);
	if (open >= GUILD_MAX_OPEN_REQUESTS) {
		throw new GuildError(
			409,
			"GUILD_REQUEST_LIMIT",
			`You already have ${GUILD_MAX_OPEN_REQUESTS} open join requests. Cancel one first.`
		);
	}
	// Upsert: a lapsed row the TTL monitor has not removed yet is reused.
	await GuildPendingModel.updateOne(
		{ guildId: guild._id, userId: oid(actor.id) },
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
	const officers = await officerIds(guild, session);
	await notifyAll(
		officers.map((recipientId) => ({
			message: `${actor.name} asked to join [${guild.tag}] ${guild.name}.`,
			recipientId,
			senderId: actor.id,
			tag: guild.tag,
			title: "New join request",
			type: "guild.request",
		})),
		session
	);
}

/**
 * Join `tag`: accepts the actor's open invite (any join mode), joins an open
 * guild, or files a join request on a request-only guild. Repeating a
 * request returns "requested" again (a retry is not an error).
 */
export async function joinGuild(
	actor: GuildActor,
	tag: string
): Promise<GuildJoinResult> {
	const now = new Date();
	const result = await withTransaction(async (session) => {
		const guild = await loadGuildByTag(tag, session);
		await requireNoGuild(guild, actor, session);
		const pending = await GuildPendingModel.findOne(
			{ guildId: guild._id, userId: oid(actor.id), ...openPending(now) },
			null,
			opts(session)
		).lean<PendingLean>();
		if (pending?.kind === "invite" || guild.joinMode === "open") {
			await addMember(guild, actor, "member", session);
			return { guild, status: "joined" as const };
		}
		if (guild.joinMode === "invite") {
			throw new GuildError(
				403,
				"GUILD_INVITE_ONLY",
				"This guild only takes invited players."
			);
		}
		// A repeated request is answered "requested" again (a retry, not an error).
		if (pending?.kind !== "request") {
			await fileRequest(guild, actor, now, session);
		}
		return { guild, status: "requested" as const };
	});
	if (result.status === "joined") {
		await afterMembershipChange(result.guild._id);
	}
	return { status: result.status };
}

/** The actor withdraws their own request or declines their own invite. */
export async function dropOwnPending(
	actor: GuildActor,
	tag: string
): Promise<void> {
	const guild = await loadGuildByTag(tag);
	await GuildPendingModel.deleteOne({
		guildId: guild._id,
		userId: oid(actor.id),
	});
}

/* --------------------------------- invites -------------------------------- */

/** The player to invite: must exist, not be the actor, and be in no guild. */
async function findInvitee(
	steamId: string,
	actor: GuildActor,
	session: Session
): Promise<{ steamId: string; userId: ObjectId }> {
	const target = await ProfileModel.findOne(
		{ steamId },
		"userId steamId",
		opts(session)
	).lean<{ steamId: string; userId: ObjectId }>();
	if (!target) {
		throw new GuildError(
			404,
			"PLAYER_NOT_FOUND",
			"No player with that SteamID."
		);
	}
	if (String(target.userId) === actor.id) {
		throw new GuildError(
			400,
			"CANNOT_INVITE_SELF",
			"You are already in this guild."
		);
	}
	if (
		await GuildMemberModel.exists({ userId: target.userId }).session(session)
	) {
		throw new GuildError(
			409,
			"PLAYER_IN_GUILD",
			"That player is already in a guild."
		);
	}
	return target;
}

/**
 * Officer or owner invites a player by SteamID64. If that player already
 * asked to join, the invite accepts the request instead.
 */
export async function invitePlayer(
	actor: GuildActor,
	tag: string,
	steamId: string
): Promise<{ status: "invited" | "joined" }> {
	const now = new Date();
	const result = await withTransaction(async (session) => {
		const guild = await loadGuildByTag(tag, session);
		await requireRank(guild, actor.id, "invite", session);
		const target = await findInvitee(steamId, actor, session);
		requireFreeSeat(guild);
		const pending = await GuildPendingModel.findOne(
			{ guildId: guild._id, userId: target.userId, ...openPending(now) },
			"kind",
			opts(session)
		).lean<{ kind: string }>();
		if (pending?.kind === "request") {
			await addMember(
				guild,
				{ id: target.userId, steamId: target.steamId },
				"member",
				session
			);
			await notifyAll(
				[
					{
						message: `Your request to join [${guild.tag}] ${guild.name} was accepted.`,
						recipientId: target.userId,
						senderId: actor.id,
						tag: guild.tag,
						title: "Welcome to the guild",
						type: "guild.request.accepted",
					},
				],
				session
			);
			return { guild, status: "joined" as const };
		}
		if (!pending) {
			const open = await GuildPendingModel.countDocuments(
				{ guildId: guild._id, kind: "invite", ...openPending(now) },
				opts(session)
			);
			if (open >= GUILD_MAX_OPEN_INVITES) {
				throw new GuildError(
					409,
					"GUILD_INVITE_LIMIT",
					`This guild already has ${GUILD_MAX_OPEN_INVITES} open invites.`
				);
			}
		}
		await GuildPendingModel.updateOne(
			{ guildId: guild._id, userId: target.userId },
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
						message: `${actor.name} invited you to join [${guild.tag}] ${guild.name}.`,
						recipientId: target.userId,
						senderId: actor.id,
						tag: guild.tag,
						title: "Guild invite",
						type: "guild.invite",
					},
				],
				session
			);
		}
		return { guild, status: "invited" as const };
	});
	if (result.status === "joined") {
		await afterMembershipChange(result.guild._id);
	}
	return { status: result.status };
}

/** Officer or owner withdraws an invite. */
export async function revokeInvite(
	actor: GuildActor,
	tag: string,
	userId: string
): Promise<void> {
	await withTransaction(async (session) => {
		const guild = await loadGuildByTag(tag, session);
		await requireRank(guild, actor.id, "invite", session);
		if (!mongoose.isObjectIdOrHexString(userId)) {
			return;
		}
		await GuildPendingModel.deleteOne(
			{ guildId: guild._id, kind: "invite", userId: oid(userId) },
			opts(session)
		);
	});
}

/* ------------------------------ join requests ----------------------------- */

/** Officer or owner accepts a player's open join request. */
export async function acceptRequest(
	actor: GuildActor,
	tag: string,
	userId: string
): Promise<void> {
	const now = new Date();
	const guild = await withTransaction(async (session) => {
		const f = await loadGuildByTag(tag, session);
		await requireRank(f, actor.id, "requests", session);
		const request = mongoose.isObjectIdOrHexString(userId)
			? await GuildPendingModel.findOne(
					{
						guildId: f._id,
						kind: "request",
						userId: oid(userId),
						...openPending(now),
					},
					null,
					opts(session)
				).lean<PendingLean>()
			: null;
		if (!request) {
			throw new GuildError(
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
					title: "Welcome to the guild",
					type: "guild.request.accepted",
				},
			],
			session
		);
		return f;
	});
	await afterMembershipChange(guild._id);
}

/** Officer or owner declines a join request (the player is not notified). */
export async function declineRequest(
	actor: GuildActor,
	tag: string,
	userId: string
): Promise<void> {
	await withTransaction(async (session) => {
		const guild = await loadGuildByTag(tag, session);
		await requireRank(guild, actor.id, "requests", session);
		if (!mongoose.isObjectIdOrHexString(userId)) {
			return;
		}
		await GuildPendingModel.deleteOne(
			{ guildId: guild._id, kind: "request", userId: oid(userId) },
			opts(session)
		);
	});
}
