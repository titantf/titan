// Account deletion requests (/settings/data). Security and CEO decisions,
// 7 Dec 2026:
// - A deletion runs 14 days after the player confirms it and can be
//   cancelled until then. The account works normally in that time. Once a run
//   began to erase, it cannot be cancelled any more: parts are gone.
// - Staff, banned accounts and accounts with open items other players depend
//   on (./blockers.ts) are refused when they ask, and checked again when the
//   run is due: a run that finds one is put off a day, not dropped.
// - The finished row is the deletion record: a keyed hash of the account id,
//   the times and the counts per collection, kept 5 years.
import { createHmac } from "node:crypto";
import {
	ACCOUNT_DELETION_WAIT_DAYS,
	DELETION_RECORD_YEARS,
	type PendingDeletion,
} from "@hype/contracts/account-data";
import { AccountDeletionModel, mongoose, UserModel } from "@hype/db";

import { HttpError } from "../../../lib/errors";
import { getActiveBan } from "../bans";
import { notify } from "../notifications";
import { getBlockers } from "./blockers";
import { eraseAccount, ownedStepFailed, type Tally } from "./delete";
import { settleOpenWrites } from "./erasing";
import {
	type NoticeRow,
	saveNoticeContacts,
	sendDeletionNotice,
} from "./notice";
import { accountPlans, type CollectionPlan } from "./policy";

const DAY_MS = 86_400_000;
/** Decision 2: the wait is never shorter than this. */
const WAIT_FLOOR_DAYS = 14;
/** A cancelled request is kept this long, then the TTL index removes it. */
export const CANCELLED_KEEP_DAYS = 30;
/** A due run that finds a ban, a staff role or a blocker tries again then. */
export const HOLD_MS = DAY_MS;
/** A run that failed part-way tries again then, up to MAX_ATTEMPTS such runs. */
export const RETRY_MS = 60 * 60_000;
export const MAX_ATTEMPTS = 5;
/** A `running` row older than this was left by a crashed run: run it again. */
const STALE_RUN_MS = 2 * 60 * 60_000;
/** Requests older than this and not done raise an alert (GDPR: one month). */
export const OVERDUE_DAYS = 25;
/** Due runs per job run. */
const BATCH = 10;

export interface DeletionActor {
	steamId: string | null;
	userId: string;
}

/** When a deletion confirmed at `now` runs; refuses a wait below the floor. */
export function runAfterFrom(now: Date, days = ACCOUNT_DELETION_WAIT_DAYS) {
	if (days < WAIT_FLOOR_DAYS) {
		throw new Error(
			`account deletion wait of ${days} days is below the ${WAIT_FLOOR_DAYS}-day floor`
		);
	}
	return new Date(now.getTime() + days * DAY_MS);
}

/** The end of the 5 years the deletion record is kept. */
export function keepUntilFrom(now: Date): Date {
	const until = new Date(now);
	until.setUTCFullYear(until.getUTCFullYear() + DELETION_RECORD_YEARS);
	return until;
}

/** The account id as the deletion record keeps it: HMAC-SHA256 with its own secret. */
export const accountHash = (userId: string, secret: string) =>
	createHmac("sha256", secret).update(userId).digest("hex");

interface RequestRow extends NoticeRow {
	_id: mongoose.Types.ObjectId;
	attempts?: number | null;
	heldReason?: string | null;
	requestedAt: Date;
	runAfter: Date;
	status?: string | null;
	steamId?: string | null;
	userId?: mongoose.Types.ObjectId | null;
}

/**
 * A run began to erase: `noticeSavedAt` is set right before that. A row from
 * before that field says it with the reason of a run that failed part-way.
 */
const hasStarted = (row: RequestRow): boolean =>
	Boolean(row.noticeSavedAt) || row.heldReason === "error";

const toPending = (row: RequestRow): PendingDeletion => ({
	id: String(row._id),
	requestedAt: row.requestedAt.toISOString(),
	runAfter: row.runAfter.toISOString(),
	started: row.status === "running" || hasStarted(row),
});

const oid = (userId: string) => new mongoose.Types.ObjectId(userId);

/** The deletion waiting for (or in) its run, if any. */
export async function pendingDeletionOf(
	userId: string
): Promise<PendingDeletion | null> {
	const row = await AccountDeletionModel.findOne({
		status: { $in: ["pending", "running"] },
		userId: oid(userId),
	})
		.sort({ requestedAt: -1 })
		.lean<RequestRow>();
	return row ? toPending(row) : null;
}

/**
 * Open blockers of an account, in the order of ACCOUNT_DELETE_BLOCKERS. The
 * role comes from the database: a session whose second step is still to come
 * counts as a player's (#484).
 */
export async function blockersOf(userId: string) {
	const user = await UserModel.findById(userId, { role: 1 }).lean<{
		role?: string | null;
	}>();
	return await getBlockers({ role: user?.role, userId });
}

/** True when the account is banned (a `bans` row or the sign-in ban). */
async function isBanned(userId: string, steamId: string | null, now: Date) {
	if (steamId && (await getActiveBan(steamId, now))) {
		return true;
	}
	const user = await UserModel.findById(userId, { banExpires: 1, banned: 1 })
		.lean<{ banExpires?: Date | null; banned?: boolean | null }>()
		.catch(() => null);
	return Boolean(
		user?.banned &&
			(!user.banExpires || user.banExpires.getTime() > now.getTime())
	);
}

/** Refuse a banned account (they ask staff) and open blockers. */
export async function assertDeletable(actor: DeletionActor, now = new Date()) {
	if (await isBanned(actor.userId, actor.steamId, now)) {
		throw new HttpError(
			403,
			"BANNED",
			"A banned account cannot be deleted here. Ask staff through your ban appeal."
		);
	}
	const blockers = await blockersOf(actor.userId);
	if (blockers.length > 0) {
		throw new HttpError(
			409,
			"ACCOUNT_BLOCKED",
			"Settle these first, then delete the account.",
			{ blockers }
		);
	}
}

const formatDay = (date: Date) =>
	date.toLocaleDateString("en-GB", {
		day: "numeric",
		month: "long",
		timeZone: "UTC",
		year: "numeric",
	});

/** Confirm a deletion: it runs 14 days from `now` unless cancelled. */
export async function requestDeletion(
	actor: DeletionActor,
	now = new Date()
): Promise<PendingDeletion> {
	if (await pendingDeletionOf(actor.userId)) {
		throw new HttpError(
			409,
			"DELETION_PENDING",
			"Your account is already set to be deleted."
		);
	}
	await assertDeletable(actor, now);
	const runAfter = runAfterFrom(now);
	const row = await AccountDeletionModel.create({
		keepUntil: keepUntilFrom(runAfter),
		requestedAt: now,
		runAfter,
		status: "pending",
		steamId: actor.steamId,
		userId: oid(actor.userId),
	});
	await notify({
		href: "/settings/data",
		message: `Your account will be deleted on ${formatDay(runAfter)} (UTC). You can cancel this in Settings, Your data, until then.`,
		recipientId: actor.userId,
		title: "Account deletion scheduled",
		type: "account.deletion-scheduled",
	}).catch(() => undefined);
	return toPending(row);
}

/**
 * Cancel every waiting deletion of the account; false when none was waiting.
 * One that began to erase (`hasStarted`) goes on.
 */
export async function cancelDeletion(
	userId: string,
	now = new Date()
): Promise<boolean> {
	const { modifiedCount } = await AccountDeletionModel.updateMany(
		{
			heldReason: { $ne: "error" },
			noticeSavedAt: null,
			status: "pending",
			userId: oid(userId),
		},
		{
			$set: {
				cancelledAt: now,
				keepUntil: new Date(now.getTime() + CANCELLED_KEEP_DAYS * DAY_MS),
				status: "cancelled",
			},
		}
	);
	return modifiedCount > 0;
}

export interface RunContext {
	alert: (
		kind: string,
		message: string,
		data?: Record<string, unknown>
	) => Promise<void>;
	log: (message: string, data?: Record<string, unknown>) => void;
	now: Date;
	plans?: CollectionPlan[];
	/** DELETION_RECORD_SECRET; without it the record keeps no account hash. */
	secret: string | undefined;
	signal?: AbortSignal;
}

export type RunOutcome = "done" | "failed" | "held" | "retry";

/** Put a run off a day. It erased nothing, so it is not one of the tries. */
async function hold(row: RequestRow, reason: string, now: Date) {
	await AccountDeletionModel.updateOne(
		{ _id: row._id, status: "running" },
		{
			$inc: { attempts: -1 },
			$set: {
				heldReason: reason,
				runAfter: new Date(now.getTime() + HOLD_MS),
				status: "pending",
			},
		}
	);
}

/**
 * Why a due run must wait (null when it may go ahead) and the SteamID the
 * run clears.
 */
async function checkDue(
	row: RequestRow,
	now: Date
): Promise<{ reason: string | null; steamId: string | null }> {
	const userId = String(row.userId);
	const user = await UserModel.findById(row.userId, {
		role: 1,
		steamId: 1,
	}).lean<{
		role?: string | null;
		steamId?: string | null;
	}>();
	const steamId = row.steamId ?? user?.steamId ?? null;
	if (!user) {
		// The account is already gone (a run that stopped after removing it):
		// the walk finishes whatever is left.
		return { reason: null, steamId };
	}
	if (await isBanned(userId, steamId, now)) {
		return { reason: "banned", steamId };
	}
	// The row says `running`: what starts from here on is refused, and what
	// was still open is in the count.
	await settleOpenWrites(userId);
	const blockers = await getBlockers({ role: user.role, userId });
	if (blockers.some((b) => b.code === "staff-role")) {
		return { reason: "staff", steamId };
	}
	return { reason: blockers.length > 0 ? "blocked" : null, steamId };
}

const recordSet = (tally: Tally) => ({
	anonymised: tally.anonymised,
	deleted: tally.deleted,
	failed: tally.failed,
});

/** Run one claimed (`running`) request. */
export async function runDeletion(
	row: RequestRow,
	ctx: RunContext
): Promise<RunOutcome> {
	const { now } = ctx;
	const { reason, steamId } = await checkDue(row, now);
	if (reason) {
		await hold(row, reason, now);
		ctx.log("account deletion put off", { id: String(row._id), reason });
		return "held";
	}
	const userId = row.userId as mongoose.Types.ObjectId;
	// Before anything is erased: where to tell the player it is done (#205).
	const contacts = await saveNoticeContacts(row, now);
	const tally = await eraseAccount(
		{ steamId, userId },
		now,
		ctx.plans ?? accountPlans()
	);
	if (ownedStepFailed(tally)) {
		// `row` is as it was before this run: with no contacts saved yet, this is
		// the first run that erased, whatever put-off runs an older row counted.
		const attempts = row.noticeSavedAt ? (row.attempts ?? 1) : 1;
		const failed = attempts >= MAX_ATTEMPTS;
		await AccountDeletionModel.updateOne(
			{ _id: row._id },
			{
				$set: {
					...recordSet(tally),
					attempts,
					heldReason: "error",
					runAfter: new Date(now.getTime() + RETRY_MS),
					status: failed ? "failed" : "pending",
				},
			}
		);
		await ctx.alert(
			"account-deletion-incomplete",
			failed
				? "An account deletion failed after every retry: finish it by hand."
				: "An account deletion stopped part-way; it runs again in an hour.",
			{ attempts, failed: tally.failed, id: String(row._id) }
		);
		return failed ? "failed" : "retry";
	}
	const completedAt = new Date();
	// Before the record is finished, which clears the contacts: a run that stops
	// in between runs again, and the email has the same key then (#6676).
	const notice = await sendDeletionNotice(
		String(row._id),
		String(userId),
		contacts,
		completedAt
	);
	await AccountDeletionModel.updateOne(
		{ _id: row._id },
		{
			$set: {
				...recordSet(tally),
				accountHash: ctx.secret
					? accountHash(String(userId), ctx.secret)
					: null,
				completedAt,
				heldReason: null,
				keepUntil: keepUntilFrom(completedAt),
				noticeDiscordId: null,
				noticeEmail: null,
				status: "done",
				steamId: null,
				userId: null,
			},
		}
	);
	if (!ctx.secret) {
		await ctx.alert(
			"account-deletion-unhashed",
			"DELETION_RECORD_SECRET is not set: a deletion record was kept without its account hash.",
			{ id: String(row._id) }
		);
	}
	ctx.log("account deletion done", { id: String(row._id), notice });
	return "done";
}

/** The `core-account-deletions` job: run every due request. */
export async function runDueDeletions(ctx: RunContext) {
	const { now } = ctx;
	await AccountDeletionModel.updateMany(
		{
			startedAt: { $lt: new Date(now.getTime() - STALE_RUN_MS) },
			status: "running",
		},
		{ $set: { runAfter: now, status: "pending" } }
	);
	const outcomes: Record<RunOutcome, number> = {
		done: 0,
		failed: 0,
		held: 0,
		retry: 0,
	};
	for (let i = 0; i < BATCH && !ctx.signal?.aborted; i += 1) {
		// biome-ignore lint/performance/noAwaitInLoops: one deletion at a time
		const row = await AccountDeletionModel.findOneAndUpdate(
			{ runAfter: { $lte: now }, status: "pending" },
			{
				$inc: { attempts: 1 },
				$set: { heldReason: null, startedAt: new Date(), status: "running" },
			},
			{ returnDocument: "after", sort: { runAfter: 1 } }
		).lean<RequestRow>();
		if (!row) {
			break;
		}
		outcomes[await runDeletion(row, ctx)] += 1;
	}
	const overdue = await AccountDeletionModel.countDocuments({
		requestedAt: { $lt: new Date(now.getTime() - OVERDUE_DAYS * DAY_MS) },
		status: { $in: ["pending", "running", "failed"] },
	});
	if (overdue > 0) {
		await ctx.alert(
			"account-deletion-overdue",
			`${overdue} account deletion request(s) are over ${OVERDUE_DAYS} days old and not done.`,
			{ overdue }
		);
	}
	return { ...outcomes, overdue };
}
