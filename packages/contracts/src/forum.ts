/**
 * Forum API contracts (`/api/forum/*`), shared by the server, web and native.
 * The server's forum services return exactly these shapes.
 */
import type { AwardCount } from "./awards";
import type { FlairLoadout } from "./flair-catalog";
import type { NameTags } from "./name-tags";
import type { CursorPage } from "./pagination";
import type { PlayerMarkFields } from "./player-marks";
import type { CommentFold } from "./support";
import type { TitleRef } from "./titles-catalog";

export type ForumBadge = "root" | "admin" | "mod" | "plus";

/** `contributor` and `guild`: the marks beside the name (#766). */
export interface ForumAuthor extends PlayerMarkFields {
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

/** `GET /api/forum/categories/:id`: the category and what is in it now. */
export interface ForumCategoryStats extends ForumCategoryDto {
	/** Replies to its threads, as the threads count them. */
	replies: number;
	/** Threads that carry it, archived ones too, removed ones not. */
	threads: number;
}

export interface ThreadListItem {
	/** Archived (#451): read-only, listed under the Archive tab. */
	archived: boolean;
	author: ForumAuthor;
	/** Its awards (#172), cheapest first; absent without one. */
	awards?: AwardCount[];
	comments: number;
	createdAt: string;
	excerpt: string;
	hasPoll: boolean;
	id: string;
	lastActivityAt: string;
	legacyId: number | null;
	locked: boolean;
	/**
	 * Search only (#1234): the reply that matched when the thread's own title
	 * and text did not. The card links to it in its thread.
	 */
	match?: ForumSearchMatch | null;
	/**
	 * Replies by others since the signed-in viewer last opened the thread
	 * (#1231). Absent when they never opened it, or nothing is new.
	 */
	newReplies?: number;
	pinned: boolean;
	reactions: number;
	/** A reply is marked as the answer (#1238). */
	solved?: boolean;
	tags: CategoryLite[];
	title: string;
	views: number;
}

/** A reply found by forum search, with the text around the words searched. */
export interface ForumSearchMatch {
	author: ForumAuthor;
	commentId: string;
	createdAt: string;
	excerpt: string;
}

/** Forum search order (`sort=`): best match, newest post, most replies. */
export const FORUM_SEARCH_SORTS = ["relevance", "newest", "replies"] as const;
export type ForumSearchSort = (typeof FORUM_SEARCH_SORTS)[number];

/** Order of a thread's replies (`sort=`, #1237); `top` is the most liked. */
export const FORUM_REPLY_SORTS = ["oldest", "newest", "top"] as const;
export type ForumReplySort = (typeof FORUM_REPLY_SORTS)[number];

/**
 * A player's notification level for one thread (#1232). Watching: every
 * reply. Normal: replies to you and mentions only. Muted: nothing at all.
 */
export const FORUM_NOTIFY_LEVELS = ["watching", "normal", "muted"] as const;
export type ForumNotifyLevel = (typeof FORUM_NOTIFY_LEVELS)[number];

/** `PUT /threads/:id/notify-level` and the thread's subscription toggles. */
export interface NotifyLevelResponse {
	level: ForumNotifyLevel;
	/** Same as `level === "watching"` (older clients read this). */
	subscribed: boolean;
}

/** `GET /categories/watching`: the categories the viewer watches (#1232). */
export interface WatchedCategories {
	ids: string[];
}

/** `PUT /categories/:id/watch`: new threads in it notify the viewer. */
export interface CategoryWatchResponse {
	watching: boolean;
}

/** Replies since the viewer's last visit to a thread (#1231). */
export interface ThreadUnread {
	/** Replies by others (replies to comments included). */
	count: number;
	/** The earliest of them; a reply sits under its (older) comment. */
	firstId: string;
}

export const THREAD_FEEDS = [
	"new",
	"recent",
	"trending",
	"top",
	"subscribed",
	"search",
	"solved",
	"archive",
] as const;
export type ThreadFeed = (typeof THREAD_FEEDS)[number];

/** Legacy page size for feeds / Load More. */
export const FEED_PAGE_SIZE = 15;
/** Shortest forum search: "mvm", "afk" and "ff2" are words players look for. */
export const SEARCH_MIN_LENGTH = 3;

/**
 * `GET /threads?feed=&category=&q=&cursor=&limit=` (cursor pagination). The
 * search feed also takes `sort=` (ForumSearchSort) and `from=` / `to=` (ISO
 * dates, `to` exclusive) and finds replies too.
 */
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
	/** In a reaction also a standard emoji, which has no `image` (#6344). */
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
	/**
	 * Of an activity post's poll (#354) while it is open and the viewer has not
	 * voted: the options come without their votes.
	 */
	resultsHidden?: true;
	totalVotes: number;
}

export interface ThreadDetail {
	/** The reply marked as the answer (#1238); null when there is none. */
	answer?: ForumComment | null;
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
		/** False: its author turned reactions off (#6345). Absent: on. */
		allowReactions?: boolean;
		author: ForumAuthor & { posts: number };
		deleted: number;
		editedAt: string | null;
		html: string;
		/** Raw markup ("View Source" / edit form). Empty when deleted. */
		message: string;
	};
	viewer: {
		/** The thread's author or staff: may mark a reply as the answer (#1238). */
		canAnswer?: boolean;
		/** May give it an award (#172): signed in, not the author, still open. */
		canAward?: boolean;
		canComment: boolean;
		canDelete: boolean;
		canEdit: boolean;
		canModerate: boolean;
		/** May react to it and its replies (#6345). Absent: as `canComment`. */
		canReact?: boolean;
		isAuthor: boolean;
		/** This thread's notification level (#1232); absent signed out. */
		notifyLevel?: ForumNotifyLevel;
		signedIn: boolean;
		subscribed: boolean;
		/**
		 * New replies since the last visit (#1231), read before this visit is
		 * saved; null when nothing is new or on a first visit.
		 */
		unread?: ThreadUnread | null;
	};
}

export interface ForumComment {
	author: ForumAuthor & { posts: number };
	/** Written by the thread's author: an Author badge by the name (#529). */
	byThreadAuthor?: boolean;
	canDelete: boolean;
	/** Its author or an admin: may change its text (#908). */
	canEdit?: boolean;
	createdAt: string;
	/** Edited since it was posted: when (#908). */
	editedAt?: string | null;
	/** Folded for this viewer after reports (#201); absent: it shows. */
	fold?: CommentFold;
	html: string;
	id: string;
	/**
	 * The reply this one answers, at any depth (#224). Null or absent: it
	 * answers its top-level comment (`parentId`), as replies before #224 did.
	 */
	inReplyTo?: string | null;
	legacyId: number | null;
	liked: boolean;
	/** The thread's author liked it (never on their own comments). */
	likedByThreadAuthor?: boolean;
	likes: number;
	/** Raw text for the edit form; only sent with `canEdit`. */
	message?: string;
	/** The top-level comment it sits under (null: it is one). */
	parentId: string | null;
	/** Emote reactions on it (#1235). Absent (older servers): none. */
	reactions?: ReactionGroup[];
	/**
	 * Every reply under a top-level comment, oldest first, in one flat list;
	 * `inReplyTo` makes the tree. Empty on replies.
	 */
	replies: ForumComment[];
}

/**
 * One page of top-level comments (each with its replies). `nextCursor` is null
 * on the last page; `total` counts every reply that shows in the thread, at any
 * depth.
 * (Responses before pagination had no `nextCursor`: treat absent as null.)
 */
export interface ForumCommentList {
	items: ForumComment[];
	/**
	 * First page only: the thread's newest reply at any depth, for "Jump to
	 * latest" (#1237). Null: there is none.
	 */
	latestId?: string | null;
	nextCursor?: string | null;
	/**
	 * With `focus` only: the thread's top-level comments, which its pages are
	 * made of. Tells whether the whole list has more than one page.
	 */
	topLevel?: number;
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

/** `PUT /threads/:id/answer` (#1238); null: no reply is the answer now. */
export interface ThreadAnswerResponse {
	answer: ForumComment | null;
}

/** A reaction on a thread or on a reply was set; `reactions`: all there. */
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
