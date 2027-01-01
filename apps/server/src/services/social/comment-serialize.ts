// How comments reach the client: author, marks, likes and rendered text.
// Held replies (#788) use the same shape, flagged awaitingApproval.
import type { ReactionGroup } from "@hype/contracts/forum";
import {
	mongoose,
	PostLikeModel,
	PostModel,
	WITH_GUESTBOOK,
	WITH_GUILD_ONLY,
	WITH_PAGE_THREADS,
} from "@hype/db";
import { createdIsoOf } from "@hype/db/lib/created-at";
import { asShown } from "../../lib/staff-buttons";
import { type AuthorSummary, loadAuthors, unknownAuthor } from "./authors";
import {
	contentText,
	loadContentRenderContext,
	renderContentHtml,
} from "./content-text";
import { loadEventHosts } from "./page-threads";
import { reactionsOn } from "./reactions-read";
import { isModerator, type Viewer } from "./viewer";

const { ObjectId } = mongoose.Types;
type ObjectIdT = mongoose.Types.ObjectId;

export interface FeedComment {
	/** People may react to it: the switch of its post (#6345). */
	allowReactions: boolean;
	author: AuthorSummary;
	/**
	 * (#788) Held for the post author's approval: only they and its writer
	 * see it, and its id is the held reply's.
	 */
	awaitingApproval?: boolean;
	/** On an event: written by its host or a co-host, as they are now (#400). */
	byHost: boolean;
	/** Written by the author of the post it is under. */
	byPostAuthor: boolean;
	canDelete: boolean;
	/** The viewer wrote it and may change its text (#908). */
	canEdit: boolean;
	canReport: boolean;
	/** The visible replies right below it (#1416). */
	commentCount: number;
	createdAt: string;
	/** Edited since it was posted: when, with a history to open (#908). */
	editedAt: string | null;
	html: string;
	id: string;
	/** What it answers, at any depth; null: the post itself (#1416). */
	inReplyTo: string | null;
	likeCount: number;
	liked: boolean;
	/** The post's author liked this comment (never set on their own comments). */
	likedByPostAuthor: boolean;
	message: string;
	postId: string;
	/** Its reactions (#6345), the most used first; none while they are off. */
	reactions: ReactionGroup[];
	/** A reply: the top-level comment it sits under; null for a top-level one. */
	replyTo: string | null;
}

export interface CommentLean {
	_id: ObjectIdT;
	authorId: ObjectIdT;
	commentCount?: number;
	createdAt: Date;
	editedAt?: Date | null;
	inReplyToId?: ObjectIdT | null;
	/** Imported from the legacy site (its text may still be raw). */
	legacyCommentId?: unknown;
	legacyTextFixedAt?: Date | null;
	likeCount?: number;
	message?: string;
	postId: ObjectIdT;
	reactionCount?: number | null;
	replyToId?: ObjectIdT | null;
}

/**
 * For each comment: whether the author of the post it is under wrote or liked
 * it, and on an event's page whether a host wrote it (#400). Posts without a
 * player as author (news) have none of these. `reactsOn`: its post takes
 * reactions (#6345).
 */
async function postAuthorMarks(comments: CommentLean[]) {
	const postIds = new Map(comments.map((c) => [String(c.postId), c.postId]));
	const posts = await PostModel.find(
		{ _id: { $in: [...postIds.values()] } },
		"allowReactions authorId pageId pageType",
		{ ...WITH_GUILD_ONLY, ...WITH_GUESTBOOK, ...WITH_PAGE_THREADS }
	).lean();
	const authorOf = new Map<string, string>();
	for (const post of posts) {
		if (post.authorId) {
			authorOf.set(String(post._id), String(post.authorId));
		}
	}
	const [hostsOf, likes] = await Promise.all([
		loadEventHosts(posts),
		authorOf.size > 0
			? PostLikeModel.find({
					postId: { $in: comments.map((c) => c._id) },
					userId: {
						$in: [...new Set(authorOf.values())].map((id) => new ObjectId(id)),
					},
				})
					.select("postId userId")
					.lean()
			: Promise.resolve([]),
	]);
	const liked = new Set(likes.map((l) => `${l.postId}:${l.userId}`));
	const open = new Set(
		posts.filter((p) => p.allowReactions).map((p) => String(p._id))
	);
	const reactsOn = (c: CommentLean) => open.has(String(c.postId));
	const marksOf = (c: CommentLean) => {
		const postAuthor = authorOf.get(String(c.postId));
		const authorId = String(c.authorId);
		const isPostAuthor = postAuthor === authorId;
		const hosts = hostsOf.get(String(c.postId));
		const byHost = hosts?.has(authorId) ?? false;
		return {
			byHost,
			// Whoever gave the event to another host is no longer its author.
			byPostAuthor: isPostAuthor && (byHost || !hosts),
			likedByPostAuthor:
				postAuthor !== undefined &&
				!isPostAuthor &&
				liked.has(`${c._id}:${postAuthor}`),
		};
	};
	return { marksOf, reactsOn };
}

const idOrNull = (id: ObjectIdT | null | undefined) => (id ? String(id) : null);

export async function serializeComments(
	comments: CommentLean[],
	viewer: Viewer | null
): Promise<FeedComment[]> {
	if (comments.length === 0) {
		return [];
	}
	const viewerId = viewer ? new ObjectId(viewer.id) : null;
	const [authors, { marksOf, reactsOn }, liked, text] = await Promise.all([
		loadAuthors(comments.map((c) => c.authorId)),
		postAuthorMarks(comments),
		viewerId
			? PostLikeModel.find({
					postId: { $in: comments.map((c) => c._id) },
					userId: viewerId,
				})
					.select("postId")
					.lean()
			: Promise.resolve([]),
		loadContentRenderContext(comments),
	]);
	const likedSet = new Set(liked.map((l) => String(l.postId)));
	const reactions = await reactionsOn(comments.filter(reactsOn), viewer?.id);
	const moderator = isModerator(asShown(viewer));
	return comments.map((c) => {
		const authorId = String(c.authorId);
		const isOwner = Boolean(viewer && viewer.id === authorId);
		return {
			...marksOf(c),
			allowReactions: reactsOn(c),
			author: authors.get(authorId) ?? unknownAuthor(authorId),
			canDelete: isOwner || moderator,
			canEdit: isOwner,
			canReport: Boolean(viewer) && !isOwner,
			commentCount: c.commentCount ?? 0,
			createdAt: createdIsoOf(c),
			editedAt: c.editedAt ? c.editedAt.toISOString() : null,
			html: renderContentHtml(c, text),
			id: String(c._id),
			inReplyTo: idOrNull(c.inReplyToId ?? c.replyToId),
			likeCount: c.likeCount ?? 0,
			liked: likedSet.has(String(c._id)),
			message: contentText(c),
			postId: String(c.postId),
			reactions: reactions.get(String(c._id)) ?? [],
			replyTo: idOrNull(c.replyToId),
		};
	});
}

/** A reply held for approval, as stored (PendingReplyModel, #788). */
export interface HeldReply {
	_id: ObjectIdT;
	authorId: ObjectIdT;
	authorSteamId?: string | null;
	createdAt: Date;
	inReplyToId?: ObjectIdT | null;
	message: string;
	postId: ObjectIdT;
	replyToId?: ObjectIdT | null;
}

/** Held replies drawn as comments: no likes or reports; the viewer may drop them. */
export async function serializeHeld(
	held: HeldReply[],
	viewer: Viewer | null
): Promise<FeedComment[]> {
	const rows = await serializeComments(
		held.map((h) => ({ ...h, likeCount: 0 })),
		viewer
	);
	return rows.map((c) => ({
		...c,
		allowReactions: false,
		awaitingApproval: true,
		canDelete: true,
		canEdit: false,
		canReport: false,
		liked: false,
		likedByPostAuthor: false,
	}));
}
