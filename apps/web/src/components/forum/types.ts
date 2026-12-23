// Response shapes of /api/forum/* live in @hype/contracts/forum (shared with
// the server and native); this file adds web-only labels and helpers.
import type { DailyReward, ThreadFeed } from "@hype/contracts/forum";

export type {
	CategoryLite,
	CreateCommentResponse,
	CreateThreadResponse,
	DailyReward,
	EmoteLite,
	EmotePicker,
	ForumAuthor,
	ForumBadge,
	ForumCategoryDto as Category,
	ForumComment as CommentItem,
	ForumCommentList,
	MentionSuggestion,
	NewThreadsResponse,
	PollView,
	ReactionGroup,
	RelatedThreads,
	ThreadDetail,
	ThreadFeed,
	ThreadFeedPage as FeedPage,
	ThreadListItem,
	ToggleReactionResponse,
} from "@hype/contracts/forum";
export {
	FEED_PAGE_SIZE,
	SEARCH_MIN_LENGTH,
	THREAD_FEEDS,
} from "@hype/contracts/forum";

/** Legacy poll durations (seconds → label). 0 = forever. */
export const POLL_DURATION_OPTIONS: { label: string; value: number }[] = [
	{ label: "Forever", value: 0 },
	{ label: "1 minute", value: 60 },
	{ label: "2 minutes", value: 120 },
	{ label: "5 minutes", value: 300 },
	{ label: "10 minutes", value: 600 },
	{ label: "15 minutes", value: 900 },
	{ label: "30 minutes", value: 1800 },
	{ label: "45 minutes", value: 2700 },
	{ label: "1 hour", value: 3600 },
	{ label: "2 hours", value: 7200 },
	{ label: "3 hours", value: 10_800 },
	{ label: "4 hours", value: 14_400 },
	{ label: "5 hours", value: 18_000 },
	{ label: "6 hours", value: 21_600 },
	{ label: "12 hours", value: 43_200 },
	{ label: "1 day", value: 86_400 },
	{ label: "2 days", value: 172_800 },
	{ label: "3 days", value: 259_200 },
	{ label: "4 days", value: 345_600 },
	{ label: "5 days", value: 432_000 },
	{ label: "6 days", value: 518_400 },
	{ label: "1 week", value: 604_800 },
	{ label: "2 weeks", value: 1_209_600 },
	{ label: "3 weeks", value: 1_814_400 },
	{ label: "1 month", value: 2_629_743 },
	{ label: "2 months", value: 5_259_487 },
	{ label: "3 months", value: 7_889_231 },
	{ label: "4 months", value: 10_518_975 },
	{ label: "5 months", value: 13_148_719 },
	{ label: "6 months", value: 15_778_463 },
	{ label: "7 months", value: 18_408_206 },
	{ label: "8 months", value: 21_037_950 },
	{ label: "9 months", value: 23_667_694 },
	{ label: "10 months", value: 26_297_438 },
	{ label: "11 months", value: 28_927_182 },
	{ label: "1 year", value: 31_556_926 },
	{ label: "2 years", value: 63_113_851 },
	{ label: "3 years", value: 94_670_777 },
	{ label: "4 years", value: 126_227_704 },
	{ label: "5 years", value: 157_784_630 },
	{ label: "10 years", value: 315_569_260 },
];

export const FEED_LABELS: Record<ThreadFeed | "overview", string> = {
	archive: "Archive",
	new: "What's New",
	overview: "Overview",
	recent: "Recent Activity",
	search: "Search",
	solved: "Solved",
	subscribed: "Subscribed",
	top: "Top",
	trending: "Trending",
};

export const rewardMessage = (reward: DailyReward | null | undefined) => {
	if (!reward || reward.gems <= 0) {
		return null;
	}
	const what = {
		forumComment: "commenting on a forum thread",
		forumReact: "reacting to a forum thread",
		forumThread: "creating a forum thread",
	}[reward.kind];
	return `You have collected ${reward.gems} gems for ${what}.`;
};

/** Top-level comments per page of a thread (server pages them by cursor). */
export const COMMENTS_PAGE_SIZE = 50;
