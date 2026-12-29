// Staff pins on the home feed (#811). Staff (mod and up) pin any activity
// post that everyone may read; the pinned posts lead the first page of the
// home feed's For You, Trending and Recent tabs, for every reader signed in
// or not, newest pin first, above the usual order; only a player who blocked
// the author (#4315), muted its news bot or hides all news does not see the
// pin. The guild page keeps its own pin (one post per guild, set by officers:
// ../guilds/posts.ts); a post says which of the two it has (`homePinned`,
// `guild.pinned`). Every pin and unpin writes a line in the staff log.
// Deleting a post unpins it (./removal.ts).
import { type FeedChoice, NO_FILTER } from "@hype/contracts/feed-kinds";
import type { FeedScope } from "@hype/contracts/news";
import { DELETED, mongoose, PostModel, WITH_GUILD_ONLY } from "@hype/db";
import { withTransaction } from "@hype/db/lib/tx";

import { logStaffAction, type StaffActor } from "../admin/logs";
import { withFeedGuildRights } from "../guilds/posts";
import { blockedIdsOf, notByBlocked } from "./block-checks";
import { SocialError, socialNotFound } from "./errors";
import { kindClauses } from "./feed-filter";
import { isObjectIdString } from "./ids";
import { loadNewsPrefs, newsFeedFilter } from "./news/prefs";
import { displayablePostFilter, isDisplayablePost } from "./post-visibility";
import {
	type FeedPost,
	POST_FIELDS,
	type PostLean,
	serializePosts,
} from "./posts";
import { authorLabel } from "./removal";
import type { Viewer } from "./viewer";

const { ObjectId } = mongoose.Types;

/** Pinned at once at most, so the home feed stays a feed. */
export const HOME_PIN_LIMIT = 5;

/** The tabs that show the pins: For You, Trending, and Recent unnarrowed. */
const PINNED_SCOPES: ReadonlySet<FeedScope> = new Set([
	"all",
	"foryou",
	"trending",
]);

/**
 * The first page of one of those tabs (never a profile's timeline), read for
 * everyone's posts: a filter on whose posts leaves the pins out.
 */
export const showsHomePins = (q: {
	authorId?: string;
	choice?: FeedChoice;
	cursor?: string;
	scope?: FeedScope;
}): boolean =>
	!(q.authorId || q.cursor) &&
	(q.choice ?? NO_FILTER).from === "everyone" &&
	PINNED_SCOPES.has(q.scope ?? "all");

const pinnedFilter = () => ({
	deleted: DELETED.visible,
	homePinnedAt: { $exists: true },
	...displayablePostFilter(),
});

/**
 * The pinned posts as `viewer` sees them, newest pin first, of the kinds the
 * filter shows (#1707).
 */
export async function listHomePins(
	viewer: Viewer | null,
	choice: FeedChoice = NO_FILTER
): Promise<FeedPost[]> {
	const [blocked, prefs] = await Promise.all([
		blockedIdsOf(viewer?.id),
		loadNewsPrefs(viewer?.id ?? null),
	]);
	const docs = await PostModel.find(
		{
			...pinnedFilter(),
			...notByBlocked("authorId", blocked),
			$and: [newsFeedFilter("all", prefs), ...kindClauses(choice)],
		},
		POST_FIELDS
	)
		.sort("-homePinnedAt -_id")
		.limit(HOME_PIN_LIMIT)
		.lean<PostLean[]>();
	return withFeedGuildRights(docs, await serializePosts(docs, viewer), viewer);
}

type PinTarget = PostLean & { authorSteamId?: string | null };

async function loadTarget(postId: string): Promise<PinTarget> {
	const post = isObjectIdString(postId)
		? await PostModel.findOne(
				{ _id: postId, deleted: DELETED.visible },
				`${POST_FIELDS} authorSteamId`,
				WITH_GUILD_ONLY
			).lean<PinTarget>()
		: null;
	if (!(post && isDisplayablePost(post))) {
		throw socialNotFound("Post not found");
	}
	if (post.guildOnly) {
		throw new SocialError(
			409,
			"GUILD_ONLY",
			"This post is for its guild's members only, so it can't be pinned to home."
		);
	}
	return post;
}

/**
 * PUT /api/social/staff/posts/:id/pin { pinned }. Pinning a pinned post (or
 * unpinning one that is not) changes nothing and keeps its pin time.
 */
export async function setHomePin(
	actor: StaffActor,
	postId: string,
	pinned: boolean
): Promise<{ pinned: boolean }> {
	const post = await loadTarget(postId);
	if (Boolean(post.homePinnedAt) === pinned) {
		return { pinned };
	}
	const id = String(post._id);
	await withTransaction(async (session) => {
		if (pinned) {
			const count = await PostModel.countDocuments(pinnedFilter())
				.session(session)
				.exec();
			if (count >= HOME_PIN_LIMIT) {
				throw new SocialError(
					409,
					"PIN_LIMIT",
					`Up to ${HOME_PIN_LIMIT} posts can be pinned to home. Unpin one first.`
				);
			}
		}
		const res = await PostModel.updateOne(
			{
				_id: post._id,
				deleted: DELETED.visible,
				homePinnedAt: { $exists: !pinned },
			},
			pinned
				? {
						$set: {
							homePinnedAt: new Date(),
							homePinnedById: new ObjectId(String(actor.id)),
						},
					}
				: { $unset: { homePinnedAt: 1, homePinnedById: 1 } },
			{ session }
		);
		if (res.modifiedCount === 1) {
			const by = authorLabel(post.authorSteamId, post.authorId);
			await logStaffAction(
				actor,
				pinned
					? `pinned feed post ${id} by ${by} to the home feed`
					: `unpinned feed post ${id} by ${by} from the home feed`,
				{ session }
			);
		}
	});
	return { pinned };
}
