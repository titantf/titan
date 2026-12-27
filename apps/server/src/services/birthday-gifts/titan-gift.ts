// The yearly birthday gift from titan.tf (#222): a shop voucher that only the
// birthday player can use, with a notification. What it takes off and the
// switch are a staff setting (../commerce/birthday-voucher.ts).
//
// Once a year: BirthdayVoucherClaim has one row per player. The row, the
// voucher and the notification are written in one transaction, and the row
// only moves on to a later year and when the last gift is
// BIRTHDAY_VOUCHER_GAP_DAYS old. So a repeated run, two runs at once and a
// birthday that was changed in between all give nothing more.
//
// Not for farming: the account, and the birthday saved on it, are both at
// least BIRTHDAY_VOUCHER_WAIT_DAYS old. A banned player gets nothing.
import {
	BIRTHDAY_VOUCHER_GAP_DAYS,
	BIRTHDAY_VOUCHER_WAIT_DAYS,
	type BirthdayVoucherRule,
} from "@hype/contracts/birthday-voucher-limits";
import {
	BirthdayVoucherClaimModel,
	ProfileModel,
	UserModel,
	VoucherModel,
} from "@hype/db";
import { isDuplicateKeyError } from "@hype/db/lib/errors";
import { withTransaction } from "@hype/db/lib/tx";

import { logEvent } from "../../lib/request-log";
import { getBirthdayVoucher } from "../commerce/birthday-voucher";
import {
	BIRTHDAY_PROJECTION,
	birthdayCandidates,
	birthdayDaysFilter,
} from "../core/birthday";
import { oldestJoinDate } from "../core/join-date";
import type { ObjectId } from "./common";
import { birthdayNotify, titanGiftNotice } from "./notices";
import { giftReceivers } from "./rules";
import { type BirthdayHolder, giftWindow } from "./window";

/** Birthday profiles read per batch. */
const BATCH = 200;
const DAY_MS = 86_400_000;
/** What the player's cart calls the voucher. */
const VOUCHER_NAME = "Birthday gift from titan.tf";

const daysBefore = (now: Date, days: number) =>
	new Date(now.getTime() - days * DAY_MS);

interface GiftProfile extends BirthdayHolder {
	_id: ObjectId;
	joinedAt?: Date | null;
	steamId: string;
	userId?: ObjectId | null;
}

interface DuePlayer {
	userId: ObjectId;
	/** Year of this birthday in the player's time zone. */
	year: number;
}

export interface TitanGiftRunResult {
	failed: number;
	given: number;
}

/** The players of a batch who get the gift now. */
async function dueOf(
	batch: readonly GiftProfile[],
	now: Date
): Promise<DuePlayer[]> {
	const waited = daysBefore(now, BIRTHDAY_VOUCHER_WAIT_DAYS);
	const today = batch.flatMap(({ userId, ...profile }) => {
		const window = giftWindow(profile, now);
		const setAt = profile.birthday?.setAt;
		return userId && window?.today && setAt && setAt <= waited
			? [{ ...profile, userId, year: window.birthdayYear }]
			: [];
	});
	if (today.length === 0) {
		return [];
	}
	const ids = today.map(({ userId }) => userId);
	const [receivable, users, claims] = await Promise.all([
		giftReceivers(
			today.map(({ steamId, userId }) => ({ steamId, userId })),
			now
		),
		UserModel.find({ _id: { $in: ids } }, { createdAt: 1 }).lean<
			{ _id: ObjectId; createdAt?: Date | null }[]
		>(),
		BirthdayVoucherClaimModel.find(
			{
				givenAt: { $gt: daysBefore(now, BIRTHDAY_VOUCHER_GAP_DAYS) },
				userId: { $in: ids },
			},
			{ userId: 1 }
		).lean<{ userId: ObjectId }[]>(),
	]);
	const accounts = new Map(users.map((u) => [String(u._id), u]));
	const given = new Set(claims.map((c) => String(c.userId)));
	return today.flatMap(({ joinedAt, userId, year }, i) => {
		const account = accounts.get(String(userId));
		if (!(receivable[i] && account) || given.has(String(userId))) {
			return [];
		}
		// The import has no date for the oldest accounts: they are old enough.
		const joined = oldestJoinDate(joinedAt, account.createdAt);
		return joined && joined > waited ? [] : [{ userId, year }];
	});
}

/** Give one player this year's voucher. False when they had it already. */
export async function giveTitanGift(
	{ userId, year }: DuePlayer,
	rule: BirthdayVoucherRule,
	now: Date
): Promise<boolean> {
	try {
		await withTransaction(async (session) => {
			// A row that does not match is a gift they had: the insert this turns
			// into then breaks the unique index and undoes everything.
			await BirthdayVoucherClaimModel.updateOne(
				{
					givenAt: { $lte: daysBefore(now, BIRTHDAY_VOUCHER_GAP_DAYS) },
					userId,
					year: { $lt: year },
				},
				{ $set: { givenAt: now, year } },
				{ session, upsert: true }
			);
			await VoucherModel.create(
				[
					{
						expiresAt: new Date(now.getTime() + rule.validDays * DAY_MS),
						kind: rule.kind,
						name: VOUCHER_NAME,
						userId,
						uses: 1,
						value: rule.value,
					},
				],
				{ session }
			);
			await birthdayNotify([titanGiftNotice(userId, rule)], session);
		});
		return true;
	} catch (error) {
		if (isDuplicateKeyError(error)) {
			return false;
		}
		throw error;
	}
}

/** One player of the run. */
async function countGift(
	player: DuePlayer,
	rule: BirthdayVoucherRule,
	now: Date,
	result: TitanGiftRunResult
): Promise<void> {
	try {
		if (await giveTitanGift(player, rule, now)) {
			result.given += 1;
		}
	} catch (error) {
		// Nothing of this gift was saved: the next run tries again.
		result.failed += 1;
		logEvent(
			"warn",
			{ action: "birthday.titan_gift_failed", userId: String(player.userId) },
			error
		);
	}
}

/**
 * The run: every player whose birthday it is now in their own time zone. A run
 * that was missed or failed is made up for by the next one the same day.
 */
export async function runTitanGifts(
	now: Date,
	signal?: AbortSignal
): Promise<TitanGiftRunResult> {
	const result: TitanGiftRunResult = { failed: 0, given: 0 };
	const rule = await getBirthdayVoucher();
	if (!rule.enabled) {
		return result;
	}
	let after: ObjectId | null = null;
	while (!signal?.aborted) {
		// biome-ignore lint/performance/noAwaitInLoops: batched sweep over today's birthdays
		const batch: GiftProfile[] = await ProfileModel.find(
			{
				...birthdayDaysFilter(birthdayCandidates(now)),
				...(after ? { _id: { $gt: after } } : {}),
			},
			{ ...BIRTHDAY_PROJECTION, joinedAt: 1, steamId: 1, userId: 1 }
		)
			.sort({ _id: 1 })
			.limit(BATCH)
			.lean<GiftProfile[]>();
		if (batch.length === 0) {
			break;
		}
		after = batch.at(-1)?._id ?? null;
		for (const player of await dueOf(batch, now)) {
			// biome-ignore lint/performance/noAwaitInLoops: one small transaction per player keeps the run safe to repeat
			await countGift(player, rule, now, result);
		}
	}
	return result;
}
