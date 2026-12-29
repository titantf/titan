// Which posts a feed scope may show one viewer: visible ones, minus the news
// they hid, guild-only posts for the guild's members alone. A player's own
// timeline has what they wrote in guestbooks too (#1552), the feeds do not.
// A repost (#789) counts twice: the row shows by who reposted, and the post
// behind it by the same rules as every other post (`originals`).
import {
	FEED_RARITIES,
	type FeedChoice,
	FILTER_KINDS,
	NO_FILTER,
	RARITY_KINDS,
	rarityLabel,
} from "@hype/contracts/feed-kinds";
import type { FeedScope } from "@hype/contracts/news";
import {
	DELETED,
	GuestbookPostModel,
	GuildMemberModel,
	mongoose,
	WITH_GUESTBOOK,
	WITH_GUILD_ONLY,
	WITH_REPOSTS,
} from "@hype/db";
import { closedGuestbooks } from "../guilds/post-access";
import { blockedIdsOf } from "./block-checks";
import { followingFeedAuthors } from "./follow-lists";
import { GUILD_NEWS_KINDS } from "./moment-posts";
import { loadNewsPrefs, newsFeedFilter } from "./news/prefs";
import { displayablePostFilter } from "./post-visibility";
import type { Viewer } from "./viewer";

const { ObjectId } = mongoose.Types;

type ObjectIdT = mongoose.Types.ObjectId;

/** A filter no post matches (the Following feed of a signed-out viewer). */
const NOTHING = { _id: { $exists: false } };

/** Reposts among the rows: a row without text that shows another post. */
const A_REPOST = { repostOfId: { $ne: null } };

/** How many guildmates' reposts the feed of a guild looks at. */
const REPOSTING_GUILDMATES_MAX = 500;

/** One read of posts that already asks whether the viewer may see them. */
export interface PostRead {
	filter: Record<string, unknown>;
	/**
	 * WITH_GUILD_ONLY when the filter keeps others' guild-only posts out,
	 * WITH_GUESTBOOK when it keeps out the guestbooks the viewer can't read,
	 * WITH_REPOSTS when it names whose reposts to show.
	 */
	options: Record<string, unknown>;
}

export interface FeedFilter extends PostRead {
	/** The posts behind the reposts, for this viewer (./feed-reposts). */
	originals: PostRead;
}

const NO_POSTS: FeedFilter = {
	filter: NOTHING,
	options: {},
	originals: { filter: NOTHING, options: {} },
};

/** The guilds the viewer is a member of right now (one at most today). */
export async function guildsOf(viewer: Viewer | null): Promise<ObjectIdT[]> {
	if (!viewer) {
		return [];
	}
	const rows = await GuildMemberModel.find(
		{ userId: new ObjectId(viewer.id) },
		"guildId"
	).lean<{ guildId: ObjectIdT }[]>();
	return rows.map((row) => row.guildId);
}

/**
 * Guild posts in the feed (#741). A guild-only post shows to the members its
 * guild has right now and to nobody else, staff included (they read them on
 * the guild page). `ownGuild` (the Guild scope, the filter's My Guild) is the
 * viewer's guild alone: its posts and the posts about its founding, who
 * joined and who leads it.
 */
function guildClauses(
	ownGuild: boolean,
	guilds: ObjectIdT[],
	/** What else the viewer's guild shows: its members' reposts. */
	also: Record<string, unknown>[] = []
): Record<string, unknown>[] {
	if (guilds.length === 0) {
		return [];
	}
	const mine = { guildId: { $in: guilds } };
	const clauses: Record<string, unknown>[] = [
		{ $or: [{ guildOnly: { $ne: true } }, mine] },
	];
	if (ownGuild) {
		const news = {
			kind: { $in: [...GUILD_NEWS_KINDS] },
			refId: { $in: guilds.map(String) },
		};
		clauses.push({ $or: [mine, news, ...also] });
	}
	return clauses;
}

/** Whose reposts a feed shows (#789). */
type RepostsBy =
	/** Nobody's: Trending and News rank and list posts, a guest follows nobody. */
	| "none"
	/** The feed is one author's or the Following authors' already. */
	| "authors"
	/** The members of the viewer's guild. */
	| "guild"
	/** The players the viewer follows, and their own. */
	| "following";

function repostsBy(
	q: { authorId?: string; scope: FeedScope },
	{ following, ownGuild }: { following: boolean; ownGuild: boolean },
	viewer: Viewer | null
): RepostsBy {
	if (q.authorId) {
		return "authors";
	}
	if (!viewer || q.scope === "trending" || q.scope === "news") {
		return "none";
	}
	if (ownGuild) {
		return "guild";
	}
	return following ? "authors" : "following";
}

/** The players whose reposts are added to the feed, for "guild" and "following". */
async function repostersOf(
	by: RepostsBy,
	guilds: ObjectIdT[],
	viewer: Viewer | null
): Promise<ObjectIdT[]> {
	if (by === "guild") {
		const members = await GuildMemberModel.find(
			{ guildId: { $in: guilds } },
			"userId"
		)
			.limit(REPOSTING_GUILDMATES_MAX)
			.lean<{ userId: ObjectIdT }[]>();
		return members.map((member) => member.userId);
	}
	return by === "following" && viewer ? followingFeedAuthors(viewer) : [];
}

/**
 * The kinds and the rarity a player filters by (#1707). A post of a kind
 * without a switch always shows. The list the database reads is the shorter
 * one: `{ kind, deleted, createdAt }` serves a few kinds, `{ deleted,
 * createdAt }` the rest.
 */
export function kindClauses({
	off,
	rarity,
}: Pick<FeedChoice, "off" | "rarity">): Record<string, unknown>[] {
	const hidden = new Set<string>(off);
	const on = FILTER_KINDS.filter((kind) => !hidden.has(kind));
	const clauses: Record<string, unknown>[] = [];
	if (off.length > 0) {
		clauses.push({
			kind: on.length < off.length ? { $in: on } : { $nin: [...off] },
		});
	}
	if (rarity) {
		const enough = FEED_RARITIES.slice(FEED_RARITIES.indexOf(rarity));
		clauses.push({
			$or: [
				{ kind: { $nin: [...RARITY_KINDS] } },
				{ "payload.items.quality": { $in: enough.map(rarityLabel) } },
			],
		});
	}
	return clauses;
}

/** A repost has no kind of its own: the post behind it is filtered instead. */
const kindsOrRepost = (choice: FeedChoice): Record<string, unknown>[] => {
	const kinds = kindClauses(choice);
	return kinds.length > 0 ? [{ $or: [A_REPOST, { $and: kinds }] }] : [];
};

/** The private guestbooks a player wrote in that the viewer may not read. */
async function closedGuestbooksOf(
	authorId: ObjectIdT,
	viewer: Viewer | null
): Promise<ObjectIdT[]> {
	const owners = await GuestbookPostModel.distinct("guestbookOfId", {
		authorId,
		deleted: DELETED.visible,
	});
	return closedGuestbooks(owners as ObjectIdT[], viewer);
}

const noneOf = (field: string, ids: ObjectIdT[]): Record<string, unknown>[] =>
	ids.length > 0 ? [{ [field]: { $nin: ids } }] : [];

/** The clauses under $and, or nothing at all without any. */
const allOf = (clauses: Record<string, unknown>[]) =>
	clauses.length > 0 ? { $and: clauses } : {};

/** Which rows of the feed may be a repost, and what the kinds leave out. */
function repostClauses(
	by: RepostsBy,
	theirReposts: Record<string, unknown>,
	choice: FeedChoice
): Record<string, unknown>[] {
	if (by === "none") {
		return kindClauses(choice);
	}
	return by === "following"
		? [...kindsOrRepost(choice), { $or: [{ repostOfId: null }, theirReposts] }]
		: kindsOrRepost(choice);
}

/** Whose posts are asked for: the scope's, or the filter's. */
function whose(scope: FeedScope, { from }: FeedChoice) {
	return {
		following: scope === "following" || from === "following",
		ownGuild: scope === "guild" || from === "guild",
	};
}

/**
 * Visible posts of the scope, minus what the viewer hid (news choices) and
 * what the feed's filter leaves out (`choice`; a profile timeline has none).
 */
export async function feedFilter(
	q: {
		authorId?: string;
		choice?: FeedChoice;
		/**
		 * The guestbooks to leave out of a profile timeline. Left out itself, the
		 * private ones among all the player wrote in are looked up.
		 */
		closed?: ObjectIdT[];
		scope?: FeedScope;
	},
	viewer: Viewer | null
): Promise<FeedFilter> {
	const scope = q.scope ?? "all";
	const choice = q.authorId ? NO_FILTER : (q.choice ?? NO_FILTER);
	const { following, ownGuild } = whose(scope, choice);
	if ((following || ownGuild) && !viewer) {
		return NO_POSTS;
	}
	const author = q.authorId ? new ObjectId(q.authorId) : null;
	const [prefs, authors, guilds, blocked, closed] = await Promise.all([
		loadNewsPrefs(viewer?.id ?? null),
		// A profile timeline (`authorId`) is one author whatever the scope.
		following && viewer && !q.authorId ? followingFeedAuthors(viewer) : null,
		guildsOf(viewer),
		// Also on a profile timeline: a blocked player's posts are hidden there
		// until the viewer unblocks them (#1313).
		blockedIdsOf(viewer?.id),
		q.closed ?? (author ? closedGuestbooksOf(author, viewer) : []),
	]);
	if (ownGuild && guilds.length === 0) {
		return NO_POSTS;
	}
	const by = repostsBy(
		{ authorId: q.authorId, scope },
		{ following, ownGuild },
		viewer
	);
	const reposters = await repostersOf(by, guilds, viewer);
	const theirReposts = { ...A_REPOST, authorId: { $in: reposters } };
	const readable = {
		deleted: DELETED.visible,
		...displayablePostFilter(),
		...newsFeedFilter(scope, prefs),
	};
	// Without guilds the model leaves every guild-only post out by itself.
	const guildOnly = guilds.length > 0 ? WITH_GUILD_ONLY : {};
	// Under $and: the cursor and `after` reads bring an $or of their own, and
	// `authorId` may be taken by the Following authors.
	const and = [
		...guildClauses(ownGuild, guilds, by === "guild" ? [theirReposts] : []),
		...noneOf("authorId", blocked),
		...noneOf("guestbookOfId", closed),
		...repostClauses(by, theirReposts, choice),
	];
	const andOriginals = [
		...guildClauses(false, guilds),
		...noneOf("authorId", blocked),
		...kindClauses(choice),
	];
	return {
		filter: {
			...readable,
			...(authors ? { authorId: { $in: authors } } : {}),
			...(author ? { authorId: author } : {}),
			...allOf(and),
		},
		options: {
			...guildOnly,
			...(author ? WITH_GUESTBOOK : {}),
			...(by === "none" ? {} : WITH_REPOSTS),
		},
		originals: {
			filter: { ...readable, ...allOf(andOriginals) },
			options: guildOnly,
		},
	};
}
