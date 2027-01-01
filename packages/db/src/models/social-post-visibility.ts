// Work package: social. Which rows of `social_posts` a read of PostModel
// leaves out unless it asks for them. Moved out of ./social.
import type { Aggregate, Query, Schema } from "mongoose";

/**
 * Query option of a read that may return guild-only posts. Whoever passes it
 * must check the reader first (services/guilds/post-access), or be a staff or
 * maintenance read.
 */
export const WITH_GUILD_ONLY = { withGuildOnly: true } as const;

/**
 * Query option of a read that may return replies (#1416). A reply is a row of
 * `social_posts` with a `postId`: the feed post its conversation is under.
 * Who may read a reply is up to that post, so check it first.
 */
export const WITH_REPLIES = { withReplies: true } as const;

/**
 * Query option of a read that may return guestbook posts (#1552): posts with
 * a `guestbookOfId`, written on that player's profile. Whoever passes it must
 * check that the reader may see that profile, or be a staff or maintenance
 * read.
 */
export const WITH_GUESTBOOK = { withGuestbook: true } as const;

/**
 * Query option of a read that may return page threads (#1636): the rows that
 * hold the comments of a page that is no post (an event, a map, a coinflip).
 * Who may read one is up to that page (services/guilds/post-access).
 */
export const WITH_PAGE_THREADS = { withPageThreads: true } as const;

/**
 * Query option of a read that may return reposts (#789): rows with a
 * `repostOfId` and no text of their own. Whoever passes it shows the post
 * behind the row, after checking that the reader may open that post.
 */
export const WITH_REPOSTS = { withReposts: true } as const;

const NOT_GUILD_ONLY = { guildOnly: { $ne: true } };
/** `null` also matches a row without the field. */
const NOT_A_REPLY = { postId: null };
const NOT_IN_A_GUESTBOOK = { guestbookOfId: null };
const NOT_A_PAGE_THREAD = { pageType: null };
const NOT_A_REPOST = { repostOfId: null };

interface ReadOptions {
	withGuestbook?: boolean;
	withGuildOnly?: boolean;
	withPageThreads?: boolean;
	withReplies?: boolean;
	withReposts?: boolean;
}

/** What a read with these options leaves out. */
const hiddenBy = (options: ReadOptions): Record<string, unknown>[] => [
	...(options.withGuildOnly === true ? [] : [NOT_GUILD_ONLY]),
	...(options.withReplies === true ? [] : [NOT_A_REPLY]),
	...(options.withGuestbook === true ? [] : [NOT_IN_A_GUESTBOOK]),
	...(options.withPageThreads === true ? [] : [NOT_A_PAGE_THREAD]),
	...(options.withReposts === true ? [] : [NOT_A_REPOST]),
];

/** Puts the clauses in front of a pipeline's own stages. */
function matchFirst(
	pipeline: Aggregate<unknown>,
	clauses: Record<string, unknown>[]
): void {
	if (clauses.length === 0) {
		return;
	}
	const stages = pipeline.pipeline();
	// After a leading $match: a $text match has to stay the first stage.
	const at = stages[0] && "$match" in stages[0] ? 1 : 0;
	stages.splice(at, 0, { $match: Object.assign({}, ...clauses) });
}

function hideRows(this: Query<unknown, unknown>) {
	const hidden = hiddenBy(this.getOptions() as ReadOptions);
	if (hidden.length > 0) {
		this.and(hidden);
	}
}

/**
 * Guild-only posts, replies, guestbook posts, page threads and reposts are
 * left out of every read of the model by default: feeds, profiles, search,
 * RSS, counts, populated refs and pipelines. A new read is safe without
 * knowing about them. Writes are not filtered, so counters, staff removals and
 * account deletion reach every row; pipelines of other models that `$lookup`
 * this collection match on `guildOnly`, `postId`, `guestbookOfId`, `pageType`
 * and `repostOfId` themselves.
 */
export function hideRestrictedPosts(schema: Schema): void {
	for (const op of ["find", "findOne", "countDocuments", "distinct"] as const) {
		schema.pre(op, hideRows);
	}
	schema.pre("aggregate", function hideAggregateRows(this: Aggregate<unknown>) {
		matchFirst(this, hiddenBy(this.options as ReadOptions));
	});
}

/**
 * The guild-only rule alone, for a model whose rows only carry `guildOnly`
 * (giveaways, #6337): every read leaves those rows out unless it passes
 * WITH_GUILD_ONLY. Writes are not filtered.
 */
export function hideGuildOnly(schema: Schema): void {
	for (const op of ["find", "findOne", "countDocuments", "distinct"] as const) {
		schema.pre(op, function hideRow(this: Query<unknown, unknown>) {
			if ((this.getOptions() as ReadOptions).withGuildOnly !== true) {
				this.and([NOT_GUILD_ONLY]);
			}
		});
	}
	schema.pre("aggregate", function hideRow(this: Aggregate<unknown>) {
		if ((this.options as ReadOptions).withGuildOnly !== true) {
			matchFirst(this, [NOT_GUILD_ONLY]);
		}
	});
}

/** Every read of the model sees the rows that match `clause`, and no other. */
function keepOnly(schema: Schema, clause: Record<string, unknown>): void {
	for (const op of ["find", "findOne", "countDocuments", "distinct"] as const) {
		schema.pre(op, function keepRows(this: Query<unknown, unknown>) {
			this.and([clause]);
		});
	}
	schema.pre("aggregate", function keepRows(this: Aggregate<unknown>) {
		matchFirst(this, [clause]);
	});
}

/**
 * The other half (#1416): every read of the model sees replies and never a
 * feed post. Whether a player may read a reply is up to its post.
 */
export const onlyReplies = (schema: Schema): void =>
	keepOnly(schema, { postId: { $ne: null } });

/**
 * The guestbook posts (#1552) and nothing else. Whether a player may read one
 * is up to the profile it is written on.
 */
export const onlyGuestbook = (schema: Schema): void =>
	keepOnly(schema, { guestbookOfId: { $ne: null } });
