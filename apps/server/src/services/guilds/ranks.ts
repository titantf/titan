// Guild mutations on ranks: promote and demote, hand over, kick, leave and
// disband (owner and staff). Every rank check goes through ./guards (see the
// permission model there).
import {
	canKickRank,
	type GuildRank,
	guildCan,
	GUILD_RANK_LABELS as RANK,
} from "@hype/contracts/guilds-limits";
import {
	GuildContractWeekModel,
	GuildMemberModel,
	GuildModel,
	GuildPendingModel,
} from "@hype/db";
import { withTransaction } from "@hype/db/lib/tx";

import { opensEveryPage } from "../../lib/owner-or-root";
import { endGuildGiveaways } from "../casino/giveaway-guild";
import { getActiveBan } from "../core/bans";
import { cancelGuildEvents } from "../events/guild-exits";
import { dropGuildPlots } from "../farm/guild-plots";
import { guildLeavesStadiums } from "../inventory/pets/stadium-exits";
import { disbandGuildPosts } from "../market/guild-post-exits";
import {
	guildChatDeleted,
	guildChatMemberChanged,
	guildChatOwnerChanged,
} from "../social/groups/guild-hooks";
import { shareGuildMoment } from "../social/moment-events";
import { clearCache } from "../stats/cache";
import type { GuildLean, MemberLean } from "./dto";
import { GuildError, guildChanged, notAMember, rankTooLow } from "./errors";
import { deleteGuildSocial, dropInvitesOf, logGuildEvent } from "./events";
import { withdrawAnnouncement } from "./founding-post";
import {
	findMember,
	type GuildActor,
	loadGuildByTag,
	notifyAll,
	type ObjectId,
	oid,
	opts,
	removeMember,
	requireMember,
	requireOtherAccount,
	requireRank,
	type Session,
	sameAccount,
	targetMember,
} from "./guards";
import { logRootChange, rankOrRoot } from "./root-access";
import { afterMembershipChange, GUILD_LIST_CACHE } from "./stats";
import { keepInEndedWeeks } from "./week-leavers";

const KICK_TEXT: Record<GuildRank, string> = {
	member: "remove members",
	officer: `remove ${RANK.officer}s`,
	owner: `remove the ${RANK.owner}`,
};

/* ---------------------------------- ranks --------------------------------- */

/** Owner (or root) makes a member an officer or an officer a member. */
export async function setMemberRank(
	actor: GuildActor,
	tag: string,
	userId: string,
	rank: "officer" | "member"
): Promise<void> {
	await withTransaction(async (session) => {
		const guild = await loadGuildByTag(tag, session);
		const access = await rankOrRoot(guild, actor, "promote", session);
		const target = await targetMember(guild, userId, session);
		if (target.rank === "owner") {
			throw new GuildError(
				400,
				"CANNOT_CHANGE_OWNER_RANK",
				`Hand the guild over to change the ${RANK.owner}.`
			);
		}
		if (target.rank === rank) {
			return;
		}
		const result = await GuildMemberModel.updateOne(
			{ _id: target._id, rank: target.rank },
			{ $set: { rank } },
			opts(session)
		);
		if (result.matchedCount === 0) {
			throw guildChanged();
		}
		// An open guild chat shows ranks and what each may do.
		await guildChatMemberChanged(guild._id, target.userId, session);
		await logGuildEvent(
			guild._id,
			rank === "officer" ? "promoted" : "demoted",
			{ byId: actor.id, userId: target.userId },
			session
		);
		if (rank === "member") {
			await dropInvitesOf(guild._id, target.userId, session);
		}
		await logRootChange(
			access,
			actor,
			guild,
			`made ${String(target.userId)} ${RANK[rank]} in`,
			session
		);
	});
}

/**
 * Moves the guild from its owner to a member; the old owner becomes an
 * officer. Shared by the owner's hand-over and the staff one; the caller has
 * checked the right to do it. `byId`: the player who did it, none for staff.
 */
export async function giveOwnership(
	guild: GuildLean,
	{ from, to }: { from: MemberLean; to: MemberLean },
	{ byId, message }: { byId?: string; message: string },
	session: Session
): Promise<void> {
	const owner = await GuildModel.updateOne(
		{ _id: guild._id, ownerId: from.userId },
		{ $set: { ownerId: to.userId } },
		opts(session)
	);
	const promoted = await GuildMemberModel.updateOne(
		{ _id: to._id, rank: to.rank },
		{ $set: { rank: "owner" } },
		opts(session)
	);
	const stepped = await GuildMemberModel.updateOne(
		{ _id: from._id, rank: "owner" },
		{ $set: { rank: "officer" } },
		opts(session)
	);
	if (
		owner.matchedCount === 0 ||
		promoted.matchedCount === 0 ||
		stepped.matchedCount === 0
	) {
		throw guildChanged();
	}
	await guildChatOwnerChanged(guild._id, to.userId, session);
	const by = byId ? { byId } : {};
	await logGuildEvent(
		guild._id,
		"owner",
		{ ...by, userId: to.userId },
		session
	);
	await notifyAll(
		[
			{
				message,
				recipientId: to.userId,
				...(byId ? { senderId: byId } : {}),
				tag: guild.tag,
				title: `You are the ${RANK.owner} now`,
				type: "guild.owner",
			},
		],
		session
	);
	await shareGuildMoment("guild_owner", to.userId, guild, session);
}

/** Owner hands the guild to another member; the old owner becomes an officer. */
export async function transferOwnership(
	actor: GuildActor,
	tag: string,
	userId: string
): Promise<void> {
	await withTransaction(async (session) => {
		const guild = await loadGuildByTag(tag, session);
		const self = await requireRank(guild, actor.id, "transfer", session);
		// Compared as ObjectIds: an upper-case spelling of the owner's own id
		// would otherwise demote the owner and leave the guild without one.
		if (sameAccount(userId, actor.id)) {
			throw new GuildError(400, "ALREADY_OWNER", "You already own this guild.");
		}
		const target = await targetMember(guild, userId, session);
		requireOtherAccount(self, target);
		// A banned player can not sign in, so nobody could run the guild.
		if (target.steamId && (await getActiveBan(target.steamId))) {
			throw new GuildError(
				409,
				"MEMBER_BANNED",
				"This member is banned. Pick another one."
			);
		}
		await giveOwnership(
			guild,
			{ from: self, to: target },
			{
				byId: actor.id,
				message: `${actor.name} made you the ${RANK.owner} of [${guild.tag}] ${guild.name}.`,
			},
			session
		);
	});
}

/* ------------------------------ kick / leave ------------------------------ */

/**
 * Owner (or root) kicks officers and members; an officer kicks members
 * (`canKickRank`).
 */
export async function kickMember(
	actor: GuildActor,
	tag: string,
	userId: string
): Promise<void> {
	const guild = await withTransaction(async (session) => {
		const f = await loadGuildByTag(tag, session);
		const root = opensEveryPage(actor.role);
		const self = await findMember(f, actor.id, session);
		if (!(self || root)) {
			throw notAMember();
		}
		if (sameAccount(userId, actor.id)) {
			throw new GuildError(
				400,
				"CANNOT_KICK_SELF",
				"Use Leave to leave the guild."
			);
		}
		const target = await targetMember(f, userId, session);
		const byRank = canKickRank(self?.rank ?? null, target.rank);
		// Root removes whom the owner may remove, so never the owner.
		if (!(byRank || (root && canKickRank("owner", target.rank)))) {
			throw rankTooLow(KICK_TEXT[target.rank]);
		}
		await removeMember(f, target, session);
		await keepInEndedWeeks(f._id, target, session);
		await logGuildEvent(
			f._id,
			"kicked",
			{ byId: actor.id, userId: target.userId },
			session
		);
		await dropInvitesOf(f._id, target.userId, session);
		await notifyAll(
			[
				{
					message: `You were removed from [${f.tag}] ${f.name}.`,
					recipientId: target.userId,
					tag: f.tag,
					title: "Removed from a guild",
					type: "guild.kicked",
				},
			],
			session
		);
		await logRootChange(
			byRank ? "rank" : "root",
			actor,
			f,
			`removed ${String(target.userId)} from`,
			session
		);
		return f;
	});
	await afterMembershipChange(guild._id);
}

/** A member (not the owner) leaves. */
export async function leaveGuild(
	actor: GuildActor,
	tag: string
): Promise<void> {
	const guild = await withTransaction(async (session) => {
		const f = await loadGuildByTag(tag, session);
		const self = await requireMember(f, actor.id, session);
		if (!guildCan(self.rank, "leave")) {
			throw new GuildError(
				409,
				"OWNER_CANNOT_LEAVE",
				"Hand the guild over to another member or disband it first."
			);
		}
		await removeMember(f, self, session);
		await keepInEndedWeeks(f._id, self, session);
		await logGuildEvent(f._id, "left", { userId: self.userId }, session);
		await dropInvitesOf(f._id, self.userId, session);
		return f;
	});
	await afterMembershipChange(guild._id);
}

/* --------------------------------- disband -------------------------------- */

/**
 * Delete a guild with its members, pending rows, picked contract weeks and
 * social rows (log, links, guild-only posts), and tell the members. `byId`
 * is who did it.
 * Shared by the owner route and the staff route; the caller has checked the
 * right to do it (`ownerId` guards the owner path again inside).
 */
export async function deleteGuild(
	guild: GuildLean,
	{
		byId,
		ownerId,
		message,
		session,
	}: {
		byId: string | ObjectId;
		message: string;
		ownerId?: string;
		session: Session;
	}
): Promise<void> {
	const members = await GuildMemberModel.find(
		{ guildId: guild._id },
		"userId",
		opts(session)
	).lean<{ userId: ObjectId }[]>();
	const removed = await GuildModel.deleteOne(
		ownerId ? { _id: guild._id, ownerId: oid(ownerId) } : { _id: guild._id },
		opts(session)
	);
	if (removed.deletedCount === 0) {
		throw guildChanged();
	}
	await GuildMemberModel.deleteMany({ guildId: guild._id }, opts(session));
	await GuildPendingModel.deleteMany({ guildId: guild._id }, opts(session));
	await GuildContractWeekModel.deleteMany(
		{ guildId: guild._id },
		opts(session)
	);
	// Its land in the farm world is free again; shares of ripe crops stay.
	await dropGuildPlots({ guildId: guild._id }, session);
	// Its pet stadiums are free, and every pet comes home (#3613).
	await guildLeavesStadiums(guild._id, session);
	await guildChatDeleted(
		guild._id,
		members.map((m) => m.userId),
		session
	);
	// Its own giveaways end without a draw, the hosts get their items (#6337).
	await endGuildGiveaways(
		guild,
		members.map((m) => m.userId),
		session
	);
	// So are its own coming events: they are cancelled (#6338).
	await cancelGuildEvents(
		guild._id,
		members.map((m) => m.userId),
		session
	);
	// Its own trade posts close (#6340).
	await disbandGuildPosts(guild._id, session);
	await deleteGuildSocial(guild._id, byId, session);
	await withdrawAnnouncement(guild._id, byId, session);
	await notifyAll(
		members
			.filter((m) => String(m.userId) !== ownerId)
			.map((m) => ({
				// Its own page is gone.
				href: "/guilds",
				message,
				recipientId: m.userId,
				tag: guild.tag,
				title: "Guild disbanded",
				type: "guild.disbanded",
			})),
		session
	);
}

/** Owner disbands their guild. */
export async function disbandGuild(
	actor: GuildActor,
	tag: string
): Promise<void> {
	await withTransaction(async (session) => {
		const guild = await loadGuildByTag(tag, session);
		await requireRank(guild, actor.id, "disband", session);
		await deleteGuild(guild, {
			byId: actor.id,
			message: `[${guild.tag}] ${guild.name} was disbanded by its ${RANK.owner}.`,
			ownerId: actor.id,
			session,
		});
	});
	clearCache(GUILD_LIST_CACHE);
}
