// Guild invites: send (officer, owner), revoke, and the anti-spam rules the
// owner asked for before launch (9 Dec):
// - a sliding-window rate limit per inviter and per guild over the invites
//   actually sent (`guild_invite_log` rows of kind "sent");
// - caps on open invites per guild and per invited player;
// - a cooldown after a player declines a guild's invite (kind "declined");
// - an identical open invite is not sent again: no new notification, no
//   rate-limit cost (one row per guild and player is the unique index).
// The route keeps its per-user request limit (`rateLimit`, fixed window) as
// the outer burst guard; these rules count real invites, not requests.
import {
	GUILD_INVITE_DECLINE_COOLDOWN_DAYS,
	GUILD_INVITE_WINDOW_MINUTES,
	GUILD_INVITES_PER_GUILD,
	GUILD_INVITES_PER_INVITER,
	GUILD_MAX_INVITES_PER_PLAYER,
	GUILD_MAX_OPEN_INVITES,
} from "@hype/contracts/guilds-limits";
import {
	GuildInviteLogModel,
	GuildMemberModel,
	GuildPendingModel,
	mongoose,
	ProfileModel,
} from "@hype/db";
import { withTransaction } from "@hype/db/lib/tx";

import { queueInviteDm } from "../discord-bot/guild-invite-dm";
import { assertNotBlocked } from "../social/block-checks";
import type { GuildLean } from "./dto";
import { GuildError } from "./errors";
import {
	addMember,
	type GuildActor,
	holdRank,
	loadGuildByTag,
	notifyAll,
	type ObjectId,
	oid,
	openPending,
	opts,
	PENDING_MS,
	requireFreeSeat,
	type Session,
} from "./guards";
import { logRootChange, rankOrRoot } from "./root-access";
import { afterMembershipChange } from "./stats";

const WINDOW_MS = GUILD_INVITE_WINDOW_MINUTES * 60_000;
const COOLDOWN_MS = GUILD_INVITE_DECLINE_COOLDOWN_DAYS * 24 * 3_600_000;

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

const rateLimited = (who: string) =>
	new GuildError(
		429,
		"GUILD_INVITE_RATE_LIMITED",
		`${who} sent too many invites in the last ${GUILD_INVITE_WINDOW_MINUTES} minutes. Try again later.`
	);

/**
 * The anti-spam checks of a NEW invite (not a repeat of an open one), in the
 * caller's transaction: decline cooldown, open-invite caps, then the
 * sliding windows.
 */
async function requireInviteAllowed(
	guild: GuildLean,
	actor: GuildActor,
	userId: ObjectId,
	now: Date,
	session: Session
): Promise<void> {
	const declined = await GuildInviteLogModel.exists({
		expiresAt: { $gt: now },
		guildId: guild._id,
		kind: "declined",
		userId,
	}).session(session);
	if (declined) {
		throw new GuildError(
			409,
			"GUILD_INVITE_COOLDOWN",
			`That player declined an invite from this guild. Wait ${GUILD_INVITE_DECLINE_COOLDOWN_DAYS} days before inviting them again.`
		);
	}
	// One operation at a time: a transaction's session runs no parallel ops.
	const guildOpen = await GuildPendingModel.countDocuments(
		{ guildId: guild._id, kind: "invite", ...openPending(now) },
		opts(session)
	);
	const playerOpen = await GuildPendingModel.countDocuments(
		{ kind: "invite", userId, ...openPending(now) },
		opts(session)
	);
	if (guildOpen >= GUILD_MAX_OPEN_INVITES) {
		throw new GuildError(
			409,
			"GUILD_INVITE_LIMIT",
			`This guild already has ${GUILD_MAX_OPEN_INVITES} open invites.`
		);
	}
	if (playerOpen >= GUILD_MAX_INVITES_PER_PLAYER) {
		throw new GuildError(
			409,
			"PLAYER_INVITE_LIMIT",
			`That player already has ${GUILD_MAX_INVITES_PER_PLAYER} open guild invites.`
		);
	}
	const since = new Date(now.getTime() - WINDOW_MS);
	const byInviter = await GuildInviteLogModel.countDocuments(
		{ byId: oid(actor.id), createdAt: { $gt: since }, kind: "sent" },
		opts(session)
	);
	const byGuild = await GuildInviteLogModel.countDocuments(
		{ createdAt: { $gt: since }, guildId: guild._id, kind: "sent" },
		opts(session)
	);
	if (byInviter >= GUILD_INVITES_PER_INVITER) {
		throw rateLimited("You");
	}
	if (byGuild >= GUILD_INVITES_PER_GUILD) {
		throw rateLimited("This guild");
	}
}

/** A player declined `guild`'s invite: the guild waits out the cooldown. */
export async function recordDecline(
	guild: GuildLean,
	userId: string | ObjectId,
	now: Date,
	session: Session
): Promise<void> {
	await GuildInviteLogModel.create(
		[
			{
				expiresAt: new Date(now.getTime() + COOLDOWN_MS),
				guildId: guild._id,
				kind: "declined",
				userId: oid(userId),
			},
		],
		opts(session)
	);
}

/** Accept the target's open join request through the invite button. */
async function acceptThroughInvite(
	guild: GuildLean,
	actor: GuildActor,
	target: { steamId: string; userId: ObjectId },
	session: Session
): Promise<void> {
	await addMember(
		guild,
		{ id: target.userId, steamId: target.steamId },
		"member",
		session,
		{ byId: actor.id, via: "request" }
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
}

/**
 * Officer or owner invites a player by SteamID64. If that player already
 * asked to join, the invite accepts the request instead. Repeating an open
 * invite refreshes its expiry only (no second notification, no limit used).
 */
export async function invitePlayer(
	actor: GuildActor,
	tag: string,
	steamId: string
): Promise<{ status: "invited" | "joined" }> {
	const now = new Date();
	const result = await withTransaction(async (session) => {
		const guild = await loadGuildByTag(tag, session);
		await holdRank(guild, actor.id, "invite", session);
		const target = await findInvitee(steamId, actor, session);
		requireFreeSeat(guild);
		const pending = await GuildPendingModel.findOne(
			{ guildId: guild._id, userId: target.userId, ...openPending(now) },
			"kind",
			opts(session)
		).lean<{ kind: string }>();
		if (pending?.kind === "request") {
			await acceptThroughInvite(guild, actor, target, session);
			return { guild, status: "joined" as const };
		}
		// A player they blocked, or who blocked them, gets no invite (#216).
		await assertNotBlocked(actor.id, target.userId);
		const repeat = pending?.kind === "invite";
		if (!repeat) {
			await requireInviteAllowed(guild, actor, target.userId, now, session);
		}
		// Upsert: a lapsed row the TTL monitor has not removed yet is reused.
		const invite = await GuildPendingModel.findOneAndUpdate(
			{ guildId: guild._id, userId: target.userId },
			{
				$set: {
					byId: oid(actor.id),
					expiresAt: new Date(now.getTime() + PENDING_MS),
					kind: "invite",
					steamId: target.steamId,
				},
			},
			{ projection: { _id: 1 }, returnDocument: "after", session, upsert: true }
		).lean<{ _id: ObjectId }>();
		if (repeat) {
			return { guild, status: "invited" as const };
		}
		await GuildInviteLogModel.create(
			[
				{
					byId: oid(actor.id),
					expiresAt: new Date(now.getTime() + WINDOW_MS),
					guildId: guild._id,
					kind: "sent",
					userId: target.userId,
				},
			],
			opts(session)
		);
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
		if (invite) {
			await queueInviteDm(
				{ guild, id: invite._id, sender: actor.name, userId: target.userId },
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

/** Officer or owner (or root) withdraws an invite. */
export async function revokeInvite(
	actor: GuildActor,
	tag: string,
	userId: string
): Promise<void> {
	await withTransaction(async (session) => {
		const guild = await loadGuildByTag(tag, session);
		const access = await rankOrRoot(guild, actor, "invite", session);
		if (!mongoose.isObjectIdOrHexString(userId)) {
			return;
		}
		const gone = await GuildPendingModel.deleteOne(
			{ guildId: guild._id, kind: "invite", userId: oid(userId) },
			opts(session)
		);
		if (gone.deletedCount > 0) {
			await logRootChange(
				access,
				actor,
				guild,
				`withdrew the invite of ${userId} to`,
				session
			);
		}
	});
}
