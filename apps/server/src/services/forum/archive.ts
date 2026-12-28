// Forum archive (#451): staff archive a thread by hand, and a nightly rule
// archives threads nobody has replied to for the days staff set (./settings).
// An archived thread is read-only (no replies, reactions, likes, votes or author
// edits), leaves the main feeds, is listed under the Archive tab and is still
// found by search. Staff can bring it back.
import { FORUM_DELETED, ForumThreadModel } from "@hype/db";

import { ForumError } from "./errors";
import { forumArchiveDays } from "./settings";

/** Mongo filter for threads that are not archived. */
export const NOT_ARCHIVED = { archivedAt: { $exists: false } } as const;
/** Mongo filter for archived threads. */
export const ARCHIVED = { archivedAt: { $exists: true } } as const;

export const isArchived = (thread: { archivedAt?: Date | null }) =>
	Boolean(thread.archivedAt);

export const threadArchived = () =>
	new ForumError(
		403,
		"THREAD_ARCHIVED",
		"This thread is archived. It is read-only."
	);

/** Refuses a write on an archived thread. */
export function assertNotArchived(thread: { archivedAt?: Date | null }): void {
	if (isArchived(thread)) {
		throw threadArchived();
	}
}

/**
 * Archives visible, unpinned threads whose last activity is older than `days`
 * (what staff set). Pinned threads stay, and so does one staff brought back
 * less than `days` ago. Idempotent: archived threads are skipped.
 */
export async function autoArchiveThreads(
	log: (message: string) => void = () => undefined,
	now = new Date(),
	age?: number
): Promise<{ archived: number; cutoff: string | null }> {
	const days = age ?? (await forumArchiveDays());
	if (days <= 0) {
		log("forum auto-archive is off (0 days)");
		return { archived: 0, cutoff: null };
	}
	const cutoff = new Date(now.getTime() - days * 86_400_000);
	const res = await ForumThreadModel.updateMany(
		{
			...NOT_ARCHIVED,
			deleted: FORUM_DELETED.none,
			lastActivityAt: { $lt: cutoff },
			pinned: { $ne: true },
			// Also true for a thread that was never archived.
			unarchivedAt: { $not: { $gte: cutoff } },
		},
		{ $set: { archivedAt: now } }
	);
	log(
		`forum auto-archive: ${res.modifiedCount} thread(s) with no activity since ${cutoff.toISOString()} archived`
	);
	return { archived: res.modifiedCount, cutoff: cutoff.toISOString() };
}
