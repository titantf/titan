// Response shapes of /api/forum/* live in @hype/contracts/forum (shared with
// the server and native); this file adds web-only labels and helpers.
import type { DailyReward } from "@hype/contracts/forum";

import { countLabel } from "@/lib/format";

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
} from "@hype/contracts/forum";

export const rewardMessage = (reward: DailyReward | null | undefined) => {
	if (!reward || reward.gems <= 0) {
		return null;
	}
	const what = {
		forumComment: "commenting on a forum thread",
		forumReact: "reacting on the forum",
		forumThread: "creating a forum thread",
	}[reward.kind];
	return `You have collected ${countLabel(reward.gems, "gem")} for ${what}.`;
};

/** Top-level comments per page of a thread (server pages them by cursor). */
export const COMMENTS_PAGE_SIZE = 50;
