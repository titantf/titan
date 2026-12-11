/**
 * Moderation console data shapes (forum threads, forum replies, activity
 * posts, post comments and profile wall comments).
 *
 * The API for these is proposed, not built: see
 * GET /api/admin/moderation/items, POST /api/admin/moderation/actions and
 * GET /api/admin/moderation/log in `moderation-source.ts`.
 */

export type ModKind =
	| "forum_thread"
	| "forum_reply"
	| "post"
	| "comment"
	| "profile_comment";

export type ReportReason =
	| "spam"
	| "harassment"
	| "hate"
	| "nsfw"
	| "scam"
	| "cheating"
	| "personal_info"
	| "off_topic"
	| "other";

export type ModStatus = "visible" | "removed";

export interface ModPerson {
	avatar: string | null;
	id: string;
	name: string;
}

/** What the author has done before, shown next to every item. */
export interface AuthorRecord {
	banned: boolean;
	bans: number;
	/** ISO date the author may post again, or null. */
	mutedUntil: string | null;
	posts: number;
	removals: number;
	warnings: number;
}

export interface ModAuthor extends ModPerson {
	joinedAt: string;
	record: AuthorRecord;
	role: string | null;
	steamId: string;
}

export interface ModReport {
	createdAt: string;
	id: string;
	note: string;
	reason: ReportReason;
	reporter: ModPerson;
	/** Support ticket the report opened (closed when the item is handled). */
	ticketNumber: number | null;
}

export interface ModRemoval {
	at: string;
	by: ModPerson;
	note: string;
	reason: ReportReason;
}

export interface ModItem {
	author: ModAuthor;
	body: string;
	/** Where it lives, e.g. "General Discussion" or "Wall of Jun". */
	context: { href: string; label: string };
	createdAt: string;
	editedAt: string | null;
	id: string;
	images: string[];
	kind: ModKind;
	/** Threads only. */
	locked?: boolean;
	/** Threads only. */
	pinned?: boolean;
	removal: ModRemoval | null;
	reports: ModReport[];
	/** Staff kept the item: its reports are closed. */
	reportsDismissed: boolean;
	stats: { likes: number; replies: number };
	status: ModStatus;
	/** Threads have titles; everything else is body only. */
	title: string | null;
	url: string;
}

export type ModAction =
	| { type: "remove"; reason: ReportReason; note: string; notify: boolean }
	| { type: "restore" }
	| { type: "dismiss" }
	| { type: "lock"; locked: boolean }
	| { type: "pin"; pinned: boolean }
	| { type: "warn"; message: string }
	| { type: "mute"; days: number; note: string }
	| { type: "ban"; days: number; reason: string };

export type ModActionType = ModAction["type"];

export interface ModLogEntry {
	action: ModActionType;
	actor: ModPerson;
	at: string;
	/** Reason label or staff note, for the log line. */
	detail: string;
	id: string;
	target: { id: string; kind: ModKind; label: string };
}

export type ModView = "queue" | "all" | "removed" | "log";

export interface ModFilters {
	kind: ModKind | "any";
	q: string;
	reason: ReportReason | "any";
	view: Exclude<ModView, "log">;
}
