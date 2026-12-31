// Ban reviews: no one staff member decides a long ban, a ban appeal or the
// lifting of someone else's ban alone.
//
// A case opens (in the same transaction as what caused it) when:
// - a website ban of `reviewMinDays` or more, or a permanent one, is issued
//   (kind `ban`; the ban holds while staff vote);
// - a banned player appeals (kind `appeal`, ../support/ban-appeals.ts);
// - a mod or admin asks to lift a ban they did not issue (kind `unban`,
//   ./ban-unban.ts). Lifting your own ban needs no vote; root may lift any
//   ban, which ends the open case as a root decision all staff are told of.
//
// The voters are fixed when the case opens: every staff member except the
// ones who issued the player's active bans, the one who asked for the unban
// and the player. A side needs `requiredVotes` of them (a share of the
// voters, at least a minimum; `@hype/contracts/staff-votes`, and the vote
// itself is ./staff-vote.ts, shared with the Workshop). Each voter votes once,
// with a reason, and every vote is visible to all staff. When "lift" reaches
// the number the bans issued up to the case's opening are lifted; when
// "uphold" does, they stay. Root lifting the bans on the player's page lifts
// every one of them. Root may decide a case without the
// vote (with a reason, all staff are told). Who lifts a ban also says whether
// it was a false ban or is lifted for another reason: a false ban gives the
// staff member who issued it a strike (./strike-false-ban.ts, #221). Everyone
// involved hears about each step in their inbox and on their devices
// (./ban-review-notify.ts); the sweep job reminds and escalates
// (./ban-review-sweep.ts). Cases open and end without a decision in
// ./ban-review-cases.ts.
import {
	BAN_LIFT_REASON_TEXT,
	BAN_REVIEW_CHOICES,
	type BanReviewChoice,
	type BanReviewDecideInput,
	type BanReviewOutcome,
	type BanReviewVoteInput,
} from "@hype/contracts/ban-reviews";
import { BanReviewModel, type mongoose } from "@hype/db";
import { longestActiveBan } from "@hype/db/lib/bans";
import { withTransaction } from "@hype/db/lib/tx";
import {
	type AppealXpInput,
	adminXpBansLifted,
	adminXpForAppeal,
} from "../admin-xp/hooks-bans";
import { notify } from "../core/notifications";
import {
	APPEAL_ACCEPTED_OTHER_BAN_TEXT,
	APPEAL_ACCEPTED_TEXT,
	APPEAL_DENIED_TEXT,
	type AppealMail,
	mailAppealDecision,
	postAppealDecision,
} from "../support/ban-appeal-decision";
import { markAppealReviewing } from "../support/ban-appeal-store";
import { type LiftedBan, liftActiveBanRows, resyncBans } from "./ban-lift";
import { BAN_VOTE, closeCase, type ReviewCase } from "./ban-review-cases";
import {
	activeStaff,
	liftIsFalseBan,
	notifyEach,
	reviewHref,
	tally,
	tallyText,
} from "./ban-review-notify";
import { logStaffAction, type StaffActor } from "./logs";
import { pushVote, sideReached, voteClosed, voteMissing } from "./staff-vote";
import {
	afterFalseBan,
	type FalseBanStrikes,
	strikeForFalseBan,
} from "./strike-false-ban";

type Session = mongoose.ClientSession;
type Id = string | mongoose.Types.ObjectId;

const OUTCOME_OF = { lift: "lifted", uphold: "upheld" } as const;

/** ", false ban" or ", lifted for another reason", for the log and the notes. */
const liftWords = (falseBan: boolean): string =>
	`, ${BAN_LIFT_REASON_TEXT[falseBan ? "false-ban" : "other"].toLowerCase()}`;

/** What has to happen after the commit of a decision. */
export interface AfterDecision {
	/** Admin XP for the staff who decided an appeal (#1164). */
	appealXp: AppealXpInput | null;
	lifted: boolean;
	/** The revoked Ban rows: their admin XP is taken back. */
	liftedBans: LiftedBan[];
	mail: AppealMail | null;
	/** Ban rows the decision revoked. */
	revoked: number;
	steamId: string | null;
	/** The strikes a false ban gave and took back (#221). */
	strikes: FalseBanStrikes | null;
}

export async function runAfterDecision(
	after: AfterDecision | null,
	now: Date
): Promise<void> {
	if (!after) {
		return;
	}
	if (after.lifted) {
		await resyncBans(after.steamId, now);
	}
	await adminXpBansLifted(after.liftedBans, { byId: null, review: true }, now);
	if (after.appealXp) {
		await adminXpForAppeal(after.appealXp);
	}
	if (after.mail) {
		mailAppealDecision(after.mail);
	}
	if (after.strikes) {
		await afterFalseBan(after.strikes, now);
	}
}

interface CaseEnd {
	by: StaffActor;
	/** Lift every ban of the player, also ones issued after the case opened. */
	everyBan?: boolean;
	/** Only counts for a lifted ban. */
	falseBan: boolean;
	note: string | null;
	outcome: "lifted" | "upheld";
	override: boolean;
}

/**
 * Answer the appeal the case is about, if there is one. `stillBanned`: a newer
 * ban is left after the lift.
 */
async function answerAppeal(
	doc: ReviewCase,
	end: CaseEnd & { stillBanned: boolean },
	now: Date,
	session: Session
): Promise<Pick<AfterDecision, "appealXp" | "mail">> {
	if (!doc.ticketNumber) {
		return { appealXp: null, mail: null };
	}
	const lifted = end.outcome === "lifted";
	const deciderId = end.override ? end.by.id : null;
	const accepted = end.stillBanned
		? APPEAL_ACCEPTED_OTHER_BAN_TEXT
		: APPEAL_ACCEPTED_TEXT;
	// The player reads this one: no vote count and no staff note (#1474).
	const mail = await postAppealDecision(
		{ number: doc.ticketNumber },
		{
			byId: deciderId,
			message: lifted ? accepted : APPEAL_DENIED_TEXT,
			note: end.note,
			outcome: lifted ? "accepted" : "denied",
		},
		now,
		session
	);
	return {
		appealXp: {
			at: now,
			caseId: String(doc._id),
			deciderId,
			outcome: end.outcome,
			player: {
				name: doc.playerName,
				steamId: doc.steamId ?? null,
				userId: doc.userId,
			},
			voterIds: doc.votes.map((v) => v.voterId),
		},
		mail,
	};
}

/**
 * Decide an open case: close it, lift the bans when the outcome is "lifted",
 * answer the appeal and tell everyone involved (all staff for a root
 * decision). Inside the caller's transaction.
 */
export async function settleBanReview(
	doc: ReviewCase,
	end: CaseEnd,
	now: Date,
	session: Session
): Promise<AfterDecision> {
	await closeCase(doc, end, now, session);
	const lifted = end.outcome === "lifted";
	const why = lifted ? liftWords(end.falseBan) : "";
	const counts = tally(doc.votes);
	const how = end.override
		? `Root decided it without the vote: ${end.note}`
		: `Staff voted ${tallyText(counts)}.`;
	const target = { id: doc.userId, steamId: doc.steamId ?? null };
	const liftedBans = lifted
		? await liftActiveBanRows(
				{
					...(end.everyBan ? {} : { issuedUpTo: doc.openedAt }),
					revokedById: end.by.id,
					target,
				},
				now,
				session
			)
		: [];
	const revoked = liftedBans.length;
	await logStaffAction(
		end.by,
		`${end.override ? "decided by root" : "settled by staff vote"}: ban of ${doc.playerName} ${end.outcome}${why} (${end.override ? end.note : tallyText(counts)})${lifted ? ` [${revoked} ban rows revoked]` : ""}`,
		{ session }
	);
	const told = end.override
		? (await activeStaff(session)).map((s) => s.id)
		: [...doc.votes.map((v) => v.voterId), doc.bannedById, doc.requestedById];
	await notifyEach(
		told,
		{
			href: reviewHref(doc._id),
			message: `${doc.playerName}: ban ${end.outcome}${why}. ${how}`,
			title: lifted ? "Ban lifted" : "Ban upheld",
			type: "ban-review.decided",
		},
		session,
		end.by.id
	);
	const left =
		lifted && target.steamId
			? await longestActiveBan(target.steamId, now, session)
			: null;
	if (lifted) {
		await notify(
			{
				category: "system",
				href: "/",
				message: left
					? "Staff reviewed your ban and lifted it. You got another ban since, and that one is still active."
					: "Staff reviewed your ban and lifted it. You can sign in and play again.",
				recipientId: doc.userId,
				title: "Your ban was lifted",
				type: "ban-review.lifted",
			},
			session
		);
	}
	const strikes =
		lifted && end.falseBan ? await strikeForFalseBan(doc, now, session) : null;
	const { appealXp, mail } = await answerAppeal(
		doc,
		{ ...end, stillBanned: left !== null },
		now,
		session
	);
	return {
		appealXp,
		lifted,
		liftedBans,
		mail,
		revoked,
		steamId: doc.steamId ?? null,
		strikes,
	};
}

/**
 * POST /api/admin/ban-reviews/:id/vote. One vote per voter, final. The vote
 * that brings a side to the number needed decides the case.
 */
export async function castBanReviewVote(
	actor: StaffActor,
	id: Id,
	input: BanReviewVoteInput,
	now = new Date()
): Promise<{ outcome: BanReviewOutcome | null }> {
	const choice: BanReviewChoice = input.choice;
	const falseBan = choice === "lift" ? input.falseBan === true : null;
	const reason = input.reason.trim();
	const result = await withTransaction(async (session) => {
		const doc = await pushVote<ReviewCase & { required: number }>(
			BAN_VOTE,
			id,
			actor,
			{ choice, falseBan, reason },
			now,
			session
		);
		const called = falseBan === null ? "" : liftWords(falseBan);
		await logStaffAction(
			actor,
			`voted to ${choice} the ban of ${doc.playerName}${called} (${reason})`,
			{ session }
		);
		const side = sideReached(doc, BAN_REVIEW_CHOICES);
		const outcome = side && OUTCOME_OF[side];
		if (!outcome) {
			if (doc.ticketNumber) {
				await markAppealReviewing(doc.ticketNumber, session);
			}
			return { after: null, outcome };
		}
		const after = await settleBanReview(
			doc,
			{
				by: actor,
				falseBan: liftIsFalseBan(doc.votes),
				note: null,
				outcome,
				override: false,
			},
			now,
			session
		);
		return { after, outcome };
	});
	await runAfterDecision(result.after, now);
	return { outcome: result.outcome };
}

/** POST /api/admin/ban-reviews/:id/decide (root): decide without the vote. */
export async function decideBanReview(
	actor: StaffActor,
	id: Id,
	input: BanReviewDecideInput,
	now = new Date()
): Promise<{ outcome: BanReviewOutcome }> {
	const after = await withTransaction(async (session) => {
		const doc = await BanReviewModel.findById(id)
			.session(session)
			.lean<ReviewCase & { status: string }>();
		if (!doc) {
			throw voteMissing();
		}
		if (doc.status !== "open") {
			throw voteClosed();
		}
		return await settleBanReview(
			doc,
			{
				by: actor,
				falseBan: input.falseBan === true,
				note: input.reason.trim(),
				outcome: input.outcome,
				override: true,
			},
			now,
			session
		);
	});
	await runAfterDecision(after, now);
	return { outcome: input.outcome };
}

/**
 * Root lifted a ban directly while its case was open: the case ends as a root
 * decision. No false ban: root says that in the case itself.
 */
export async function settleByRootUnban(
	actor: StaffActor,
	doc: ReviewCase,
	reason: string,
	now: Date,
	session: Session
): Promise<AfterDecision> {
	return await settleBanReview(
		doc,
		{
			by: actor,
			everyBan: true,
			falseBan: false,
			note: reason,
			outcome: "lifted",
			override: true,
		},
		now,
		session
	);
}
