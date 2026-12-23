// Wording of the posts manager: what each kind is called, where a comment
// sits, and why a row has no action for this viewer.
import type { ContentBulkResult } from "@hype/contracts/content-bulk";
import type {
	StaffContentKind,
	StaffContentRow,
	StaffContentStateFilter,
} from "@hype/contracts/staff-content";

import { countLabel } from "@/lib/format";

export const KIND_NOUN: Record<StaffContentKind, string> = {
	comment: "comment",
	post: "post",
	wall: "profile comment",
};

export const KIND_PLURAL: Record<StaffContentKind, string> = {
	comment: "comments",
	post: "posts",
	wall: "profile comments",
};

/** "On a post by Mira" or "On the profile of Mira"; null for posts. */
export function whereLine(row: StaffContentRow): string | null {
	if (row.kind === "comment") {
		return row.target ? `On a post by ${row.target.name}` : "On a site post";
	}
	if (row.kind === "wall") {
		return row.target ? `On the profile of ${row.target.name}` : null;
	}
	return null;
}

/** Name shown for the author; site posts have none. */
export const authorName = (row: StaffContentRow): string =>
	row.author?.name ?? "Titan";

/**
 * Why there is no Remove or Restore for this viewer (null when there is one).
 * The server decides (`row.can`); this only puts it into words.
 */
export function noActionReason(
	row: Pick<StaffContentRow, "author" | "can" | "state">,
	viewerId: string,
	noun: string
): string | null {
	if (row.state === "removedByAuthor") {
		return `The author deleted this ${noun}. Staff cannot restore it.`;
	}
	if (row.can.remove || row.can.restore) {
		return null;
	}
	const own = row.author?.id === viewerId;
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

/** Words of the reason dialog for one row. */
export function reasonWords(
	kind: StaffContentKind,
	action: "remove" | "restore"
): ReasonWords {
	const noun = KIND_NOUN[kind];
	if (action === "restore") {
		return {
			confirmLabel: `Restore ${noun}`,
			description:
				"Shows it on the site again. The reason is saved in the staff log.",
			destructive: false,
			title: `Restore this ${noun}?`,
		};
	}
	return {
		confirmLabel: `Remove ${noun}`,
		description:
			"Removes it for everyone. The reason is saved in the staff log.",
		destructive: true,
		title: `Remove this ${noun}?`,
	};
}

/** "Removed 3 posts. Skipped 2: 1 already removed, 1 your own." */
export function bulkResultText(
	kind: StaffContentKind,
	done: string,
	result: ContentBulkResult
): string {
	const text = `${done} ${countLabel(result.changed.length, KIND_NOUN[kind])}.`;
	if (result.skipped.length === 0) {
		return text;
	}
	const why = new Map<string, number>();
	for (const s of result.skipped) {
		why.set(s.why, (why.get(s.why) ?? 0) + 1);
	}
	const reasons = [...why].map(([w, n]) => `${n} ${w}`).join(", ");
	return `${text} Skipped ${result.skipped.length}: ${reasons}.`;
}

export function emptyWords(input: {
	/** A From or To date is set. */
	dated: boolean;
	kind: StaffContentKind;
	searching: boolean;
	state: StaffContentStateFilter;
	unknownAuthor: boolean;
	windowDays: number | null;
}): { hint: string; title: string } {
	const plural = KIND_PLURAL[input.kind];
	if (input.unknownAuthor) {
		return {
			hint: "The author in this link matches no player. Clear the author filter to see everyone.",
			title: "No player found for this author",
		};
	}
	if (input.searching) {
		let hint = "Try other words, or look under another state.";
		if (input.kind === "post") {
			hint = "Post search matches whole words. Try other words.";
		} else if (input.windowDays) {
			hint = `Search reads the last ${input.windowDays} days. Open a player and choose their ${plural} to search all of them.`;
		}
		return { hint, title: `No ${plural} match this search` };
	}
	if (input.dated) {
		return {
			hint: "Choose other dates, or clear them.",
			title: `No ${plural} written in these dates`,
		};
	}
	if (input.state === "removed") {
		return {
			hint: "What staff removed or authors deleted shows up here.",
			title: `No removed ${plural}`,
		};
	}
	return {
		hint: "Nothing has been written here yet.",
		title: `No ${plural}`,
	};
}
