// Guild posts (issue #688): activity posts written on the guild's page. They
// are rows of social_posts with a `guildId`, so text, likes, comments,
// reports and staff tools are those of every post (services/social). Here is
// what the guild adds:
// - posting: members (`guildCan(rank, "post")`), for the guild only or for
//   everyone; both are in the home feed too, a guild-only one for members
//   alone (services/social/feed);
// - reading: ./post-access; the list leaves guild-only posts out for others;
// - pinning: officers and the owner (`moderate`), one post per guild;
// - removing: officers and the owner, for ranks they may kick (a former
//   member counts as a member); the row is kept, hidden, with who did it, and
//   the guild log gets a line. Authors and staff delete as everywhere else
//   (services/social/removal), staff with a line in the staff log.
import type {
	GuildPostPage,
	GuildPostRights,
} from "@hype/contracts/guild-social";
import {
	canKickRank,
	GUILD_RANK_LABELS,
	type GuildRank,
	guildCan,
} from "@hype/contracts/guilds-limits";
import type { ReplyOptions } from "@hype/contracts/social";
import {
	DELETED,
	GuildMemberModel,
	PostModel,
	WITH_GUILD_ONLY,
} from "@hype/db";
import {
	type CursorQuery,
	cursorFilter,
	cursorPage,
} from "@hype/db/lib/pagination";
import { withTransaction } from "@hype/db/lib/tx";

import type { PollInput } from "../forum/poll-store";
import { blockedIdsOf, notByBlocked } from "../social/block-checks";
import { dropNotices } from "../social/post-notices";
import {
	type CreatePostResult,
	createPost,
	type FeedPost,
	getVisiblePost,
	POST_FIELDS,
	type PostLean,
	serializePosts,
} from "../social/posts";
import type { Viewer } from "../social/viewer";
import type { GuildLean } from "./dto";
import { GuildError, rankTooLow } from "./errors";
import { logGuildEvent } from "./events";
import {
	holdGuild,
	loadGuildByTag,
	type ObjectId,
	oid,
	requireRank,
	type Session,
} from "./guards";
import { guildPostAccess } from "./post-access";

export type GuildFeedPost = FeedPost & GuildPostRights;

type Author = Viewer & { steamId: string };
type Ranks = Map<string, GuildRank>;

const postNotFound = () =>
	new GuildError(404, "GUILD_POST_NOT_FOUND", "That post is gone.");

/** Ranks in the guild of the given players (absent: not a member). */
async function ranksOf(
	guild: Pick<GuildLean, "_id">,
	ids: (string | ObjectId)[],
	session?: Session
): Promise<Ranks> {
	const rows = await GuildMemberModel.find(
		{ guildId: guild._id, userId: { $in: ids.map((id) => oid(id)) } },
		"userId rank",
		session ? { session } : {}
	).lean<{ rank: GuildRank; userId: ObjectId }[]>();
	return new Map(rows.map((r) => [String(r.userId), r.rank]));
}

/** May `mine` take down a post by an author of rank `theirs` (none: left)? */
const mayRemove = (mine: GuildRank | undefined, theirs: GuildRank = "member") =>
	mine !== undefined && guildCan(mine, "moderate") && canKickRank(mine, theirs);

async function withRights(
	guild: GuildLean,
	posts: PostLean[],
	viewer: Viewer | null
): Promise<GuildFeedPost[]> {
	if (posts.length === 0) {
		return [];
	}
	const [items, ranks] = await Promise.all([
		serializePosts(posts, viewer),
		viewer
			? ranksOf(guild, [viewer.id, ...posts.flatMap((p) => p.authorId ?? [])])
			: (new Map() as Ranks),
	]);
	const mine = viewer ? ranks.get(viewer.id) : undefined;
	return items.map((post, i) => {
		const authorId = String(posts[i]?.authorId);
		return {
			...post,
			canPin: mine !== undefined && guildCan(mine, "moderate"),
			canRemove:
				authorId !== viewer?.id && mayRemove(mine, ranks.get(authorId)),
		};
	});
}

/**
 * The home feed (#741): posts of the reader's own guild get the rights they
 * have on the guild page, so officers pin and remove them there too.
 */
export async function withFeedGuildRights(
	posts: PostLean[],
	items: FeedPost[],
	viewer: Viewer | null
): Promise<(FeedPost & Partial<GuildPostRights>)[]> {
	const guildIds = new Set(posts.flatMap((p) => p.guildId ?? []).map(String));
	if (!viewer || guildIds.size === 0) {
		return items;
	}
	const me = await GuildMemberModel.findOne(
		{
			guildId: { $in: [...guildIds].map((id) => oid(id)) },
			userId: oid(viewer.id),
		},
		"guildId rank"
	).lean<{ guildId: ObjectId; rank: GuildRank }>();
	if (!me) {
		return items;
	}
	const ours = posts.filter((p) => String(p.guildId) === String(me.guildId));
	const ranks = await ranksOf(
		{ _id: me.guildId },
		ours.flatMap((p) => p.authorId ?? [])
	);
	return items.map((post, i) => {
		const doc = posts[i];
		if (!doc || String(doc.guildId) !== String(me.guildId)) {
			return post;
		}
		const authorId = String(doc.authorId);
		return {
			...post,
			canPin: guildCan(me.rank, "moderate"),
			canRemove:
				authorId !== viewer.id && mayRemove(me.rank, ranks.get(authorId)),
		};
	});
}

/**
 * GET /:tag/posts: newest first; the first page also carries the pinned post.
 * Posts by players the viewer blocked are left out, as in the feed.
 */
export async function listGuildPosts(
	tag: string,
	viewer: Viewer | null,
	{ cursor, limit }: CursorQuery
): Promise<GuildPostPage<FeedPost>> {
	const guild = await loadGuildByTag(tag);
	const access = await guildPostAccess(
		{ guildId: guild._id, guildOnly: true },
		viewer
	);
	const filter = {
		deleted: DELETED.visible,
		guildId: guild._id,
		...notByBlocked("authorId", await blockedIdsOf(viewer?.id)),
	};
	// Without the option the model leaves guild-only posts out.
	const options = access === "none" ? {} : WITH_GUILD_ONLY;
	const pinned = await PostModel.findOne(
		{ ...filter, guildPinnedAt: { $exists: true } },
		POST_FIELDS,
		options
	)
		.sort("-guildPinnedAt")
		.lean<PostLean>();
	const docs = await PostModel.find(
		{
			$and: [
				filter,
				pinned ? { _id: { $ne: pinned._id } } : {},
				cursorFilter(cursor, "createdAt", -1),
			],
		},
		POST_FIELDS,
		options
	)
		.sort("-createdAt -_id")
		.limit(limit + 1)
		.lean<PostLean[]>();
	const page = cursorPage(docs, limit, (d) => ({ id: d._id, v: d.createdAt }));
	const top = pinned && !cursor ? [pinned] : [];
	const items = await withRights(guild, [...top, ...page.items], viewer);
	return {
		items: items.slice(top.length),
		nextCursor: page.nextCursor,
		pinned: top.length > 0 ? (items[0] ?? null) : null,
		viewer: { canPost: access === "write" },
	};
}

/** POST /:tag/posts: a member writes a post on the guild's page. */
export async function createGuildPost(
	viewer: Author,
	tag: string,
	input: {
		content: string;
		guildOnly: boolean;
		linkCard?: boolean;
		poll?: PollInput | null;
		quotedPostId?: string;
	} & ReplyOptions
): Promise<{ post: GuildFeedPost; reward: CreatePostResult["reward"] }> {
	const guild = await loadGuildByTag(tag);
	await requireRank(guild, viewer.id, "post");
	const { postId, reward } = await createPost(
		viewer,
		input.content,
		{ guildId: guild._id, only: input.guildOnly },
		{
			allowReactions: input.allowReactions,
			approveReplies: input.approveReplies,
			linkCard: input.linkCard,
			poll: input.poll,
			quotedPostId: input.quotedPostId,
			replyAudience: input.replyAudience,
		}
	);
	const doc = await getVisiblePost(postId, viewer);
	const [post] = await withRights(guild, [doc], viewer);
	if (!post) {
		throw new Error("Guild post not serialised");
	}
	return { post, reward };
}

/** A visible post of this guild, guild-only or not (the rank is checked first). */
async function findPost(
	guild: GuildLean,
	postId: string,
	session: Session
): Promise<PostLean> {
	const post = await PostModel.findOne(
		{ _id: oid(postId), deleted: DELETED.visible, guildId: guild._id },
		POST_FIELDS,
		{ session, ...WITH_GUILD_ONLY }
	).lean<PostLean>();
	if (!post) {
		throw postNotFound();
	}
	return post;
}

/** PUT /:tag/posts/:postId/pin: officers and the owner; one pinned post. */
export async function pinGuildPost(
	viewer: Viewer,
	tag: string,
	postId: string,
	pinned: boolean
): Promise<void> {
	await withTransaction(async (session) => {
		const guild = await loadGuildByTag(tag, session);
		await requireRank(guild, viewer.id, "moderate", session);
		const post = await findPost(guild, postId, session);
		if (pinned) {
			await PostModel.updateMany(
				{
					_id: { $ne: post._id },
					guildId: guild._id,
					guildPinnedAt: { $exists: true },
				},
				{ $unset: { guildPinnedAt: 1 } },
				{ session }
			);
			await holdGuild(guild, session);
		}
		await PostModel.updateOne(
			{ _id: post._id },
			pinned
				? { $set: { guildPinnedAt: new Date() } }
				: { $unset: { guildPinnedAt: 1 } },
			{ session }
		);
	});
}

/** DELETE /:tag/posts/:postId: an officer or the owner, someone else's post. */
export async function removeGuildPost(
	viewer: Viewer,
	tag: string,
	postId: string
): Promise<void> {
	await withTransaction(async (session) => {
		const guild = await loadGuildByTag(tag, session);
		const { rank } = await requireRank(guild, viewer.id, "moderate", session);
		const post = await findPost(guild, postId, session);
		const authorId = String(post.authorId);
		const ranks = await ranksOf(guild, [authorId], session);
		if (authorId === viewer.id || !mayRemove(rank, ranks.get(authorId))) {
			throw rankTooLow("remove this post");
		}
		const removed = await PostModel.updateOne(
			{ _id: post._id, deleted: DELETED.visible },
			{
				$set: {
					deleted: DELETED.admin,
					deletedAt: new Date(),
					deletedById: oid(viewer.id),
					deletedReason:
						rank === "owner"
							? `Removed by the ${GUILD_RANK_LABELS.owner}`
							: `Removed by an ${GUILD_RANK_LABELS.officer}`,
				},
				// Off the guild's and the home feed's pins, also once restored (#811).
				$unset: { guildPinnedAt: 1, homePinnedAt: 1, homePinnedById: 1 },
			},
			{ session }
		);
		if (removed.modifiedCount === 0) {
			throw postNotFound();
		}
		await dropNotices({ postId: post._id }, session);
		await logGuildEvent(
			guild._id,
			"post_removed",
			{ byId: viewer.id, userId: authorId },
			session
		);
	});
}
