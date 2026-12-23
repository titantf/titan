// "Ann founded a new guild" in the main activity feed (issue #688): one
// system post per guild, written in the transaction that creates it, so there
// is none for a guild that was not created and none for guilds older than
// this. It carries the guild's name and tag as they are now (a staff rename
// changes them) and goes when the guild is disbanded, like the posts about who
// joined it and who took it over (#755). `guildId` stays unset:
// it is the feed's post, not one of the guild's own.
import { DELETED, PostModel } from "@hype/db";

import {
	feedPlayer,
	GUILD_NEWS_KINDS,
	sharesMoment,
} from "../social/moment-posts";
import { publishSystemPost } from "../social/system-posts";
import type { GuildLean } from "./dto";
import { type GuildActor, type ObjectId, oid, type Session } from "./guards";

const KIND = "guild_founded";
/** Disbanding and founding again is not news: one post per founder in this time. */
const QUIET_MS = 7 * 24 * 60 * 60 * 1000;

/** Every feed post about the guild itself. */
const of = (guildId: ObjectId) => ({
	kind: { $in: [...GUILD_NEWS_KINDS] },
	refId: String(guildId),
});

/** Tell the feed about a guild that was just created. */
export async function announceGuild(
	guild: GuildLean,
	founder: GuildActor,
	session: Session
): Promise<void> {
	const player = await feedPlayer(founder.id, session);
	if (!(player && sharesMoment(player, KIND))) {
		return;
	}
	// Removed posts count too: that is how a disbanded guild's post looks.
	const recent = await PostModel.exists({
		authorId: oid(founder.id),
		createdAt: { $gte: new Date(Date.now() - QUIET_MS) },
		kind: KIND,
	}).session(session);
	if (recent) {
		return;
	}
	await publishSystemPost(
		KIND,
		{ name: guild.name, tag: guild.tag },
		{
			actorId: founder.id,
			actorSteamId: founder.steamId,
			refId: String(guild._id),
			refType: "Guild",
			session,
		}
	);
}

/** Staff gave the guild a new name or tag: the post must not keep the old one. */
export async function renameAnnouncement(
	guild: Pick<GuildLean, "_id" | "name" | "tag">,
	session: Session
): Promise<void> {
	await PostModel.updateMany(
		of(guild._id),
		{ $set: { "payload.name": guild.name, "payload.tag": guild.tag } },
		{ session }
	);
}

/** The guild is gone: so is the post (hidden, like every removed post). */
export async function withdrawAnnouncement(
	guildId: ObjectId,
	byId: string | ObjectId,
	session: Session
): Promise<void> {
	await PostModel.updateMany(
		{ ...of(guildId), deleted: DELETED.visible },
		{
			$set: {
				deleted: DELETED.admin,
				deletedAt: new Date(),
				deletedById: oid(byId),
				deletedReason: "The guild was disbanded",
			},
		},
		{ session }
	);
}
