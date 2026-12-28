// In-game guild invites (#718): a player's open invites, and accept or decline
// for a player on the calling server. The same service code and limits as the
// website (services/guilds: joinGuild, dropOwnPending); the route has already
// checked that the server may act for the player and that they are on it. The
// website has no session for a banned player, so a ban is checked here (as the
// Discord bot does).
import { GUILD_MAX_INVITES_PER_PLAYER } from "@hype/contracts/guilds-limits";
import {
	GuildInviteLogModel,
	GuildMemberModel,
	GuildModel,
	GuildPendingModel,
	type mongoose,
	ProfileModel,
} from "@hype/db";
import type {
	GameGuildInvite,
	GameGuildInviteResult,
} from "@hype/game-contract";

import { getActiveBan } from "../../core/bans";
import type { GuildLean, PendingLean } from "../../guilds/dto";
import { GuildError } from "../../guilds/errors";
import {
	type GuildActor,
	loadGuildByTag,
	oid,
	openPending,
} from "../../guilds/guards";
import { dropOwnPending, joinGuild } from "../../guilds/membership";

type ObjectId = mongoose.Types.ObjectId;

/** The website account of a SteamID64 as a guild actor (null: none yet). */
async function actorOf(steamId: string): Promise<GuildActor | null> {
	const p = await ProfileModel.findOne({ steamId })
		.select({ name: 1, steamId: 1, userId: 1 })
		.lean<{ name?: string; steamId: string; userId?: ObjectId | null }>();
	return p?.userId
		? { id: String(p.userId), name: p.name || p.steamId, steamId: p.steamId }
		: null;
}

/** Open invites of a website user (the `social.guildInvites` count). */
export async function countGuildInvites(
	userId: string | ObjectId,
	now = new Date()
): Promise<number> {
	return await GuildPendingModel.countDocuments({
		kind: "invite",
		userId: oid(userId),
		...openPending(now),
	});
}

/** The player's open guild invites, newest first. */
export async function listGuildInvites(
	steamId: string,
	now = new Date()
): Promise<GameGuildInvite[]> {
	const actor = await actorOf(steamId);
	if (!actor) {
		return [];
	}
	const pending = await GuildPendingModel.find({
		kind: "invite",
		userId: oid(actor.id),
		...openPending(now),
	})
		.sort([["createdAt", -1]])
		.limit(GUILD_MAX_INVITES_PER_PLAYER)
		.lean<PendingLean[]>();
	if (pending.length === 0) {
		return [];
	}
	const [guilds, inviters] = await Promise.all([
		GuildModel.find({ _id: { $in: pending.map((p) => p.guildId) } })
			.select({ name: 1, tag: 1 })
			.lean<{ _id: ObjectId; name: string; tag: string }[]>(),
		ProfileModel.find({
			userId: { $in: pending.flatMap((p) => (p.byId ? [p.byId] : [])) },
		})
			.select({ name: 1, steamId: 1, userId: 1 })
			.lean<{ name?: string; steamId: string; userId: ObjectId }[]>(),
	]);
	const guildOf = new Map(guilds.map((g) => [String(g._id), g]));
	const nameOf = new Map(
		inviters.map((p) => [String(p.userId), p.name || p.steamId])
	);
	return pending.flatMap((p) => {
		const guild = guildOf.get(String(p.guildId));
		return guild
			? [
					{
						by: p.byId ? (nameOf.get(String(p.byId)) ?? "") : "",
						expiresAt: Math.floor(p.expiresAt.getTime() / 1000),
						name: guild.name,
						tag: guild.tag,
					},
				]
			: [];
	});
}

async function guildByTag(tag: string): Promise<GuildLean | null> {
	try {
		return await loadGuildByTag(tag);
	} catch (error) {
		if (error instanceof GuildError && error.status === 404) {
			return null;
		}
		throw error;
	}
}

/** What became of an invite that is no longer open, in one sentence. */
async function goneMessage(
	guild: GuildLean,
	label: string,
	actor: GuildActor,
	now: Date
): Promise<string> {
	const userId = oid(actor.id);
	const member = await GuildMemberModel.findOne({ userId })
		.select({ guildId: 1 })
		.lean<{ guildId: ObjectId }>();
	if (member) {
		return String(member.guildId) === String(guild._id)
			? `You are already in ${label}.`
			: `You are in another guild now, so the invite from ${label} is closed.`;
	}
	const declined = await GuildInviteLogModel.exists({
		expiresAt: { $gt: now },
		guildId: guild._id,
		kind: "declined",
		userId,
	});
	if (declined) {
		return `You already declined the invite from ${label}.`;
	}
	// The database removes a lapsed row within a minute or so; after that a
	// lapsed invite and a withdrawn one look the same.
	const lapsed = await GuildPendingModel.exists({
		expiresAt: { $lte: now },
		guildId: guild._id,
		kind: "invite",
		userId,
	});
	return lapsed
		? `The invite from ${label} has lapsed.`
		: `The invite from ${label} was withdrawn or has lapsed.`;
}

/** The answer itself, through the website's services. */
async function applyAnswer(
	actor: GuildActor,
	guild: GuildLean,
	label: string,
	accept: boolean
): Promise<Omit<GameGuildInviteResult, "tag">> {
	try {
		if (!accept) {
			await dropOwnPending(actor, guild.tag);
			return {
				message: `You declined the invite from ${label}.`,
				status: "declined",
			};
		}
		const { status } = await joinGuild(actor, guild.tag);
		// Withdrawn between the check and the join: the site files a request then.
		return status === "joined"
			? { message: `You joined ${label}.`, status }
			: {
					message: `The invite was just withdrawn, so you asked to join ${label}.`,
					status,
				};
	} catch (error) {
		// Full, already in a guild, or changed at that moment: the site's words.
		if (error instanceof GuildError) {
			return { message: error.message, status: "refused" };
		}
		throw error;
	}
}

/** Accept or decline the player's open invite from the guild with `rawTag`. */
export async function answerGuildInvite(
	steamId: string,
	rawTag: string,
	accept: boolean,
	now = new Date()
): Promise<GameGuildInviteResult> {
	const tag = rawTag.toUpperCase();
	const actor = await actorOf(steamId);
	if (!actor) {
		return {
			message: "Sign in on titan.tf once to use guilds.",
			status: "not_linked",
			tag,
		};
	}
	if (await getActiveBan(steamId)) {
		return {
			message:
				"Banned players cannot use guilds. You can see the ban and appeal it at titan.tf/banned.",
			status: "banned",
			tag,
		};
	}
	const guild = await guildByTag(tag);
	if (!guild) {
		return {
			message: `The guild [${tag}] no longer exists.`,
			status: "gone",
			tag,
		};
	}
	const label = `[${guild.tag}] ${guild.name}`;
	const open = await GuildPendingModel.exists({
		guildId: guild._id,
		kind: "invite",
		userId: oid(actor.id),
		...openPending(now),
	});
	if (!open) {
		const message = await goneMessage(guild, label, actor, now);
		return { message, status: "gone", tag };
	}
	return { ...(await applyAnswer(actor, guild, label, accept)), tag };
}
