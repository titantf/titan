// Who may reply to and quote a post, and whether replies wait for its
// author's approval (#788). The author picks both when writing the post and
// may change them later from the post's menu; every new reply (and quote,
// #789) is checked here, so the API holds the line, not just the page. The
// post of a patch note takes no new replies: those notes are an archive (#1421).
// Neither does a closed page (#1636), such as a finished trade.
import { PATCH_NOTES_ARCHIVED } from "@hype/contracts/release-notes";
import type { ReplyAudience, ReplyRules } from "@hype/contracts/social";
import { FollowModel, GuildMemberModel, GuildModel, mongoose } from "@hype/db";
import { mentionedUserIds } from "../core/mention-links";
import { assertNotBlocked, blockedEitherWay } from "./block-checks";
import { SocialError } from "./errors";
import { assertMayWriteOn, type PageScope, pageOf } from "./page-threads";

const { ObjectId } = mongoose.Types;
type ObjectIdT = mongoose.Types.ObjectId;

/** The fields of a post the rule reads. */
export interface ReplyScope extends PageScope {
	_id: ObjectIdT;
	approveReplies?: boolean | null;
	authorId?: ObjectIdT | null;
	/** The player whose guestbook the post is in (#1552). */
	guestbookOfId?: ObjectIdT | null;
	kind?: string | null;
	message?: string;
	replyAudience?: string | null;
}

/** A post without a setting is open to anyone. */
export const replyAudienceOf = (post: ReplyScope): ReplyAudience =>
	(post.replyAudience as ReplyAudience | null | undefined) ?? "anyone";

/** Closed to everyone, staff included: the comments of an archived patch note. */
const repliesClosed = (post: ReplyScope) => post.kind === "patch";

/** Refusal of a comment on a page that takes no new ones (#1636). */
export const commentsClosed = () =>
	new SocialError(
		409,
		"COMMENTS_CLOSED",
		"New comments are closed on this page"
	);

/** The ids of the rows among `posts` whose page takes no new comments. */
async function onClosedPages(
	posts: readonly ReplyScope[]
): Promise<Set<string>> {
	const threads = posts.filter((post) => post.pageType);
	const pages = await Promise.all(threads.map(pageOf));
	return new Set(
		threads.flatMap((post, at) =>
			pages[at] && !pages[at].closed ? [] : [String(post._id)]
		)
	);
}

/** Whose place a reply under the post is in: its author's, the guestbook's. */
const hostsOf = (post: ReplyScope): ObjectIdT[] =>
	[post.authorId, post.guestbookOfId].flatMap((id) => (id ? [id] : []));

/** Why a reply was refused, in the words the page shows too. */
const LIMIT_TEXT: Record<Exclude<ReplyAudience, "anyone" | "guild">, string> = {
	followers: "Only the author's followers can reply to this post",
	following: "Only profiles the author follows can reply to this post",
	friends: "Friends can reply",
	mentioned: "Only profiles mentioned in this post can reply to it",
};

/** The name of the guild the player is in right now, null without one. */
async function guildNameOf(
	userId: ObjectIdT | null | undefined
): Promise<string | null> {
	const member =
		userId && (await GuildMemberModel.findOne({ userId }, "guildId").lean());
	const guild =
		member && (await GuildModel.findById(member.guildId, "name").lean());
	return guild ? guild.name : null;
}

async function limitText(post: ReplyScope): Promise<string> {
	const audience = replyAudienceOf(post);
	if (audience === "anyone") {
		return "You can't reply to this post";
	}
	if (audience !== "guild") {
		return LIMIT_TEXT[audience];
	}
	const guild = await guildNameOf(post.authorId);
	return `Members of ${guild ?? "the author's guild"} can reply`;
}

/**
 * Only a member of a guild may keep replies to their guild (#1752). A post
 * that already does stays as it is when its author has left since.
 */
export async function assertCanPick(
	authorId: string,
	next: ReplyAudience | undefined,
	now?: string | null
): Promise<void> {
	if (next !== "guild" || now === "guild") {
		return;
	}
	if (!(await GuildMemberModel.exists({ userId: authorId }))) {
		throw new SocialError(
			400,
			"NOT_IN_GUILD",
			"You are not in a guild. Pick someone else who can reply"
		);
	}
}

/** Of these players, the ones in the viewer's guild right now. */
async function guildmatesAmong(
	authorIds: readonly ObjectIdT[],
	me: ObjectIdT
): Promise<Set<string>> {
	if (authorIds.length === 0) {
		return new Set();
	}
	const rows = await GuildMemberModel.find(
		{ userId: { $in: [...authorIds, me] } },
		"guildId userId"
	).lean();
	const mine = rows.find((row) => me.equals(row.userId))?.guildId;
	return new Set(
		rows
			.filter((row) => mine?.equals(row.guildId))
			.map((row) => String(row.userId))
	);
}

/** Of these players, the ones the viewer follows, and the ones following them. */
async function followsWith(
	{ followers, following }: Record<"followers" | "following", ObjectIdT[]>,
	me: ObjectIdT
) {
	const [iFollow, followMe] = await Promise.all([
		followers.length > 0
			? FollowModel.find(
					{ followeeId: { $in: followers }, followerId: me },
					"followeeId"
				).lean()
			: [],
		following.length > 0
			? FollowModel.find(
					{ followeeId: me, followerId: { $in: following } },
					"followerId"
				).lean()
			: [],
	]);
	return {
		followMe: new Set(followMe.map((f) => String(f.followerId))),
		iFollow: new Set(iFollow.map((f) => String(f.followeeId))),
	};
}

/** Open to the viewer whatever the setting: to anyone, or their own. */
const isOpenTo = (post: ReplyScope, viewerId: string): boolean =>
	replyAudienceOf(post) === "anyone" ||
	!post.authorId ||
	String(post.authorId) === viewerId;

/**
 * Of these limited posts, the ones whose rule the viewer meets as things are
 * now: at most two follow lookups and one of guild members for all of them; a
 * "mentioned" post reads its mentions.
 */
async function meetsRule(
	limited: readonly ReplyScope[],
	viewerId: string
): Promise<ReplyScope[]> {
	const me = new ObjectId(viewerId);
	const authorsOf = (...rules: ReplyAudience[]) =>
		limited.flatMap((post) =>
			post.authorId && rules.includes(replyAudienceOf(post))
				? [post.authorId]
				: []
		);
	const [{ followMe, iFollow }, guildmates, named] = await Promise.all([
		// Friends follow each other (./follows), so they need both.
		followsWith(
			{
				followers: authorsOf("followers", "friends"),
				following: authorsOf("following", "friends"),
			},
			me
		),
		guildmatesAmong(authorsOf("guild"), me),
		Promise.all(
			limited.map(async (post) => {
				if (replyAudienceOf(post) !== "mentioned") {
					return null;
				}
				const ids = await mentionedUserIds(post.message ?? "");
				return ids.some((id) => String(id) === viewerId) ? post : null;
			})
		),
	]);
	const meets: Record<
		ReplyAudience,
		(author: string, post: ReplyScope) => boolean
	> = {
		anyone: () => true,
		followers: (author) => iFollow.has(author),
		following: (author) => followMe.has(author),
		friends: (author) => iFollow.has(author) && followMe.has(author),
		guild: (author) => guildmates.has(author),
		mentioned: (_author, post) => named.includes(post),
	};
	return limited.filter((post) =>
		meets[replyAudienceOf(post)](String(post.authorId), post)
	);
}

/**
 * The posts of a page this viewer may reply to and quote: every post open to
 * anyone, the viewer's own, and the limited ones whose rule they meet.
 * `closedPages`: those of `onClosedPages`, when the caller read them already.
 */
export async function replyAllowed(
	posts: readonly ReplyScope[],
	viewerId: string | null,
	closedPages?: ReadonlySet<string>
): Promise<Set<string>> {
	if (!viewerId) {
		return new Set<string>();
	}
	const [met, blocked, closed] = await Promise.all([
		meetsRule(
			posts.filter((post) => !isOpenTo(post, viewerId)),
			viewerId
		),
		// Nobody replies across a block, either way (#216).
		blockedEitherWay(viewerId, posts.flatMap(hostsOf)),
		closedPages ?? onClosedPages(posts),
	]);
	const open = posts.filter((post) => isOpenTo(post, viewerId));
	const allowed = new Set([...open, ...met].map((post) => String(post._id)));
	for (const post of posts) {
		if (
			repliesClosed(post) ||
			closed.has(String(post._id)) ||
			hostsOf(post).some((id) => blocked.has(String(id)))
		) {
			allowed.delete(String(post._id));
		}
	}
	return allowed;
}

/**
 * Refuses a reply under an archived patch note (403 PATCH_NOTES_ARCHIVED) and
 * a reply or quote the post's setting does not allow (403 REPLY_LIMITED), and
 * a comment on a closed page (409 COMMENTS_CLOSED) or, with a trade ban, on a
 * trade (403 TRADE_BANNED).
 * Otherwise says whether it waits for the author's approval
 * (never their own).
 */
export async function checkReply(
	post: ReplyScope,
	viewerId: string
): Promise<{ awaitsApproval: boolean }> {
	if (repliesClosed(post)) {
		throw new SocialError(
			403,
			PATCH_NOTES_ARCHIVED,
			"Patch notes are a read-only archive, so new comments are closed"
		);
	}
	if ((await onClosedPages([post])).size > 0) {
		throw commentsClosed();
	}
	await assertMayWriteOn(post, viewerId);
	for (const host of hostsOf(post)) {
		if (String(host) !== viewerId) {
			// biome-ignore lint/performance/noAwaitInLoops: two at most, the author first
			await assertNotBlocked(viewerId, host);
		}
	}
	const allowed = await replyAllowed([post], viewerId);
	if (!allowed.has(String(post._id))) {
		throw new SocialError(403, "REPLY_LIMITED", await limitText(post));
	}
	const own = Boolean(post.authorId) && String(post.authorId) === viewerId;
	return { awaitsApproval: Boolean(post.approveReplies) && !own };
}

/** What a post's comment list tells the page about replying to it. */
export async function replyRulesOf(
	post: ReplyScope,
	viewerId: string | null,
	canWrite: boolean
): Promise<ReplyRules> {
	const closedPages = await onClosedPages([post]);
	const allowed =
		canWrite &&
		(await replyAllowed([post], viewerId, closedPages)).has(String(post._id));
	const own = Boolean(viewerId) && String(post.authorId) === viewerId;
	const replyAudience = replyAudienceOf(post);
	return {
		approveReplies: Boolean(post.approveReplies),
		canReply: allowed,
		closed: repliesClosed(post) || closedPages.size > 0,
		replyAudience,
		replyGuild:
			replyAudience === "guild" ? await guildNameOf(post.authorId) : null,
		reviewsReplies: own,
	};
}
