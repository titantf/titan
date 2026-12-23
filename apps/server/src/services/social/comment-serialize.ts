// How comments reach the client: author, marks, likes and rendered text.
// Held replies (#788) use the same shape, flagged awaitingApproval.
import {
	mongoose,
	PostLikeModel,
	PostModel,
	WITH_GUESTBOOK,
	WITH_GUILD_ONLY,
} from "@hype/db";
import { createdIsoOf } from "@hype/db/lib/created-at";
import { asShown } from "../../lib/staff-buttons";
import { type AuthorSummary, loadAuthors, unknownAuthor } from "./authors";
import {
	contentText,
	loadContentRenderContext,
	renderContentHtml,
} from "./content-text";
import { isModerator, type Viewer } from "./viewer";

const { ObjectId } = mongoose.Types;
type ObjectIdT = mongoose.Types.ObjectId;

export interface FeedComment {
	author: AuthorSummary;
	/**
	 * (#788) Held for the post author's approval: only they and its writer
	 * see it, and its id is the held reply's.
	 */
	awaitingApproval?: boolean;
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
	replyToId?: ObjectIdT | null;
}

/**
 * For each comment: who wrote the post it is under, and whether that author
 * liked the comment. Posts without a player as author (news) have neither.
 */
async function postAuthorMarks(comments: CommentLean[]) {
	const postIds = new Map(comments.map((c) => [String(c.postId), c.postId]));
	const posts = await PostModel.find(
		{ _id: { $in: [...postIds.values()] } },
		"authorId",
		{ ...WITH_GUILD_ONLY, ...WITH_GUESTBOOK }
	).lean();
	const authorOf = new Map<string, string>();
	for (const post of posts) {
		if (post.authorId) {
			authorOf.set(String(post._id), String(post.authorId));
		}
	}
	const likes =
		authorOf.size > 0
			? await PostLikeModel.find({
					postId: { $in: comments.map((c) => c._id) },
					userId: {
						$in: [...new Set(authorOf.values())].map((id) => new ObjectId(id)),
					},
				})
					.select("postId userId")
					.lean()
			: [];
	const liked = new Set(likes.map((l) => `${l.postId}:${l.userId}`));
	return (c: CommentLean) => {
		const postAuthor = authorOf.get(String(c.postId));
		const byPostAuthor =
			postAuthor !== undefined && postAuthor === String(c.authorId);
		return {
			byPostAuthor,
			likedByPostAuthor:
				postAuthor !== undefined &&
				!byPostAuthor &&
				liked.has(`${c._id}:${postAuthor}`),
		};
	};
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
	const [authors, marks, liked, text] = await Promise.all([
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
	const moderator = isModerator(asShown(viewer));
	return comments.map((c) => {
		const authorId = String(c.authorId);
		const isOwner = Boolean(viewer && viewer.id === authorId);
		return {
			...marks(c),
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
		awaitingApproval: true,
		canDelete: true,
		canEdit: false,
		canReport: false,
		liked: false,
		likedByPostAuthor: false,
	}));
}
