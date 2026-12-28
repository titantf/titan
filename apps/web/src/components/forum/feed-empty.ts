import type { ThreadFeed } from "@hype/contracts/forum";

const FIRST_THREAD = "Be the first to start a discussion.";

/**
 * The line of an empty feed. A new thread fills only What's New and Recent
 * Activity, so the other feeds say what they hold instead of asking for one.
 */
export const FEED_EMPTY_TEXT: Readonly<Record<ThreadFeed, string>> = {
	archive: "Threads that nobody replied to for a long time show here.",
	new: FIRST_THREAD,
	recent: FIRST_THREAD,
	search: "No threads or replies match. Try other words or filters.",
	solved: "Threads with a reply marked as the answer show here.",
	subscribed: "Threads you subscribe to show here.",
	top: "The most viewed threads show here.",
	trending: "The threads players like and answer the most show here.",
};
