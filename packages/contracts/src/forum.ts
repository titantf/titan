/**
 * Forum API contracts (`/api/forum/*`), shared by the server, web and native.
 * The server's forum services return exactly these shapes.
 */
import type { FlairLoadout } from "./flair-catalog";
import type { NameTags } from "./name-tags";
import type { CursorPage } from "./pagination";
import type { TitleRef } from "./titles-catalog";

export type ForumBadge = "root" | "admin" | "mod" | "plus";

export interface ForumAuthor {
	avatar: string;
	badge: ForumBadge | null;
	/** True while it is this player's birthday in their own time zone. */
	birthday?: boolean;
	/** Equipped flair ids (`null` when nothing is worn). */
	flair?: FlairLoadout | null;
	id: string;
	name: string;
	nameColor: string;
	steamId: string;
	/** Name tags of the active loadout preset (`null` when none is worn). */
	tags?: NameTags | null;
	/** The title they hold right now (titles-catalog), absent without one. */
	title?: TitleRef | null;
}

export interface CategoryLite {
	color: string;
	id: string;
	name: string;
}

export interface ForumCategoryDto extends CategoryLite {
	description: string;
	icon: string;
	legacyId: number | null;
	priority: number;
}

export interface ThreadListItem {
	author: ForumAuthor;
	comments: number;
	createdAt: string;
	excerpt: string;
	hasPoll: boolean;
	id: string;
	lastActivityAt: string;
	legacyId: number | null;
	locked: boolean;
	pinned: boolean;
	reactions: number;
	tags: CategoryLite[];
	title: string;
	views: number;
}

export const THREAD_FEEDS = [
	"new",
	"recent",
	"trending",
	"top",
	"subscribed",
	"search",
] as const;
export type ThreadFeed = (typeof THREAD_FEEDS)[number];

/** Legacy page size for feeds / Load More. */
export const FEED_PAGE_SIZE = 15;
/** Legacy search: substring match (LIKE '%term%') with at least 5 characters. */
export const SEARCH_MIN_LENGTH = 5;

/** `GET /threads?feed=&category=&q=&cursor=&limit=` (cursor pagination). */
export interface ThreadFeedPage extends CursorPage<ThreadListItem> {
	category: CategoryLite | null;
}

/** `GET /threads/new?after=` (live feed polling). */
export interface NewThreadsResponse {
	items: ThreadListItem[];
	latestId: string | null;
}

export interface RelatedThreads {
	items: ThreadListItem[];
	kind: "tag" | "trending";
	tag: CategoryLite | null;
}

export interface EmoteLite {
	id: string;
	image: string;
	mine: boolean;
	name: string;
}

export interface EmotePicker {
	all: EmoteLite[];
	favourites: EmoteLite[];
	mine: EmoteLite[];
}

export interface ReactionGroup {
	count: number;
	emote: EmoteLite;
	mine: boolean;
	reactors: string[];
}

export interface PollView {
	createdAt: string;
	expired: boolean;
	expiresAt: string | null;
	id: string;
	length: number;
	myVote: string | null;
	options: { id: string; name: string; votes: number }[];
	question: string;
	totalVotes: number;
}

export interface ThreadDetail {
	poll: PollView | null;
	reactions: ReactionGroup[];
	stats: {
		commenters: { author: ForumAuthor; comments: number }[];
		comments: number;
		reactions: number;
		users: number;
		views: number;
	};
	thread: ThreadListItem & {
		author: ForumAuthor & { posts: number };
		deleted: number;
		editedAt: string | null;
		html: string;
		/** Raw markup ("View Source" / edit form). Empty when deleted. */
		message: string;
	};
	viewer: {
		canComment: boolean;
		canDelete: boolean;
		canEdit: boolean;
		canModerate: boolean;
		isAuthor: boolean;
		signedIn: boolean;
		subscribed: boolean;
	};
}

export interface ForumComment {
	author: ForumAuthor & { posts: number };
	canDelete: boolean;
	createdAt: string;
	html: string;
	id: string;
	legacyId: number | null;
	liked: boolean;
	likes: number;
	parentId: string | null;
	replies: ForumComment[];
}

/**
 * One page of top-level comments (each with its replies). `nextCursor` is null
 * on the last page; `total` counts all top-level comments of the thread.
 * (Responses before pagination had no `nextCursor`: treat absent as null.)
 */
export interface ForumCommentList {
	items: ForumComment[];
	nextCursor?: string | null;
	total: number;
}

export type ForumDailyKind = "forumThread" | "forumComment" | "forumReact";

/** Daily forum reward paid with the action (`gems: 0` when on cooldown). */
export interface DailyReward {
	gems: number;
	kind: ForumDailyKind;
}

export interface CreateThreadResponse {
	id: string;
	reward: DailyReward;
}

export interface CreateCommentResponse {
	comment: ForumComment;
	reward: DailyReward;
}

export interface ToggleReactionResponse {
	reacted: boolean;
	reactions: ReactionGroup[];
	reward: DailyReward | null;
}

export interface MentionSuggestion {
	avatar: string;
	name: string;
	steamId: string;
	/** What to insert after "@": username, else legacy numeric id, else SteamID64. */
	token: string;
}
