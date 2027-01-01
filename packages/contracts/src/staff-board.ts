// The staff board (/admin/board, #497): the open work of GitHub issues,
// reported forum threads, support records and Discord on one kanban board.
// Shared by the API (/api/admin/board) and the staff console. A card carries
// what staff need to pick the work up and nothing private: no reporter, no
// address, no message text.
import { z } from "zod";

export const STAFF_BOARD_PATH = "/admin/board";

/** The columns, left to right. */
export const BOARD_COLUMNS = ["new", "in-progress", "waiting", "done"] as const;
export type BoardColumn = (typeof BOARD_COLUMNS)[number];
export const BOARD_COLUMN_LABELS: Record<BoardColumn, string> = {
	done: "Done lately",
	"in-progress": "In progress",
	new: "New",
	waiting: "Waiting",
};

/** Where a card comes from. Each record is on the board once. */
export const BOARD_SOURCES = ["github", "forum", "ticket", "discord"] as const;
export type BoardSource = (typeof BOARD_SOURCES)[number];
export const BOARD_SOURCE_LABELS: Record<BoardSource, string> = {
	discord: "Discord",
	forum: "Forum",
	github: "GitHub",
	ticket: "Support",
};

/** The records a card can be moved on; the others are read only. */
export const BOARD_MOVE_KINDS = ["bug", "issue", "report", "ticket"] as const;
export type BoardMoveKind = (typeof BOARD_MOVE_KINDS)[number];

/** `feed`: posts of one Discord feed. `relay`: a reply sent over Discord. */
export const BOARD_KINDS = [...BOARD_MOVE_KINDS, "feed", "relay"] as const;
export type BoardKind = (typeof BOARD_KINDS)[number];

/** How long a finished card stays under "Done lately". */
export const BOARD_DONE_DAYS = 7;
/** Cards a column shows at first, and more per "Show more". */
export const BOARD_PAGE = 30;
/** Most cards of one column the board shows; search finds the others. */
export const BOARD_LIMIT_MAX = 600;
/** Longest search text. */
export const BOARD_SEARCH_MAX = 100;

const columnSchema = z.enum(BOARD_COLUMNS);
const sourceSchema = z.enum(BOARD_SOURCES);

/** GET /api/admin/board */
export const boardQuery = z.object({
	limit: z.coerce
		.number()
		.int()
		.min(1)
		.max(BOARD_LIMIT_MAX)
		.default(BOARD_PAGE),
	/** Words of the title, a label, a staff name or a #number. */
	q: z.string().trim().max(BOARD_SEARCH_MAX).optional(),
	source: sourceSchema.optional(),
});
export type BoardQuery = z.output<typeof boardQuery>;

/** POST /api/admin/board/move */
export const boardMoveInput = z.object({
	/** Where the board showed it: refused when it is somewhere else by now. */
	from: columnSchema.optional(),
	kind: z.enum(BOARD_MOVE_KINDS),
	number: z.number().int().positive().max(2_147_483_647),
	to: columnSchema,
});
export type BoardMoveInput = z.output<typeof boardMoveInput>;

export const boardMoveResponse = z.object({ column: columnSchema });
export type BoardMoveResponse = z.infer<typeof boardMoveResponse>;

export const boardCardSchema = z.object({
	/** Names of the staff (or GitHub accounts) working on it. */
	assignees: z.array(z.string()),
	column: columnSchema,
	/** A second line: the category, the reported thread, what went wrong. */
	detail: z.string().nullable(),
	/** The page of the item; null when it has none. */
	href: z.string().nullable(),
	/** The GitHub issue of a bug report. */
	issue: z.object({ number: z.number().int(), url: z.string() }).nullable(),
	/** Unique on the board, stays the same while the item lives. */
	key: z.string(),
	kind: z.enum(BOARD_KINDS),
	/** What it is: "Ticket #12", "Issue #497". */
	label: z.string(),
	labels: z.array(z.string()),
	/** The columns the viewer may move it to. */
	moves: z.array(columnSchema),
	number: z.number().int().nullable(),
	/** Its priority in words, when it has one. */
	priority: z.string().nullable(),
	source: sourceSchema,
	title: z.string(),
	updatedAt: z.string(),
	/** High priority or above: comes first in its column. */
	urgent: z.boolean(),
	/** What cannot be done here, and where to do it. */
	where: z.string().nullable(),
});
export type BoardCard = z.infer<typeof boardCardSchema>;

export const boardResponse = z.object({
	columns: z.array(
		z.object({
			cards: z.array(boardCardSchema),
			column: columnSchema,
			/** Cards that match, shown or not. */
			total: z.number().int(),
		})
	),
	/** Sources with more records than the board reads: the newest are here. */
	cut: z.array(sourceSchema),
	github: z.object({
		/** False: the server has no GitHub token, so no issues are read. */
		enabled: z.boolean(),
		/** When the stored issues were last brought up to date. */
		syncedAt: z.string().nullable(),
	}),
	/** Open cards per source that match the search. */
	open: z.record(sourceSchema, z.number().int()),
});
export type BoardResponse = z.infer<typeof boardResponse>;
