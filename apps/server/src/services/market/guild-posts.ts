// Who may see a guild-only trade post (#6340) and deal from it: its owner, the
// members its guild has now, and site staff who open its address. For everyone
// else it does not exist. The reads of TradePostModel leave these posts out by
// themselves; the ones that pass WITH_GUILD_ONLY ask here, or are the owner's
// own.
import { GuildMemberModel, TradePostModel, WITH_GUILD_ONLY } from "@hype/db";

import { claimMembership } from "../guilds/claim";
import { type Id, MarketError, type ObjectId, type Session } from "./common";
import type { PostLean } from "./trade-post-views";

type GuildPost = Pick<PostLean, "guildId" | "guildOnly">;

/** The guild a player is in, or null. */
export async function guildOf(viewerId: Id | null): Promise<ObjectId | null> {
	const seat = viewerId
		? await GuildMemberModel.findOne(
				{ userId: viewerId },
				{ guildId: 1 }
			).lean<{ guildId: ObjectId }>()
		: null;
	return seat?.guildId ?? null;
}

const FOR_EVERYONE = { guildOnly: { $ne: true } };

/** The posts of one guild for its members alone. */
export const ofGuild = (guildId: ObjectId) => ({ guildId, guildOnly: true });

/** What a member of `guildId` finds: posts for everyone, and their guild's. */
export const inSightOf = (guildId: ObjectId | null): Record<string, unknown> =>
	guildId ? { $or: [FOR_EVERYONE, ofGuild(guildId)] } : FOR_EVERYONE;

/** The viewer is in the guild the post is for, or it is for everyone. */
export async function isForViewer(
	post: GuildPost,
	viewerId: Id | null
): Promise<boolean> {
	if (!post.guildOnly) {
		return true;
	}
	const guildId = await guildOf(viewerId);
	return guildId !== null && String(guildId) === String(post.guildId);
}

/** The viewer may open the page of the post. */
export const opensPost = async (
	post: GuildPost & { userId: ObjectId },
	viewer: { id: Id; isStaff: boolean } | null
): Promise<boolean> =>
	viewer?.isStaff === true ||
	String(post.userId) === String(viewer?.id) ||
	(await isForViewer(post, viewer?.id ?? null));

/** What a new post for the guild alone stores. In the transaction of it. */
export async function ownGuildFields(
	userId: Id,
	session: Session
): Promise<{ guildId: ObjectId; guildOnly: true }> {
	const member = await claimMembership(String(userId), session);
	if (!member) {
		throw new MarketError(
			403,
			"NO_GUILD",
			"You are not in a guild. Post it for everyone, or join a guild first."
		);
	}
	return { guildId: member.guildId, guildOnly: true };
}

/**
 * Inside the transaction that sends or accepts an offer: for an offer from a
 * guild-only post, both players are in its guild at this moment. A post that
 * was opened to everyone since asks nothing.
 */
export async function assertOfferGuild(
	offer: {
		partnerId: ObjectId;
		postId?: ObjectId | null;
		senderId: ObjectId;
	},
	session: Session
): Promise<void> {
	const post = offer.postId
		? await TradePostModel.findById(
				offer.postId,
				{ guildId: 1, guildOnly: 1 },
				{ session, ...WITH_GUILD_ONLY }
			).lean<GuildPost>()
		: null;
	if (!post?.guildOnly) {
		return;
	}
	for (const userId of [offer.senderId, offer.partnerId]) {
		// biome-ignore lint/performance/noAwaitInLoops: one transaction session
		if (!(await claimMembership(String(userId), session, post.guildId))) {
			throw new MarketError(
				403,
				"GUILD_ONLY",
				"This offer is from a guild-only trade post, and one of you is not in that guild any more. Nothing was traded."
			);
		}
	}
}
