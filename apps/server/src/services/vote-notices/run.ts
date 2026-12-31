// Telling players about votes and polls (#262), the `vote-notices` job
// (jobs/pkg-push.ts). Every vote has one row (`announceLater`), which goes
// new → telling → open → closing and is deleted at the end:
//
// - It is announced a moment after it was made, so one deleted at once is not,
//   and only the first one an author makes in a day; a vote staff feature
//   always is.
// - Players are told in pages. A page of notifications and the row's cursor
//   are written in one transaction, so a run that stops half way, or two at
//   the same time, never tell anybody twice.
// - Left out: the author, who blocked the author, who switched it off, and for
//   new votes who did not open the site for a month.
import {
	type mongoose,
	ProfileModel,
	PushOnceModel,
	type VoteNoticeKind,
	VoteNoticeModel,
	type VoteNoticeRow,
} from "@hype/db";
import { withTransaction } from "@hype/db/lib/tx";
import { Failures } from "../../lib/failures";
import { blockersAmong } from "../social/block-checks";
import { findForumPoll } from "./forum-polls";
import { seedVoteNotices } from "./seed";
import type {
	FindSubject,
	NoticePage,
	NoticeSubject,
	ObjectId,
	Tell,
} from "./subject";
import { findVote } from "./votes";

const DAY_MS = 24 * 60 * 60_000;
/** Time for the author to delete a vote before anybody is told. */
export const SETTLE_MS = 2 * 60_000;
/** Players who did not open the site for this long hear of no new votes. */
export const ACTIVE_MS = 30 * DAY_MS;
/** One author's votes are announced at most once in this time, per kind. */
export const ANNOUNCE_EVERY_MS = DAY_MS;
/** Rows looked at together. */
const ROWS = 50;

const FIND: Record<VoteNoticeKind, FindSubject> = {
	"forum-poll": findForumPoll,
	vote: findVote,
};

export interface VoteNoticeStats {
	/** Players the job wrote to (the forum still leaves out muted threads). */
	told: number;
	/** Rows looked at. */
	watched: number;
}

interface Run {
	now: Date;
	signal?: AbortSignal;
	stats: VoteNoticeStats;
}

const find = (row: VoteNoticeRow, run: Run) =>
	FIND[row.kind](row.subjectId, run.now);

const drop = (row: VoteNoticeRow) =>
	VoteNoticeModel.deleteOne({ _id: row._id });

/** Take today's one announcement of the author; false when it is used. */
async function claimToday(
	row: VoteNoticeRow,
	subject: NoticeSubject,
	now: Date,
	session: mongoose.ClientSession
): Promise<boolean> {
	if (subject.featured) {
		return true;
	}
	const key = `${row.kind}-new:${String(subject.authorId)}`;
	// Expired claims are deleted with some delay, so the date counts.
	const taken = await PushOnceModel.exists({
		expiresAt: { $gt: now },
		key,
	}).session(session);
	if (taken) {
		return false;
	}
	await PushOnceModel.updateOne(
		{ key },
		{ $set: { expiresAt: new Date(now.getTime() + ANNOUNCE_EVERY_MS) } },
		{ session, upsert: true }
	);
	return true;
}

/** new → telling, or straight to open when nobody is to hear of it. */
async function start(
	row: VoteNoticeRow,
	subject: NoticeSubject,
	now: Date
): Promise<VoteNoticeRow> {
	const phase = await withTransaction<"open" | "telling">(async (session) => {
		const announce =
			!subject.closed && (await claimToday(row, subject, now, session));
		const next = announce ? "telling" : "open";
		await VoteNoticeModel.updateOne(
			{ _id: row._id, phase: "new" },
			{ $set: { phase: next } },
			{ session }
		);
		return next;
	});
	return { ...row, phase };
}

/** Who of a page is told: not the author, and nobody who does not want it. */
async function wanted(
	userIds: ObjectId[],
	subject: NoticeSubject,
	opening: boolean,
	now: Date
): Promise<ObjectId[]> {
	const [blockers, profiles] = await Promise.all([
		blockersAmong(subject.authorId, userIds),
		ProfileModel.find(
			{
				userId: { $in: userIds },
				...(opening
					? {
							lastSeenWebAt: { $gt: new Date(now.getTime() - ACTIVE_MS) },
							"notificationPrefs.newVotes": { $ne: false },
						}
					: { "notificationPrefs.voteResults": { $ne: false } }),
			},
			{ userId: 1 }
		).lean(),
	]);
	const withAuthor = !(opening || subject.authorKnows);
	return profiles
		.map((profile) => profile.userId)
		.filter(
			(userId) =>
				!blockers.has(String(userId)) &&
				(withAuthor || String(userId) !== String(subject.authorId))
		);
}

/**
 * Tells one page and moves the row past it, both or neither. False when the
 * row is not where this run read it: another run has it.
 */
function tellPage(
	row: VoteNoticeRow,
	to: ObjectId[],
	next: ObjectId | null,
	tell: Tell
): Promise<boolean> {
	return withTransaction(async (session) => {
		const at = { _id: row._id, cursor: row.cursor, phase: row.phase };
		if (next === null && row.phase === "closing") {
			const { deletedCount } = await VoteNoticeModel.deleteOne(at, { session });
			if (deletedCount !== 1) {
				return false;
			}
		} else {
			const phase = next === null ? "open" : row.phase;
			const { matchedCount } = await VoteNoticeModel.updateOne(
				at,
				{ $set: { cursor: next, phase } },
				{ session }
			);
			if (matchedCount !== 1) {
				return false;
			}
		}
		if (to.length > 0) {
			await tell(to, session);
		}
		return true;
	});
}

/** The players after the row's cursor. */
async function pageFor(
	row: VoteNoticeRow,
	subject: NoticeSubject
): Promise<NoticePage> {
	if (row.phase !== "telling") {
		return await subject.voters(row.cursor);
	}
	// One that closed meanwhile is announced to nobody else.
	return subject.closed
		? { next: null, userIds: [] }
		: await subject.audience(row.cursor);
}

/**
 * Pages through everyone who is told in this phase, from where the last run
 * stopped. The row as it is afterwards; null when there is no more to do now.
 */
async function tellAll(
	row: VoteNoticeRow,
	first: NoticeSubject,
	run: Run
): Promise<VoteNoticeRow | null> {
	const opening = row.phase === "telling";
	const tell = await (opening ? first.opened() : first.result());
	let at = row;
	let subject: NoticeSubject | null = first;
	while (subject && !run.signal?.aborted) {
		// biome-ignore lint/performance/noAwaitInLoops: each page starts after the last one's cursor
		const page: NoticePage = await pageFor(at, subject);
		const to = await wanted(page.userIds, subject, opening, run.now);
		if (!(await tellPage(at, to, page.next, tell))) {
			return null;
		}
		run.stats.told += to.length;
		if (page.next === null) {
			return opening ? { ...at, cursor: null, phase: "open" } : null;
		}
		at = { ...at, cursor: page.next };
		// Deleted meanwhile: the next run drops the row.
		subject = await find(at, { ...run, now: new Date() });
	}
	return null;
}

/** Take one row as far as it goes now. */
async function advance(
	row: VoteNoticeRow,
	subject: NoticeSubject | null,
	run: Run
): Promise<void> {
	if (!subject) {
		await drop(row);
		return;
	}
	let at: VoteNoticeRow | null = row;
	if (at.phase === "new") {
		if (run.now.getTime() - at.createdAt.getTime() < SETTLE_MS) {
			return;
		}
		at = await start(at, subject, run.now);
	}
	if (at.phase === "telling") {
		at = await tellAll(at, subject, run);
	}
	if (at?.phase === "open") {
		if (!subject.ends) {
			await VoteNoticeModel.deleteOne({ _id: at._id, phase: "open" });
			return;
		}
		if (!subject.closed) {
			return;
		}
		await VoteNoticeModel.updateOne(
			{ _id: at._id, phase: "open" },
			{ $set: { cursor: null, phase: "closing" } }
		);
		at = { ...at, cursor: null, phase: "closing" };
	}
	if (at?.phase === "closing") {
		await tellAll(at, subject, run);
	}
}

/**
 * Announce new votes and polls, and tell the results of closed ones. One that
 * fails waits for the next run and does not keep back newer ones (#6139).
 */
export async function runVoteNotices(
	options: { now?: Date; signal?: AbortSignal } = {}
): Promise<VoteNoticeStats> {
	const { now = new Date(), signal } = options;
	const run: Run = { now, signal, stats: { told: 0, watched: 0 } };
	await seedVoteNotices(now);
	const failures = new Failures();
	let after: ObjectId | null = null;
	while (!signal?.aborted) {
		// biome-ignore lint/performance/noAwaitInLoops: each page starts after the last one's rows
		const rows: VoteNoticeRow[] = await VoteNoticeModel.find(
			after ? { _id: { $gt: after } } : {}
		)
			.sort({ _id: 1 })
			.limit(ROWS)
			.lean<VoteNoticeRow[]>();
		for (const row of rows) {
			if (signal?.aborted) {
				break;
			}
			// biome-ignore lint/performance/noAwaitInLoops: one audience at a time
			await failures.run(
				{
					action: "vote_notices.failed",
					kind: row.kind,
					subject: String(row.subjectId),
				},
				async () => advance(row, await find(row, run), run)
			);
		}
		run.stats.watched += rows.length;
		after = rows.at(-1)?._id ?? null;
		if (rows.length < ROWS) {
			break;
		}
	}
	failures.throwIfAny("votes or polls could not be told");
	return run.stats;
}
