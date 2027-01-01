// Hourly care of the open ban reviews (job `ban-review-sweep`,
// jobs/pkg-admin.ts):
// - a case whose bans have all ended (ran out, or lifted in game) closes with
//   nothing to decide;
// - an open appeal of a player no ban holds any more is answered: the ban ran
//   out, or was lifted somewhere that does not answer appeals (#5399);
// - voters who have not voted after STAFF_VOTE_REMINDER_HOURS are reminded,
//   once;
// - a case still open after STAFF_VOTE_DUE_DAYS is escalated to root, once.
//   The ban stays as it is: a stalled vote never lifts a ban.
// A case or appeal that fails waits for the next run and does not hold up the
// ones after it.
import { OPEN_BAN_APPEAL_STATUSES } from "@hype/contracts/ban-appeal";
import {
	BAN_REVIEW_KIND_TEXT,
	type BanReviewKind,
} from "@hype/contracts/ban-reviews";
import {
	BanAppealMessageModel,
	BanAppealModel,
	BanModel,
	BanReviewModel,
	type mongoose,
	UserModel,
} from "@hype/db";
import { activeBanFilter, userMirrorBanned } from "@hype/db/lib/bans";
import { withTransaction } from "@hype/db/lib/tx";
import { Failures } from "../../lib/failures";
import {
	APPEAL_ENDED_TEXT,
	mailAppealDecision,
	postAppealDecision,
} from "../support/ban-appeal-decision";
import { SITE_AUTHOR_ID } from "../support/people";
import { BAN_VOTE, voidOpenReview } from "./ban-review-cases";
import { reviewHref, tally, tallyText } from "./ban-review-notify";
import { careForVote, type OpenVote } from "./staff-vote";

interface OpenCase extends OpenVote {
	kind: BanReviewKind;
	playerName: string;
	steamId?: string | null;
	userId: mongoose.Types.ObjectId;
}

interface OpenAppeal {
	_id: mongoose.Types.ObjectId;
	number: number;
	steamId?: string | null;
	userId: mongoose.Types.ObjectId;
}

export interface SweepResult {
	/** Appeals answered because the ban was over. */
	appeals: number;
	ended: number;
	escalated: number;
	reminded: number;
}

const BATCH = 200;

export async function sweepBanReviews(now = new Date()): Promise<SweepResult> {
	const cases = await BanReviewModel.find({ status: "open" })
		.sort({ openedAt: 1 })
		.limit(BATCH)
		.lean<OpenCase[]>();
	const result: SweepResult = {
		appeals: 0,
		ended: 0,
		escalated: 0,
		reminded: 0,
	};
	const failures = new Failures();
	for (const doc of cases) {
		// biome-ignore lint/performance/noAwaitInLoops: one small transaction per case, in order
		const step = await failures.run(
			{ action: "ban_review.sweep_failed", reviewId: String(doc._id) },
			() => sweepOne(doc, now)
		);
		if (step) {
			result[step] += 1;
		}
	}
	result.appeals = await answerEndedAppeals(now, failures);
	failures.throwIfAny("ban reviews or appeals could not be looked after");
	return result;
}

/**
 * The open appeals whose player has no active ban, on any server. One the site
 * answered before was reopened by staff, so it stays theirs.
 */
async function endedAppeals(now: Date): Promise<OpenAppeal[]> {
	const appeals = await BanAppealModel.find(
		{ status: { $in: [...OPEN_BAN_APPEAL_STATUSES] } },
		{ number: 1, steamId: 1, userId: 1 }
	)
		.sort({ createdAt: 1 })
		.lean<OpenAppeal[]>();
	if (appeals.length === 0) {
		return [];
	}
	const answered = await BanAppealMessageModel.find(
		{ appealId: { $in: appeals.map((a) => a._id) }, userId: SITE_AUTHOR_ID },
		{ appealId: 1 }
	).lean<{ appealId: mongoose.Types.ObjectId }[]>();
	const reopened = new Set(answered.map((m) => String(m.appealId)));
	const users = await UserModel.find(
		{ _id: { $in: appeals.map((a) => a.userId) } },
		{ banExpires: 1, banned: 1, movedAt: 1, steamId: 1 }
	).lean<
		(Parameters<typeof userMirrorBanned>[0] & {
			_id: mongoose.Types.ObjectId;
			steamId?: string | null;
		})[]
	>();
	const userById = new Map(users.map((u) => [String(u._id), u]));
	const steamIds = [...appeals, ...users].flatMap((row) => row.steamId ?? []);
	const bans = await BanModel.find(
		activeBanFilter({ $in: steamIds }, now, "any"),
		{ steamId: 1 }
	).lean<{ steamId: string }[]>();
	const banned = new Set(bans.map((b) => b.steamId));
	return appeals.filter((appeal) => {
		const user = userById.get(String(appeal.userId));
		return (
			user &&
			!reopened.has(String(appeal._id)) &&
			!userMirrorBanned(user, now) &&
			!banned.has(user.steamId ?? "") &&
			!banned.has(appeal.steamId ?? "")
		);
	});
}

/** Answer those appeals, at most a batch per run; the rest wait an hour. */
async function answerEndedAppeals(
	now: Date,
	failures: Failures
): Promise<number> {
	const appeals = await endedAppeals(now);
	let answered = 0;
	for (const { number } of appeals.slice(0, BATCH)) {
		// biome-ignore lint/performance/noAwaitInLoops: one small transaction per appeal, in order
		const mail = await failures.run(
			{ action: "ban_appeal.answer_failed", appeal: number },
			() =>
				withTransaction((session) =>
					postAppealDecision(
						{ number },
						{
							byId: null,
							message: APPEAL_ENDED_TEXT,
							note: null,
							outcome: "accepted",
						},
						now,
						session
					)
				)
		);
		if (mail) {
			mailAppealDecision(mail);
			answered += 1;
		}
	}
	return answered;
}

async function sweepOne(
	doc: OpenCase,
	now: Date
): Promise<keyof SweepResult | null> {
	const stillBanned = doc.steamId
		? await BanModel.exists({
				...activeBanFilter(doc.steamId, now, "any"),
				createdAt: { $lte: doc.openedAt },
			})
		: null;
	if (!stillBanned) {
		await withTransaction(async (session) => {
			await voidOpenReview(
				doc.userId,
				"The ban ended before the vote finished.",
				now,
				session
			);
		});
		return "ended";
	}
	const what = `${BAN_REVIEW_KIND_TEXT[doc.kind]}: ${doc.playerName}`;
	const count = `${tallyText(tally(doc.votes))}, ${doc.required} needed`;
	const href = reviewHref(doc._id);
	return await careForVote(
		BAN_VOTE,
		doc,
		{
			overdue: () => ({
				href,
				message: `${what}. The vote is overdue (${count}). The ban stays until it is decided: decide it or ask staff to vote.`,
				title: "Ban review overdue",
			}),
			reminder: () => ({
				href,
				message: `${what} is still waiting for your vote (${count}).`,
				title: "Your vote is still needed",
			}),
		},
		now
	);
}
