// Hourly care of the open ban reviews (job `ban-review-sweep`,
// jobs/pkg-admin.ts):
// - a case whose bans have all ended (ran out, or lifted in game) closes with
//   nothing to decide;
// - voters who have not voted after BAN_REVIEW_REMINDER_HOURS are reminded,
//   once;
// - a case still open after BAN_REVIEW_DUE_DAYS is escalated to root, once.
//   The ban stays as it is: a stalled vote never lifts a ban.
import {
	BAN_REVIEW_KIND_TEXT,
	BAN_REVIEW_REMINDER_HOURS,
	type BanReviewKind,
} from "@hype/contracts/ban-reviews";
import { BanModel, BanReviewModel, type mongoose } from "@hype/db";
import { activeBanFilter } from "@hype/db/lib/bans";
import { withTransaction } from "@hype/db/lib/tx";
import { voidOpenReview } from "./ban-review-cases";
import {
	activeStaff,
	notifyEach,
	reviewHref,
	tally,
	tallyText,
} from "./ban-review-notify";

type ObjectId = mongoose.Types.ObjectId;

interface OpenCase {
	_id: ObjectId;
	dueAt: Date;
	eligibleIds: ObjectId[];
	escalatedAt?: Date | null;
	kind: BanReviewKind;
	openedAt: Date;
	playerName: string;
	remindedAt?: Date | null;
	required: number;
	steamId?: string | null;
	userId: ObjectId;
	votes: { choice: string; voterId: ObjectId }[];
}

export interface SweepResult {
	ended: number;
	escalated: number;
	reminded: number;
}

const HOUR_MS = 3_600_000;
const BATCH = 200;

export async function sweepBanReviews(now = new Date()): Promise<SweepResult> {
	const cases = await BanReviewModel.find({ status: "open" })
		.sort({ openedAt: 1 })
		.limit(BATCH)
		.lean<OpenCase[]>();
	const result: SweepResult = { ended: 0, escalated: 0, reminded: 0 };
	for (const doc of cases) {
		// biome-ignore lint/performance/noAwaitInLoops: one small transaction per case, in order
		const step = await sweepOne(doc, now);
		if (step) {
			result[step] += 1;
		}
	}
	return result;
}

async function sweepOne(
	doc: OpenCase,
	now: Date
): Promise<keyof SweepResult | null> {
	const stillBanned = doc.steamId
		? await BanModel.exists({
				...activeBanFilter(doc.steamId, now),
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
	if (!doc.escalatedAt && doc.dueAt.getTime() <= now.getTime()) {
		await withTransaction(async (session) => {
			const res = await BanReviewModel.updateOne(
				{ _id: doc._id, escalatedAt: null, status: "open" },
				{ $set: { escalatedAt: now } },
				{ session }
			);
			if (res.modifiedCount === 0) {
				return;
			}
			await notifyEach(
				(await activeStaff(session)).filter((s) => s.root).map((s) => s.id),
				{
					href: reviewHref(doc._id),
					message: `${what}. The vote is overdue (${tallyText(tally(doc.votes))}, ${doc.required} needed). The ban stays until it is decided: decide it or ask staff to vote.`,
					title: "Ban review overdue",
					type: "ban-review.overdue",
				},
				session
			);
		});
		return "escalated";
	}
	const remindAfter =
		doc.openedAt.getTime() + BAN_REVIEW_REMINDER_HOURS * HOUR_MS;
	if (!doc.remindedAt && remindAfter <= now.getTime()) {
		const voted = new Set(doc.votes.map((v) => String(v.voterId)));
		await withTransaction(async (session) => {
			const res = await BanReviewModel.updateOne(
				{ _id: doc._id, remindedAt: null, status: "open" },
				{ $set: { remindedAt: now } },
				{ session }
			);
			if (res.modifiedCount === 0) {
				return;
			}
			await notifyEach(
				doc.eligibleIds.filter((id) => !voted.has(String(id))),
				{
					href: reviewHref(doc._id),
					message: `${what} is still waiting for your vote (${tallyText(tally(doc.votes))}, ${doc.required} needed).`,
					title: "Your vote is still needed",
					type: "ban-review.reminder",
				},
				session
			);
		});
		return "reminded";
	}
	return null;
}
