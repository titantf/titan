// The stored fields of an activity post that the feeds, a post's own page and
// a quoted card read. Kept free of the other social services, so any of them
// can import it. Moved out of ./posts.
import type { mongoose, PostKind } from "@hype/db";

type ObjectIdT = mongoose.Types.ObjectId;

export interface PostLean {
	_id: ObjectIdT;
	allowReactions?: boolean | null;
	approveReplies?: boolean | null;
	authorId?: ObjectIdT | null;
	/** News bot of a kind "news" post (never set with `authorId`). */
	botId?: ObjectIdT | null;
	commentCount?: number;
	createdAt: Date;
	deleted?: number;
	editedAt?: Date | null;
	/** The player whose guestbook it is written in (#1552). */
	guestbookOfId?: ObjectIdT | null;
	guildId?: ObjectIdT | null;
	guildOnly?: boolean | null;
	guildPinnedAt?: Date | null;
	/** The highlight its author paid for lasts until then (#345). */
	highlightedUntil?: Date | null;
	/** Staff took its highlight away; it can't get another one. */
	highlightRemovedAt?: Date | null;
	homePinnedAt?: Date | null;
	kind: PostKind;
	/** Imported from the legacy site (its text may still be raw). */
	legacyId?: unknown;
	legacyTextFixedAt?: Date | null;
	/** The same for a guestbook entry from before it was a post (#1552). */
	legacyWallId?: unknown;
	likeCount?: number;
	/** The author removed the link preview before posting (#237). */
	linkCardOff?: boolean | null;
	message?: string;
	/** Kind "page": the page whose comments the row holds (#1636). */
	pageId?: string | null;
	pageType?: string | null;
	payload?: unknown;
	/** The poll under its text (#354). */
	pollId?: ObjectIdT | null;
	/** The post it quotes (#789). */
	quotedPostId?: ObjectIdT | null;
	refId?: string | null;
	replyAudience?: string | null;
	/** A repost (#789): the post the feeds show for this row. */
	repostOfId?: ObjectIdT | null;
}

export const POST_FIELDS =
	"guestbookOfId guildId guildOnly guildPinnedAt homePinnedAt authorId botId kind message payload refId deleted createdAt editedAt likeCount commentCount legacyId legacyTextFixedAt legacyWallId allowReactions approveReplies reactionCount replyAudience linkCardOff pageId pageType quotedPostId repostOfId highlightedUntil highlightRemovedAt pollId";
