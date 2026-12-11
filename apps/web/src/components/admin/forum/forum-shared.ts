// What the three views of the forum manager share: the filters kept in the
// address bar, the query key, and the wording of the thread and reply rows.
import type {
	StaffRemovalFields,
	StaffRowActions,
} from "@hype/contracts/staff-content";

export const FORUM_KEY = ["admin", "forum"] as const;
export const FORUM_STAFF_API = "/api/forum/staff";
export const PAGE_SIZE = 25;

export const FORUM_VIEWS = ["threads", "replies", "categories"] as const;
export type ForumView = (typeof FORUM_VIEWS)[number];

/**
 * Filters in the address bar. `state` and `sort` are empty for the default of
 * the view (threads: all that are not removed, last activity first; replies:
 * visible, newest first). `thread` narrows the replies to one thread;
 * `author` comes from the player page.
 */
export const FORUM_FILTERS = {
	author: "",
	category: "",
	page: "1",
	q: "",
	sort: "",
	state: "",
	thread: "",
	view: "threads",
};

export const viewOf = (value: string): ForumView =>
	FORUM_VIEWS.find((v) => v === value) ?? "threads";

/** Most categories a thread can carry (the thread form's limit; the server enforces it). */
export const MAX_THREAD_CATEGORIES = 3;

/**
 * Why there is no Remove or Restore for this viewer (null when there is one).
 * The server decides (`can`); this only puts it into words.
 */
export function noActionReason(
	row: StaffRemovalFields & { author: { id: string }; can: StaffRowActions },
	viewerId: string,
	noun: "thread" | "reply"
): string | null {
	if (row.state === "removedByAuthor") {
		return `The author deleted this ${noun}. Staff cannot restore it.`;
	}
	if (row.can.remove || row.can.restore) {
		return null;
	}
	const own = row.author.id === viewerId;
	if (row.state === "visible") {
		return own
			? `This ${noun} is yours. Delete it on the site.`
			: "Written by staff with your role or a higher one. Ask someone above them.";
	}
	return own
		? `This ${noun} is yours. Another staff member decides whether it comes back.`
		: "Only staff with a higher role can restore this.";
}

export interface ReasonWords {
	confirmLabel: string;
	description: string;
	destructive: boolean;
	title: string;
}

export function reasonWords(
	noun: "thread" | "reply",
	action: "remove" | "restore"
): ReasonWords {
	if (action === "restore") {
		return {
			confirmLabel: `Restore ${noun}`,
			description:
				noun === "thread"
					? "Shows the thread and its replies on the forum again. The reason is saved in the staff log."
					: "Shows the reply in its thread again. The reason is saved in the staff log.",
			destructive: false,
			title: `Restore this ${noun}?`,
		};
	}
	return {
		confirmLabel: `Remove ${noun}`,
		description:
			noun === "thread"
				? "Removes the thread and hides its replies for everyone. The reason is saved in the staff log."
				: "Removes the reply for everyone. The reason is saved in the staff log.",
		destructive: true,
		title: `Remove this ${noun}?`,
	};
}
