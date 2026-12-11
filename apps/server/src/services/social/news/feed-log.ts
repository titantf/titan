// The audit of the news feeds page: every add, change, pause, resume, delete
// and test writes one line to the staff log (/admin/logs) and one to the
// page's own "Recent changes" list, in the caller's transaction.
import type { FeedAction, FeedLogEntry } from "@hype/contracts/news";
import type { mongoose } from "@hype/db";
import { NewsFeedLogModel } from "@hype/db";
import type { StaffActor } from "../../admin/logs";
import { logStaffAction } from "../../admin/logs";

/** Lines the admin page lists. */
export const FEED_LOG_LIMIT = 20;

const VERBS: Record<FeedAction, string> = {
	create: "added news feed",
	delete: "deleted news feed",
	pause: "paused news feed",
	resume: "resumed news feed",
	test: "tested news feed",
	update: "changed news feed",
};

export interface FeedLogLine {
	action: FeedAction;
	botId?: mongoose.Types.ObjectId | null;
	detail: string;
	feedName: string;
}

/** Writes one audit line (both logs). */
export async function logFeedAction(
	actor: StaffActor,
	line: FeedLogLine,
	session?: mongoose.ClientSession
): Promise<void> {
	await NewsFeedLogModel.create(
		[
			{
				action: line.action,
				actorId: actor.id,
				actorName: actor.name,
				...(line.botId ? { botId: line.botId } : {}),
				detail: line.detail,
				feedName: line.feedName,
			},
		],
		session ? { session } : {}
	);
	const detail = line.detail ? `: ${line.detail}` : "";
	await logStaffAction(
		actor,
		`${VERBS[line.action]} "${line.feedName}"${detail}`,
		session ? { session } : {}
	);
}

/** The newest lines, for the admin page. */
export async function recentFeedLog(): Promise<FeedLogEntry[]> {
	const rows = await NewsFeedLogModel.find()
		.sort({ createdAt: -1, _id: -1 })
		.limit(FEED_LOG_LIMIT)
		.lean();
	return rows.map((row) => ({
		action: row.action as FeedAction,
		actor: { id: String(row.actorId), name: row.actorName ?? "" },
		at: row.createdAt.toISOString(),
		detail: row.detail ?? "",
		feedName: row.feedName ?? "",
		id: String(row._id),
	}));
}
