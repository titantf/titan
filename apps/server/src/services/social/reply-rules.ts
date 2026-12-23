// Who may reply to and quote a post, and whether replies wait for its
// author's approval (#788). The author picks both when writing the post and
// may change them later from the post's menu; every new reply (and quote,
// #789) is checked here, so the API holds the line, not just the page. The
// post of a patch note takes no new replies: those notes are an archive (#1421).
import { PATCH_NOTES_ARCHIVED } from "@hype/contracts/release-notes";
import type { ReplyAudience, ReplyRules } from "@hype/contracts/social";
import { FollowModel, mongoose } from "@hype/db";
import { mentionedUserIds } from "../core/mention-links";
import { assertNotBlocked, blockedEitherWay } from "./block-checks";
import { SocialError } from "./errors";

const { ObjectId } = mongoose.Types;
type ObjectIdT = mongoose.Types.ObjectId;

/** The fields of a post the rule reads. */
export interface ReplyScope {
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

/** Whose place a reply under the post is in: its author's, the guestbook's. */
const hostsOf = (post: ReplyScope): ObjectIdT[] =>
	[post.authorId, post.guestbookOfId].flatMap((id) => (id ? [id] : []));

/** Why a reply was refused, in the words the page shows too. */
const LIMIT_TEXT: Record<Exclude<ReplyAudience, "anyone">, string> = {
	followers: "Only the author's followers can reply to this post",
	following: "Only profiles the author follows can reply to this post",
	mentioned: "Only profiles mentioned in this post can reply to it",
};

/** Open posts go straight in; the limited ones by the lookup they need. */
function sortByRule(posts: readonly ReplyScope[], viewerId: string) {
	const allowed = new Set<string>();
	const followers: ObjectIdT[] = [];
	const following: ObjectIdT[] = [];
	const mentioned: ReplyScope[] = [];
	for (const post of posts) {
		const audience = replyAudienceOf(post);
		if (
			audience === "anyone" ||
			!post.authorId ||
			String(post.authorId) === viewerId
		) {
			allowed.add(String(post._id));
		} else if (audience === "followers") {
			followers.push(post.authorId);
		} else if (audience === "following") {
			following.push(post.authorId);
		} else {
			mentioned.push(post);
		}
	}
	return { allowed, followers, following, mentioned };
}

/**
 * The posts of a page this viewer may reply to and quote: every post open to
 * anyone, the viewer's own, and the limited ones whose rule they meet. Two
 * follow lookups for the whole page; a "mentioned" post reads its mentions.
 */
export async function replyAllowed(
	posts: readonly ReplyScope[],
	viewerId: string | null
): Promise<Set<string>> {
	if (!viewerId) {
		return new Set<string>();
	}
	const { allowed, followers, following, mentioned } = sortByRule(
		posts,
		viewerId
	);
	const me = new ObjectId(viewerId);
	const [iFollow, followMe, named, blocked] = await Promise.all([
		followers.length > 0
			? FollowModel.find(
					{ followeeId: { $in: followers }, followerId: me },
					"followeeId"
				).lean()
			: Promise.resolve([]),
		following.length > 0
			? FollowModel.find(
					{ followeeId: me, followerId: { $in: following } },
					"followerId"
				).lean()
			: Promise.resolve([]),
		Promise.all(
			mentioned.map(async (post) => {
				const ids = await mentionedUserIds(post.message ?? "");
				return ids.some((id) => String(id) === viewerId)
					? String(post._id)
					: null;
			})
		),
		// Nobody replies across a block, either way (#216).
		blockedEitherWay(viewerId, posts.flatMap(hostsOf)),
	]);
	const authorsIFollow = new Set(iFollow.map((f) => String(f.followeeId)));
	const authorsFollowingMe = new Set(followMe.map((f) => String(f.followerId)));
	for (const post of posts) {
		const audience = replyAudienceOf(post);
		const author = String(post.authorId);
		if (
			(audience === "followers" && authorsIFollow.has(author)) ||
			(audience === "following" && authorsFollowingMe.has(author))
		) {
			allowed.add(String(post._id));
		}
	}
	for (const id of named) {
		if (id) {
			allowed.add(id);
		}
	}
	for (const post of posts) {
		if (
			repliesClosed(post) ||
			hostsOf(post).some((id) => blocked.has(String(id)))
		) {
			allowed.delete(String(post._id));
		}
	}
	return allowed;
}

/**
 * Refuses a reply under an archived patch note (403 PATCH_NOTES_ARCHIVED) and
 * a reply or quote the post's setting does not allow (403 REPLY_LIMITED).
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
	for (const host of hostsOf(post)) {
		if (String(host) !== viewerId) {
			// biome-ignore lint/performance/noAwaitInLoops: two at most, the author first
			await assertNotBlocked(viewerId, host);
		}
	}
	const allowed = await replyAllowed([post], viewerId);
	if (!allowed.has(String(post._id))) {
		const audience = replyAudienceOf(post);
		throw new SocialError(
			403,
			"REPLY_LIMITED",
			audience === "anyone"
				? "You can't reply to this post"
				: LIMIT_TEXT[audience]
		);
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
	const allowed =
		canWrite && (await replyAllowed([post], viewerId)).has(String(post._id));
	const own = Boolean(viewerId) && String(post.authorId) === viewerId;
	return {
		approveReplies: Boolean(post.approveReplies),
		canReply: allowed,
		closed: repliesClosed(post),
		replyAudience: replyAudienceOf(post),
		reviewsReplies: own,
	};
}
