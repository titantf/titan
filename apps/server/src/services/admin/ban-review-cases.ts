// Opening and ending ban review cases without a decision (the decisions are
// in ./ban-reviews.ts, which explains the whole process).
import {
	BAN_REVIEW_DUE_DAYS,
	BAN_REVIEW_KIND_TEXT,
	type BanReviewKind,
	type BanReviewOutcome,
	requiredVotes,
} from "@hype/contracts/ban-reviews";
import { BanModel, BanReviewModel, type mongoose } from "@hype/db";
import { activeBanFilter } from "@hype/db/lib/bans";

import {
	activeStaff,
	banText,
	notifyEach,
	reviewHref,
} from "./ban-review-notify";
import { getBanReviewSettings } from "./ban-review-settings";
import { AdminError } from "./errors";
import type { StaffActor } from "./logs";

type Session = mongoose.ClientSession;
type Id = string | mongoose.Types.ObjectId;
type ObjectId = mongoose.Types.ObjectId;

const DAY_MS = 86_400_000;

export interface ReviewTarget {
	id: Id;
	label: string;
	steamId: string | null;
}

export interface ActiveBanRow {
	_id: ObjectId;
	bannedById?: ObjectId | null;
	createdAt: Date;
	expiresAt?: Date | null;
	permanent: boolean;
	reason: string;
}

/** The fields of an open case the decision needs. */
export interface ReviewCase {
	_id: ObjectId;
	/** The ban the case opened on (the longest of the player's bans). */
	banId?: ObjectId | null;
	bannedById?: ObjectId | null;
	eligibleIds: ObjectId[];
	openedAt: Date;
	playerName: string;
	requestedById?: ObjectId | null;
	steamId?: string | null;
	ticketNumber?: number | null;
	userId: ObjectId;
	votes: { choice: string; falseBan?: boolean | null; voterId: ObjectId }[];
}

/** The player's active Ban rows (any server scope). */
export async function activeBanRows(
	steamId: string,
	now: Date,
	session: Session
): Promise<ActiveBanRow[]> {
	return await BanModel.find(activeBanFilter(steamId, now, "any"), {
		bannedById: 1,
		createdAt: 1,
		expiresAt: 1,
		permanent: 1,
		reason: 1,
	})
		.session(session)
		.lean<ActiveBanRow[]>();
}

/** The ban that keeps the player out longest. */
const longest = (rows: ActiveBanRow[]): ActiveBanRow | undefined =>
	[...rows].sort(
		(a, b) =>
			Number(b.permanent) - Number(a.permanent) ||
			(b.expiresAt?.getTime() ?? 0) - (a.expiresAt?.getTime() ?? 0)
	)[0];

export const findOpenReview = (userId: Id, session?: Session) =>
	BanReviewModel.findOne({ status: "open", userId })
		.session(session ?? null)
		.lean<ReviewCase>();

interface OpenInput {
	kind: BanReviewKind;
	requestedById?: Id | null;
	requestReason?: string | null;
	target: ReviewTarget;
	ticketNumber?: number | null;
}

/**
 * Open a case on the player's current bans and tell the voters. Null when
 * the player has no active ban. The caller checked that no case is open.
 */
async function openCase(
	input: OpenInput,
	now: Date,
	session: Session
): Promise<string | null> {
	const { target } = input;
	const rows = target.steamId
		? await activeBanRows(target.steamId, now, session)
		: [];
	const ban = longest(rows);
	if (!ban) {
		return null;
	}
	const excluded = new Set<string>([
		String(target.id),
		...(input.requestedById ? [String(input.requestedById)] : []),
		...rows.flatMap((r) => (r.bannedById ? [String(r.bannedById)] : [])),
	]);
	const staff = await activeStaff(session);
	const voters = staff.filter((s) => !excluded.has(s.id));
	const required = requiredVotes(
		voters.length,
		await getBanReviewSettings(session)
	);
	const [doc] = await BanReviewModel.create(
		[
			{
				banExpiresAt: ban.permanent ? null : (ban.expiresAt ?? null),
				bannedById: ban.bannedById ?? null,
				banId: ban._id,
				banPermanent: ban.permanent,
				banReason: ban.reason,
				dueAt: new Date(now.getTime() + BAN_REVIEW_DUE_DAYS * DAY_MS),
				eligibleIds: voters.map((s) => s.id),
				kind: input.kind,
				openedAt: now,
				playerName: target.label,
				requestedById: input.requestedById ?? null,
				requestReason: input.requestReason ?? null,
				required,
				steamId: target.steamId,
				ticketNumber: input.ticketNumber ?? null,
				userId: target.id,
			},
		],
		{ session }
	);
	if (!doc) {
		throw new Error("ban review insert failed");
	}
	const what = `${BAN_REVIEW_KIND_TEXT[input.kind]}: ${target.label}, ${banText({ banExpiresAt: ban.expiresAt, banPermanent: ban.permanent })} (${ban.reason}).`;
	if (voters.length > 0) {
		await notifyEach(
			voters.map((s) => s.id),
			{
				href: reviewHref(doc._id),
				message: `${what} ${required} of ${voters.length} staff votes decide it. Vote to uphold or lift it.`,
				title: "Staff vote needed",
				type: "ban-review.opened",
			},
			session
		);
	} else {
		await notifyEach(
			staff.filter((s) => s.root).map((s) => s.id),
			{
				href: reviewHref(doc._id),
				message: `${what} No other staff member can vote on it, so root decides.`,
				title: "Ban review needs root",
				type: "ban-review.root",
			},
			session
		);
	}
	return String(doc._id);
}

/** Mark an open case closed. Throws 409 when someone closed it first. */
export async function closeCase(
	doc: ReviewCase,
	end: {
		by: StaffActor | null;
		/** A lifted ban only: it was false, not lifted for another reason. */
		falseBan?: boolean;
		note: string | null;
		outcome: BanReviewOutcome;
		override: boolean;
	},
	now: Date,
	session: Session
): Promise<void> {
	const res = await BanReviewModel.updateOne(
		{ _id: doc._id, status: "open" },
		{
			$set: {
				closingNote: end.note,
				decidedAt: now,
				decidedById: end.by?.id ?? null,
				falseBan: end.outcome === "lifted" ? end.falseBan === true : null,
				outcome: end.outcome,
				override: end.override,
				status: "closed",
			},
		},
		{ session }
	);
	if (res.modifiedCount === 0) {
		throw new AdminError(409, "REVIEW_CLOSED", "This case is already decided.");
	}
}

/**
 * End the player's open case with nothing to decide (the ban was lifted
 * directly, ran out, or a newer ban replaced it). Tells the staff who voted.
 * Inside the caller's transaction; no-op without an open case.
 */
export async function voidOpenReview(
	userId: Id,
	note: string,
	now: Date,
	session: Session
): Promise<ReviewCase | null> {
	const doc = await findOpenReview(userId, session);
	if (!doc) {
		return null;
	}
	await closeCase(
		doc,
		{ by: null, note, outcome: "void", override: false },
		now,
		session
	);
	await notifyEach(
		doc.votes.map((v) => v.voterId),
		{
			href: reviewHref(doc._id),
			message: `${doc.playerName}: the vote ended without a decision. ${note}`,
			title: "Ban review closed",
			type: "ban-review.void",
		},
		session
	);
	return doc;
}

/**
 * A new website ban: open a `ban` case when it is long enough (a permanent
 * ban always is). A case already open on the player ends (a newer ban
 * replaced its subject); its appeal ticket moves to the new case.
 */
export async function reviewNewBan(
	input: { days: number | null; target: ReviewTarget },
	now: Date,
	session: Session
): Promise<string | null> {
	const settings = await getBanReviewSettings(session);
	if (!input.target.steamId) {
		return null;
	}
	if (input.days && input.days < settings.reviewMinDays) {
		return null;
	}
	const old = await voidOpenReview(
		input.target.id,
		"A newer ban replaced the one this vote was about.",
		now,
		session
	);
	return await openCase(
		{
			kind: "ban",
			target: input.target,
			ticketNumber: old?.ticketNumber ?? null,
		},
		now,
		session
	);
}

/**
 * A ban appeal ticket was opened: put it to a vote, or attach it to the
 * player's open case. Null when the player has no active ban (the ticket
 * stays a normal support ticket).
 */
export async function reviewAppeal(
	input: { message: string; target: ReviewTarget; ticketNumber: number },
	now: Date,
	session: Session
): Promise<string | null> {
	const open = await findOpenReview(input.target.id, session);
	if (open) {
		if (!open.ticketNumber) {
			await BanReviewModel.updateOne(
				{ _id: open._id },
				{ $set: { ticketNumber: input.ticketNumber } },
				{ session }
			);
		}
		return String(open._id);
	}
	return await openCase(
		{
			kind: "appeal",
			requestReason: input.message,
			target: input.target,
			ticketNumber: input.ticketNumber,
		},
		now,
		session
	);
}

/** An unban request by staff who may not lift the ban alone. */
export async function reviewUnban(
	input: { requestedById: Id; reason: string; target: ReviewTarget },
	now: Date,
	session: Session
): Promise<string | null> {
	return await openCase(
		{
			kind: "unban",
			requestedById: input.requestedById,
			requestReason: input.reason,
			target: input.target,
		},
		now,
		session
	);
}

/** True while a vote decides the appeal on ticket `number`. */
export async function appealUnderReview(
	number: number,
	session?: Session
): Promise<boolean> {
	const doc = await BanReviewModel.exists({
		status: "open",
		ticketNumber: number,
	}).session(session ?? null);
	return doc !== null;
}
