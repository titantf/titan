/**
 * `page`: a page of its own (a post's, a comment's, a forum thread's).
 * `inline`: under a post in the feed. `sheet`: the phone's comments sheet.
 */
export type CommentsLayout = "page" | "inline" | "sheet";

interface RowLook {
	/** The picture: as a post's on a page, smaller in the two lists. */
	avatar: { className?: string; size: "sm" | "default" | "lg" };
	/** As wide as the picture, to line up what has none. */
	avatarWidth: string;
	/** Pulls the thread line across the gap to the next picture. */
	line: string;
	padding: string;
}

export const ROW_LOOK: Record<CommentsLayout, RowLook> = {
	inline: {
		avatar: { size: "sm" },
		avatarWidth: "w-6",
		line: "-mb-2.5",
		padding: "py-2",
	},
	page: {
		avatar: { size: "lg" },
		avatarWidth: "w-10",
		line: "-mb-4.5",
		padding: "px-4 py-3",
	},
	// The phone apps' 28px pictures.
	sheet: {
		avatar: { className: "size-7", size: "default" },
		avatarWidth: "w-7",
		line: "-mb-2.5",
		padding: "px-4 py-2",
	},
};
