// Response shapes of the social API (apps/server/src/routes/social/*).
import type { AdminBadge } from "@hype/contracts/admin-xp";
import type { AwardCount } from "@hype/contracts/awards";
import type { FeaturedItem } from "@hype/contracts/featured-items";
import type { FlairLoadout } from "@hype/contracts/flair-catalog";
import type { PollView } from "@hype/contracts/forum";
import type { PostGuild } from "@hype/contracts/guild-social";
import type { GuildTagRef } from "@hype/contracts/guilds";
import type { ContributorRepo } from "@hype/contracts/linked-accounts";
import type { PlayerMarkFields } from "@hype/contracts/player-marks";
import type { PlayerRegion } from "@hype/contracts/player-regions";
import type { PlusTierId } from "@hype/contracts/plus-tiers";
import type { Reactable } from "@hype/contracts/reactions";
import type {
	PostShares,
	ReplyAudience,
	ReplyRules,
	RepostedBy,
} from "@hype/contracts/social";
import type { CommentFold } from "@hype/contracts/support";
import type { TitleRef } from "@hype/contracts/titles-catalog";
import type { UpdateCard } from "@hype/contracts/updates";
import type { ProfileBirthday } from "@/components/birthday/birthday";
import type { NameTags } from "@/components/name-tags/types";
import type { ItemCardProps, Tf2TileProps } from "@/lib/item-slots";

import type { NewsItem } from "./news/types";
import type { PostAttachment } from "./post-attachment";

export type Role = "user" | "mod" | "admin" | "root";

export interface Badge {
	kind: "root" | "admin" | "mod" | "plus";
	label: string;
}

/** `contributor` and `guild`: the marks beside the name (#766). */
export interface AuthorSummary extends PlayerMarkFields {
	avatar: string;
	badge: Badge | null;
	/** True while it is this player's birthday in their own time zone. */
	birthday?: boolean;
	/** Equipped flair ids, null when nothing is worn. */
	flair?: FlairLoadout | null;
	id: string;
	legacyId: number | string | null;
	level: number;
	name: string;
	nameColor: string;
	plus: boolean;
	/** Rebirths so far, for the badge window (#1916). Absent without one. */
	rebirths?: number;
	role: Role;
	steamId: string;
	/** Name tags of the current preset (front and back), when the server sends them. */
	tags?: NameTags | null;
	/** The title they wear (#945), absent without one. */
	title?: TitleRef | null;
	username: string | null;
}

export type SystemIcon =
	| "users"
	| "raid"
	| "bomb"
	| "unlock"
	| "explode"
	| "key"
	| "ticket"
	| "newspaper"
	| "list"
	| "gift"
	| "heart"
	| "box"
	| "plus"
	| "donate"
	| "fist"
	| "check"
	| "trophy";

/** One thing of a trade: an item of titan, a TF2 item, or words (#1369). */
export interface TradeThing extends Omit<Partial<Tf2TileProps>, "label"> {
	item?: ItemCardProps;
	name: string;
}

export interface TradeSide {
	list: TradeThing[];
	/** Things that are not in the list. */
	more: number;
}

/** A trade a player posted; both sides are empty when it is gone. */
export interface PostTrade {
	closed: boolean;
	has: TradeSide;
	href: string;
	id: string;
	wants: TradeSide;
}

export interface SystemEvent {
	banner?: string;
	href: string;
	icon: SystemIcon;
	/** The items it is about, and how many more there are (#840). */
	items?: { list: ItemCardProps[]; more: number };
	subtitle: string;
	title: string;
	/** The trades of a "posted a trade" post, as cards (#1369). */
	trades?: PostTrade[];
}

export interface FeedPost extends Partial<PostShares<FeedPost> & Reactable> {
	/** Replies wait for the author's approval (#788). */
	approveReplies?: boolean;
	/** Attached photos in the author's order; absent: none (no upload yet). */
	attachments?: PostAttachment[];
	author: AuthorSummary | null;
	/** Awards players gave it, cheapest first, and may the viewer (#172)? */
	awards?: AwardCount[];
	canAward?: boolean;
	canDelete: boolean;
	canEdit: boolean;
	/** The viewer wrote it and may highlight it for gems now (#345). */
	canHighlight?: boolean;
	canModerate: boolean;
	/** The viewer may reply to and quote it (its reply setting, #788). */
	canReply?: boolean;
	canReport: boolean;
	commentCount: number;
	createdAt: string;
	deleted: number;
	editedAt: string | null;
	event: SystemEvent | null;
	/** Folded for this viewer after reports (#201); guestbook posts only. */
	fold?: CommentFold;
	/** The player whose guestbook it is written in (#1552). */
	guestbook?: Pick<AuthorSummary, "name" | "steamId"> | null;
	/** Written on a guild's page; `only`: for its members alone. */
	guild?: PostGuild | null;
	/** When its highlight ends (#345); null or absent: it has none. */
	highlightedUntil?: string | null;
	/** Pinned to the top of the home feed by staff (#811). */
	homePinned?: boolean;
	html: string;
	id: string;
	kind: string;
	likeCount: number;
	liked: boolean;
	/** The link with a preview card under the text (#237), null without one. */
	linkCard?: string | null;
	message: string;
	/** A news bot's item (kind "news"), else null. */
	news: NewsItem | null;
	/** The page whose comments it holds (#1636), such as a map's. */
	page?: { href: string; title: string } | null;
	/** Its poll (#354), without the votes while they are not the viewer's to see. */
	poll?: PollView | null;
	/** Who may reply to and quote it (#788). */
	replyAudience?: ReplyAudience;
	/** It is in the list because this player reposted it (#789). */
	repost?: RepostedBy<AuthorSummary>;
	subscribed: boolean;
}

export interface FeedComment extends Partial<Reactable> {
	author: AuthorSummary;
	/** Held for the post author's approval (#788): only they and its writer see
	 * it, and its id is the held reply's, not a comment's. */
	awaitingApproval?: boolean;
	/** On an event: written by its host or a co-host (#400). */
	byHost?: boolean;
	/** Written by the author of the post it is under. */
	byPostAuthor: boolean;
	canDelete: boolean;
	/** The viewer wrote it and may change its text (#908). */
	canEdit?: boolean;
	canReport: boolean;
	/** Replies right under it (#1416). */
	commentCount?: number;
	createdAt: string;
	/** When it was last edited; the label opens the history (#908). */
	editedAt?: string | null;
	/** Folded for this viewer after reports (#201); absent: it shows. */
	fold?: CommentFold;
	html: string;
	id: string;
	/** What it answers, at any depth; null: the post itself (#1416). */
	inReplyTo?: string | null;
	likeCount: number;
	liked: boolean;
	/** The post's author liked this comment (never set on their own comments). */
	likedByPostAuthor: boolean;
	message: string;
	postId: string;
	/** A reply: the top-level comment it sits under (unset: top level). */
	replyTo?: string | null;
}

/** A comment on its own page (GET /api/social/comments/:id, #1416). */
export interface ReplyThread {
	/** What it answers, from the top-level comment down. No `comment`: removed. */
	ancestors: { comment?: FeedComment; id: string }[];
	comment: FeedComment;
	following: string[];
	/** Where the older replies go on; null: they are all here (#4471). */
	nextCursor: string | null;
	post: FeedPost;
	/** The newest below it, at any depth, oldest first; held ones last. */
	replies: FeedComment[];
	rules: ReplyRules;
}

export interface DailyReward {
	gems: number;
	streak?: number;
	task: "post" | "like" | "comment";
}

export interface ThreadCard {
	author: AuthorSummary;
	commentCount: number;
	createdAt: string;
	excerpt: string;
	id: string;
	lastActivityAt: string;
	locked: boolean;
	pinned: boolean;
	poll: boolean;
	tags: { color: string; id: string; name: string }[];
	title: string;
	viewCount: number;
}

export interface FeedPage {
	items: FeedPost[];
	nextCursor: string | null;
	/**
	 * Posts staff pinned to home, newest pin first: on the first page of For
	 * You, Trending and Recent (#811). They may be in `items` too.
	 */
	pinned?: FeedPost[];
	/** Forum threads created in this page's time window (main feed only). */
	threads?: ThreadCard[];
}

export interface CasinoStats {
	coinflipLosses: number;
	coinflipTotal: number;
	coinflipWinRate: number;
	coinflipWins: number;
	jackpotWins: number;
	lotteriesWon: number;
	safesOpened: number;
}

export interface PostDetailResponse {
	/** As whom the viewer reads its Insights (#1528): staff is mods and up. */
	insights: "author" | "staff" | null;
	post: FeedPost;
}

export interface BlogCard {
	banner: string;
	id: string;
	pinned: boolean;
	publishedAt: string;
	/** Searches only: the text around the match when the title does not show it. */
	snippet?: string;
	title: string;
	visible: boolean;
}

export interface BlogDetail extends BlogCard {
	author: AuthorSummary | null;
	content: string;
	description: string;
	feedPostId: string | null;
	html: string;
	likeCount: number;
	liked: boolean;
	patch: { banner: string; number: string; visible: boolean } | null;
	previous: { id: string; title: string } | null;
	readingTime: string;
	viewCount: number;
}

export interface PatchCard {
	banner: string;
	id: string;
	number: string;
	pinned: boolean;
	publishedAt: string;
	/** Searches only: the text around the match when the title does not show it. */
	snippet?: string;
	title: string;
	visible: boolean;
}

export interface PatchDetail extends PatchCard {
	author: AuthorSummary | null;
	blog: { banner: string; id: string; title: string; visible: boolean } | null;
	content: string;
	description: string;
	feedPostId: string | null;
	html: string;
	likeCount: number;
	liked: boolean;
	next: { number: string; title: string } | null;
	previous: { number: string; title: string } | null;
	viewCount: number;
}

export interface ListResponse<T> {
	canEdit: boolean;
	drafts: T[];
	published: T[];
}

export interface HomePanel {
	news: { blogs: BlogCard[]; updates: UpdateCard[] };
	online: { total: number; users: AuthorSummary[] };
	stats: Record<"day" | "week" | "month", { loggedIn: number; new: number }>;
}

export interface ItemCard {
	id: string;
	image: string;
	name: string;
	quality: string;
	type: string;
}

export type Presence =
	| {
			/** AFK in the game right now (#200). Absent when not. */
			away?: boolean;
			country: string;
			server: string;
			serverIp: string;
			state: "playing";
	  }
	| { state: "online"; lastSeenWebAt: string; serverIp: string }
	| {
			state: "offline";
			lastSeenWebAt: string | null;
			lastSeenGameAt: string | null;
			serverIp: string;
	  };

export interface ActivityCounts {
	commentLiked: number;
	commentLikes: number;
	comments: number;
	forumCommentLiked: number;
	forumCommentLikes: number;
	forumComments: number;
	forumThreadReactions: number;
	postLiked: number;
	postLikes: number;
	posts: number;
	score: number;
	subscribed: number;
	threads: number;
	threadsReacted: number;
	threadsSubscribed: number;
}

export interface ProfileLinks {
	discord: { username: string } | null;
	github: { login: string; url: string } | null;
}

/**
 * Birthday fields (components/birthday/birthday.ts). Optional: the profile
 * API adds them with the birthday system, and the UI stays hidden until then.
 */
export interface ProfileView extends ProfileBirthday {
	activity: ActivityCounts;
	/** Staff rank, level and XP total from admin XP (#1164, #1203); null for players. */
	adminBadge?: AdminBadge | null;
	background: string;
	badgeShowcase: FeaturedItem | null;
	bio: { html: string; markdown: string };
	canComment: boolean;
	canEdit: boolean;
	casino: CasinoStats;
	/** What the Contractor coin reads; optional for older API answers. */
	contractorCoin?: { contracts: number; tier: number };
	/** Contributor badge (commits to titantf on GitHub), null when not one. */
	contributor?: { repos: ContributorRepo[] } | null;
	/** Display name ("Singapore"), '' when unknown. */
	country: string;
	/** ISO2 code for the flag, null when unknown. */
	countryCode: string | null;
	customUrl: string | null;
	enlisted: { at: string | null; generation: 1 | 2 | 3 };
	/** The header's badges the player picked, in order; empty: automatic. */
	featuredBadges?: string[];
	featuredItems: FeaturedItem[];
	/** Guild tag chip; optional so older API answers still type-check. */
	guild?: GuildTagRef | null;
	isOwner: boolean;
	isPrivate: boolean;
	/** Linked accounts the owner shows on the profile. No account ids. */
	links?: ProfileLinks;
	/** Titan+ loyalty crest (#534); optional so older API answers type-check. */
	plusTier?: PlusTierId | null;
	presence: Presence;
	ranking: {
		/** `code` is null for a legacy country name the site's list does not have. */
		country: {
			code: string | null;
			name: string;
			rank: number;
			total: number;
		} | null;
		overall: { rank: number; total: number };
		/** Rank inside the player's region (the region of their country). */
		region: {
			id: PlayerRegion;
			name: string;
			rank: number;
			total: number;
		} | null;
	};
	/** The player's order of the left column's sections; empty: the default. */
	sectionOrder?: string[];
	stats: {
		/** Contracts completed: finished contract runs plus the legacy quests (#1331). */
		contractsCompleted: number;
		credits: number;
		deaths: number;
		dodgeball: {
			s1: { rating: number; topSpeed: number };
			s2: { rating: number; seasonHigh: number; topSpeed: number };
		};
		events: {
			killingCamp: number;
			summerChallenge: number;
			tourOfDestruction: number;
		};
		gems: number;
		/** Hours played (legacy mostactive), null when never tracked. */
		hoursPlayed: number | null;
		kdr: number;
		kills: number;
		/** Level since the last rebirth, the one every name shows. */
		level: number;
		/** Level of all XP ever earned. Never drops. */
		lifetimeLevel: number;
		/** Deprecated (#1331): the legacy quests alone; show contractsCompleted. */
		questsCompleted: number;
		rebirths?: number;
		robotAssists: number;
		robotDeaths: number;
		robotKills: number;
		roundsWon: number;
		xp: number;
	};
	statusText: string;
	user: AuthorSummary;
	viewable?: true;
	/** Everybody may see the wishlist; optional so older API answers type-check. */
	wishlistOpen?: boolean;
}

export interface PrivateProfile {
	isPrivate: true;
	user: AuthorSummary;
	viewable: false;
}

export interface ProfileDirectory {
	items: (AuthorSummary & {
		country: string;
		countryCode: string | null;
		online: boolean;
	})[];
	limit: number;
	page: number;
	pages: number;
	total: number;
}

export type {
	ActivityDay,
	AnalysisBucket,
	AnalysisRange,
	AnalysisServer,
	Playtime,
	ProfileActivity,
	ProfileAnalysis,
	ProfileSession,
	ViewResponse,
} from "@hype/contracts/social";
