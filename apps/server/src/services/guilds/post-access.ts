// Who may read, answer and hear about a guild-only activity post (issue
// #688). The reads of PostModel leave these posts out by themselves; the
// few that opt in (WITH_GUILD_ONLY in @hype/db) ask here first. One rule for
// the post and everything under it (comments, likes, reports, notifications):
// - members the guild has right now read and answer it;
// - site moderators who are not in the guild read and remove it, no more;
// - for everyone else, the author after leaving included, it does not exist.
// A post in a player's guestbook (#1552) follows that player's profile: on a
// private one it is there for the owner and site moderators only.
// The row of a page's comments (#1636) follows that page: whoever may open the
// page reads and answers them, for anyone else they do not exist.
// Database reads only, so the social services can import it.
import { hasRole } from "@hype/auth";
import { GuildMemberModel, type mongoose, ProfileModel } from "@hype/db";
import { canReadPage, type PageScope, pageOf } from "../social/page-threads";

type ObjectId = mongoose.Types.ObjectId;

/** The fields of a post the rule reads. */
export interface GuildPostScope extends PageScope {
	/** The player whose guestbook the post is in (#1552). */
	guestbookOfId?: ObjectId | null;
	guildId?: ObjectId | null;
	guildOnly?: boolean | null;
}

interface Reader {
	id: string;
	role: string | null | undefined;
}

/** write: read and answer; read: a moderator outside the guild; none: hidden. */
export type GuildPostAccess = "none" | "read" | "write";

const isMember = async (
	guildId: ObjectId | null | undefined,
	userId: string
): Promise<boolean> =>
	Boolean(guildId && (await GuildMemberModel.exists({ guildId, userId })));

/** Of these players, the ones with a private profile. */
async function privateAmong(userIds: readonly ObjectId[]): Promise<ObjectId[]> {
	if (userIds.length === 0) {
		return [];
	}
	const rows = await ProfileModel.find(
		{ "settings.privateProfile": true, userId: { $in: [...userIds] } },
		"userId"
	).lean<{ userId: ObjectId }[]>();
	return rows.map((row) => row.userId);
}

/**
 * The players among `ownerIds` whose guestbook the viewer may not read: their
 * profile is private, and the viewer is neither them nor a moderator (the
 * rule of `canViewProfile`, services/social/profiles).
 */
export async function closedGuestbooks(
	ownerIds: readonly ObjectId[],
	viewer: Reader | null
): Promise<ObjectId[]> {
	if (viewer && hasRole(viewer.role, "mod")) {
		return [];
	}
	const closed = await privateAmong(ownerIds);
	return closed.filter((id) => String(id) !== viewer?.id);
}

export async function guildPostAccess(
	post: GuildPostScope,
	viewer: Reader | null
): Promise<GuildPostAccess> {
	if (post.pageType) {
		const page = await pageOf(post);
		if (!(page && canReadPage(page, viewer))) {
			return "none";
		}
		return page.guildOnly && !inAudience(page.readers, viewer?.id)
			? "read"
			: "write";
	}
	if (
		post.guestbookOfId &&
		(await closedGuestbooks([post.guestbookOfId], viewer)).length > 0
	) {
		return "none";
	}
	if (!post.guildOnly) {
		return "write";
	}
	if (!viewer) {
		return "none";
	}
	if (await isMember(post.guildId, viewer.id)) {
		return "write";
	}
	return hasRole(viewer.role, "mod") ? "read" : "none";
}

/**
 * The players a post may be announced to: null for a post anyone can read,
 * the members the guild has right now for a guild-only one, the owner alone
 * for one in the guestbook of a private profile, the readers of a page.
 */
export async function guildPostAudience(
	post: GuildPostScope
): Promise<ObjectId[] | null> {
	if (post.pageType) {
		const page = await pageOf(post);
		return page ? page.readers : [];
	}
	if (
		post.guestbookOfId &&
		(await privateAmong([post.guestbookOfId])).length > 0
	) {
		return [post.guestbookOfId];
	}
	if (!post.guildOnly) {
		return null;
	}
	if (!post.guildId) {
		return [];
	}
	const members = await GuildMemberModel.find(
		{ guildId: post.guildId },
		"userId"
	).lean<{ userId: ObjectId }[]>();
	return members.map((m) => m.userId);
}

/** Is `userId` in the audience of `guildPostAudience`? */
export const inAudience = (
	audience: readonly ObjectId[] | null,
	userId: unknown
): boolean =>
	audience === null || audience.some((id) => String(id) === String(userId));
