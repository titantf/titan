// Guild mutations by players: create, settings, join / request, and
// answering join requests. Invites are in ./invites; ranks, kick, leave and
// disband in ./ranks. Every rank check goes through ./guards (see the
// permission model there).

import type {
	CreateGuildInput,
	GuildJoinResult,
	UpdateGuildInput,
} from "@hype/contracts/guilds";
import {
	GUILD_MAX_OPEN_REQUESTS,
	GUILD_REQUEST_NOTIFY_HOURS,
} from "@hype/contracts/guilds-limits";
import { guildLevel, patternLevel } from "@hype/contracts/guilds-rules";
import {
	GuildInviteLogModel,
	GuildMemberModel,
	GuildModel,
	GuildPendingModel,
	mongoose,
} from "@hype/db";
import { withTransaction } from "@hype/db/lib/tx";

import { blockersAmong } from "../social/block-checks";
import { clearCache } from "../stats/cache";
import { lockSends } from "../support/mongo";
import type { GuildLean, PendingLean } from "./dto";
import {
	alreadyInGuild,
	GuildError,
	guildChanged,
	guildLevelTooLow,
} from "./errors";
import { announceGuild } from "./founding-post";
import {
	addMember,
	type GuildActor,
	guildKeys,
	loadGuildByTag,
	mapDuplicate,
	nameClash,
	nameTaken,
	notifyAll,
	type ObjectId,
	officerIds,
	oid,
	openPending,
	opts,
	PENDING_MS,
	requireFreeSeat,
	type Session,
	tagClash,
	tagTaken,
} from "./guards";
import { recordDecline } from "./invites";
import { logRootChange, rankOrRoot } from "./root-access";
import { afterMembershipChange, GUILD_LIST_CACHE } from "./stats";

export type { GuildActor } from "./guards";

const REQUEST_NOTIFY_MS = GUILD_REQUEST_NOTIFY_HOURS * 3_600_000;

/* --------------------------------- create --------------------------------- */

type CreateInput = Required<
	Pick<CreateGuildInput, "color" | "description" | "emblem" | "joinMode">
> & { name: string; tag: string };

/** Create a guild with the actor as its owner (actor must be in no guild). */
export async function createGuild(
	actor: GuildActor,
	input: CreateInput
): Promise<GuildLean> {
	const { nameKey = "", nameLookKey = "", tagLookKey = "" } = guildKeys(input);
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
			// Look-alikes count as taken: "T0P" when "TOP" exists, "Bl1nd" for "Blind".
			if (
				await GuildModel.exists(tagClash(input.tag, tagLookKey)).session(
					session
				)
			) {
				throw tagTaken();
			}
			if (
				await GuildModel.exists(nameClash(nameKey, nameLookKey)).session(
					session
				)
			) {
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
						nameLookKey,
						ownerId: oid(actor.id),
						tag: input.tag,
						tagLookKey,
					},
				],
				opts(session)
			);
			if (!doc) {
				throw new Error("guild insert returned nothing");
			}
			const guild = doc.toObject() as unknown as GuildLean;
			await addMember(guild, actor, "owner", session);
			await announceGuild(guild, actor, session);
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

/** Owner (or root): description, join mode, emblem, colour, banner pattern (by level). */
export async function updateGuild(
	actor: GuildActor,
	tag: string,
	input: UpdateGuildInput
): Promise<void> {
	await withTransaction(async (session) => {
		const guild = await loadGuildByTag(tag, session);
		const access = await rankOrRoot(guild, actor, "edit", session);
		if (input.pattern) {
			const needed = patternLevel(input.pattern);
			if (guildLevel(guild.xp ?? 0).level < needed) {
				throw guildLevelTooLow(needed);
			}
		}
		const set: Record<string, unknown> = {};
		for (const key of [
			"color",
			"description",
			"emblem",
			"joinMode",
			"pattern",
		] as const) {
			if (input[key] !== undefined) {
				set[key] = input[key];
			}
		}
		const result = await GuildModel.updateOne(
			{ _id: guild._id, ownerId: guild.ownerId },
			{ $set: set },
			opts(session)
		);
		if (result.matchedCount === 0) {
			throw guildChanged();
		}
		await logRootChange(
			access,
			actor,
			guild,
			"changed the settings of",
			session
		);
	});
	clearCache(GUILD_LIST_CACHE);
}

/* ------------------------------ join / request ---------------------------- */

/** 409 when the actor is in any guild (ALREADY_MEMBER when it is this one). */
export async function requireNoGuild(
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

/**
 * File a join request (request-only guild) and tell its officers, once per
 * player in GUILD_REQUEST_NOTIFY_HOURS: asking, withdrawing and asking again
 * must not flood them.
 */
async function fileRequest(
	guild: GuildLean,
	actor: GuildActor,
	now: Date,
	session: Session
): Promise<void> {
	requireFreeSeat(guild);
	// Of two requests at once, also to two guilds, one counts the other.
	await lockSends(`guild-requests:${actor.id}`, session);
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
	const announced = await GuildInviteLogModel.exists({
		expiresAt: { $gt: now },
		guildId: guild._id,
		kind: "requested",
		userId: oid(actor.id),
	}).session(session);
	if (announced) {
		return;
	}
	await GuildInviteLogModel.create(
		[
			{
				expiresAt: new Date(now.getTime() + REQUEST_NOTIFY_MS),
				guildId: guild._id,
				kind: "requested",
				userId: oid(actor.id),
			},
		],
		opts(session)
	);
	// An officer who blocked the player is not told (#216).
	const officers = await officerIds(guild, session);
	const blockers = await blockersAmong(actor.id, officers);
	const told = officers.filter((id) => !blockers.has(String(id)));
	await notifyAll(
		told.map((recipientId) => ({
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
			await addMember(
				guild,
				actor,
				"member",
				session,
				pending?.kind === "invite"
					? { byId: pending.byId, via: "invite" }
					: { via: "open" }
			);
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

/**
 * The actor withdraws their own request or declines their own invite. A
 * declined invite starts the re-invite cooldown of that guild.
 */
export async function dropOwnPending(
	actor: GuildActor,
	tag: string
): Promise<void> {
	const guild = await loadGuildByTag(tag);
	await withTransaction(async (session) => {
		const dropped = await GuildPendingModel.findOneAndDelete(
			{ guildId: guild._id, userId: oid(actor.id) },
			{ projection: { kind: 1 }, session }
		).lean<{ kind: string }>();
		if (dropped?.kind === "invite") {
			await recordDecline(guild, actor.id, new Date(), session);
		}
	});
}

/* ------------------------------ join requests ----------------------------- */

/** Officer or owner (or root) accepts a player's open join request. */
export async function acceptRequest(
	actor: GuildActor,
	tag: string,
	userId: string
): Promise<void> {
	const now = new Date();
	const guild = await withTransaction(async (session) => {
		const f = await loadGuildByTag(tag, session);
		const access = await rankOrRoot(f, actor, "requests", session);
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
			session,
			{ byId: actor.id, via: "request" }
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
		await logRootChange(
			access,
			actor,
			f,
			`let ${String(request.userId)} into`,
			session
		);
		return f;
	});
	await afterMembershipChange(guild._id);
}

/** Officer or owner (or root) declines a join request (the player is not notified). */
export async function declineRequest(
	actor: GuildActor,
	tag: string,
	userId: string
): Promise<void> {
	await withTransaction(async (session) => {
		const guild = await loadGuildByTag(tag, session);
		const access = await rankOrRoot(guild, actor, "requests", session);
		if (!mongoose.isObjectIdOrHexString(userId)) {
			return;
		}
		const gone = await GuildPendingModel.deleteOne(
			{ guildId: guild._id, kind: "request", userId: oid(userId) },
			opts(session)
		);
		if (gone.deletedCount > 0) {
			await logRootChange(
				access,
				actor,
				guild,
				`declined the request of ${userId} to join`,
				session
			);
		}
	});
}
