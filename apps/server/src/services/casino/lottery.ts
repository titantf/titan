// Weekly lottery lifecycle (legacy draw_lottery.php, lottery_report.php):
// opening rounds, the weekly draw and the lucky-coin reset. Ticket purchases / contributions live in lottery-play.ts,
// read models in lottery-reads.ts.
import {
	LedgerEntryModel,
	type Lottery,
	LotteryItemModel,
	LotteryModel,
	LotteryTicketModel,
	NotificationModel,
	ProfileModel,
} from "@hype/db";
import {
	generateClientSeed,
	generateServerSeed,
	hashSeed,
	rollInt,
} from "@hype/db/lib/fair";
import { withTransaction } from "@hype/db/lib/tx";
import { formatUtcDateTime } from "@hype/db/lib/utc-week";
import { applyDeltas } from "@hype/db/lib/wallet";

import { logEvent } from "../../lib/request-log";
import { tryReturnHeldCoins } from "../coinflip/return-held-coins";
import {
	ACTIVITY_TYPES,
	announce,
	dollars,
	nextRoundNumber,
	nextSunday,
	recordActivity,
	recordDailyReport,
	siteUrl,
} from "./common";
import { isDuplicateKey } from "./errors";
import { dropTicketsThatCannotWin } from "./giveaway-entrants";
import { awardRoundItems, reholdItems } from "./round-holds";
import type { ObjectId, Session } from "./types";

export type LotteryDoc = Lottery & { _id: ObjectId };

export const lockRefOf = (lottery: { _id: ObjectId }) => ({
	refId: lottery._id,
	refType: "Lottery",
});

/* ------------------------------ lifecycle --------------------------------- */

export async function createLottery(
	session: Session,
	now = new Date()
): Promise<LotteryDoc> {
	const number = await nextRoundNumber("seq:lottery", session);
	const serverSeed = generateServerSeed();
	const [doc] = await LotteryModel.create(
		[
			{
				clientSeed: generateClientSeed(),
				drawAt: nextSunday(now),
				number,
				serverSeed,
				serverSeedHash: hashSeed(serverSeed),
				startedAt: now,
				status: "open",
			},
		],
		{ session }
	);
	if (!doc) {
		throw new Error("createLottery: insert failed");
	}
	return doc.toObject() as LotteryDoc;
}

/** The open lottery; creates the first one if none exists. */
export async function ensureOpenLottery(): Promise<LotteryDoc> {
	const open = await LotteryModel.findOne({
		status: "open",
	}).lean<LotteryDoc>();
	if (open) {
		return open;
	}
	try {
		return await withTransaction((session) => createLottery(session));
	} catch (error) {
		if (isDuplicateKey(error)) {
			const again = await LotteryModel.findOne({
				status: "open",
			}).lean<LotteryDoc>();
			if (again) {
				return again;
			}
		}
		throw error;
	}
}

/* ---------------------------------- draw ---------------------------------- */

/** Provably fair winning index among `ticketCount` tickets sorted by number. */
export const lotteryWinningIndex = (
	serverSeed: string,
	clientSeed: string,
	number: number,
	ticketCount: number
) => rollInt(serverSeed, clientSeed, number, ticketCount);

export interface DrawResult {
	lotteryNumber: number;
	nextNumber: number;
	pot: number;
	winner: { userId: string; ticket: number } | null;
}

/**
 * Draw one due lottery (draw_lottery.php). Idempotent: only an `open` lottery
 * whose `drawAt` has passed is drawn, guarded by a status CAS.
 */
async function drawLottery(
	lotteryId: ObjectId,
	now: Date
): Promise<DrawResult | null> {
	return await withTransaction(async (session) => {
		const lottery = await LotteryModel.findOneAndUpdate(
			{ _id: lotteryId, drawAt: { $lte: now }, status: "open" },
			{ $set: { endedAt: now, status: "drawn" } },
			{ returnDocument: "after", session }
		)
			.select("+serverSeed")
			.lean<LotteryDoc>();
		if (!lottery) {
			return null;
		}
		const ref = lockRefOf(lottery);
		await dropTicketsThatCannotWin(lottery._id, now, session);
		const ticketCount = await LotteryTicketModel.countDocuments(
			{ lotteryId: lottery._id },
			{ session }
		);
		const next = await createLottery(session, now);
		const items = await LotteryItemModel.find(
			{ lotteryId: lottery._id },
			{ bankItemId: 1 },
			{ session }
		).lean();
		const heldIds = items.map((i) => i.bankItemId);

		if (ticketCount === 0) {
			// Nobody who can win played: roll the items AND the pot over into the next lottery
			// (legacy intended this but updated a non-existent table).
			await LotteryItemModel.updateMany(
				{ lotteryId: lottery._id },
				{ $set: { lotteryId: next._id } },
				{ session }
			);
			await reholdItems(heldIds, ref, lockRefOf(next), session);
			await LotteryModel.updateOne(
				{ _id: next._id },
				{ $inc: { itemCount: items.length, pot: lottery.pot } },
				{ session }
			);
			await LotteryModel.updateOne(
				{ _id: lottery._id },
				{ $set: { rolledOverTo: next._id, ticketCount: 0 } },
				{ session }
			);
			await recordActivity(
				{
					payload: { number: lottery.number, pot: lottery.pot, ticket: 0 },
					refId: lottery._id,
					refType: "Lottery",
					type: ACTIVITY_TYPES.lotteryDrawn,
				},
				session
			);
			return {
				lotteryNumber: lottery.number,
				nextNumber: next.number,
				pot: lottery.pot,
				winner: null,
			};
		}

		const index = lotteryWinningIndex(
			lottery.serverSeed,
			lottery.clientSeed,
			lottery.number,
			ticketCount
		);
		const winning = await LotteryTicketModel.findOne(
			{ lotteryId: lottery._id },
			{ steamId: 1, ticket: 1, userId: 1 },
			{ session }
		)
			.sort({ ticket: 1 })
			.skip(index)
			.lean();
		if (!winning) {
			throw new Error("drawLottery: winning ticket not found");
		}
		// The pot goes to the winner's inventory and reaches the found-items
		// inbox; "You have won" below is the notice.
		await awardRoundItems(
			ref,
			{ steamId: winning.steamId, userId: winning.userId },
			session,
			{ method: "reward", silent: true }
		);
		await LotteryModel.updateOne(
			{ _id: lottery._id },
			{
				$set: {
					ticketCount,
					winnerId: winning.userId,
					winnerSteamId: winning.steamId,
					winningTicket: winning.ticket,
				},
			},
			{ session }
		);
		await NotificationModel.create(
			[
				{
					category: "casino",
					message: `You have won $${dollars(lottery.pot, 2)} with ticket number ${winning.ticket}.`,
					payload: {
						href: `/arcade/lottery/history?q=%23${lottery.number}`,
						lottery: lottery.number,
						lotteryId: String(lottery._id),
					},
					recipientId: winning.userId,
					title: `Lottery #${lottery.number}`,
					type: "casino.lottery.won",
				},
			],
			{ session }
		);
		await recordActivity(
			{
				actorId: winning.userId,
				payload: {
					number: lottery.number,
					pot: lottery.pot,
					ticket: winning.ticket,
				},
				refId: lottery._id,
				refType: "Lottery",
				type: ACTIVITY_TYPES.lotteryDrawn,
			},
			session
		);
		return {
			lotteryNumber: lottery.number,
			nextNumber: next.number,
			pot: lottery.pot,
			winner: { ticket: winning.ticket, userId: String(winning.userId) },
		};
	});
}

/** Coins that come back from a game were in the wallet before, so not earned. */
const RETURNED = /^casino\.[a-z]+\.returned$/;

/** The lucky coins a player received since `since`, without returned stakes. */
async function earnedSince(
	userId: ObjectId,
	since: Date,
	session: Session
): Promise<number> {
	const rows = await LedgerEntryModel.find(
		{
			createdAt: { $gte: since },
			currency: "luckycoins",
			delta: { $gt: 0 },
			reason: { $not: RETURNED },
			userId,
		},
		{ delta: 1 },
		{ session }
	).lean();
	return rows.reduce((sum, row) => sum + row.delta, 0);
}

/**
 * Zero one profile's lucky coins with a ledger row. The read and the debit run
 * in one transaction, so a concurrent spend (ticket purchase, safe attempt)
 * either commits first and is seen here, or conflicts and this retries with
 * the fresh balance — the reset can never be skipped by a race.
 * A later try of a reset that began at `since` leaves the coins earned since.
 */
function zeroLuckyCoins(
	profileId: ObjectId,
	lotteryId: ObjectId,
	since: Date | null
): Promise<boolean> {
	return withTransaction(async (session) => {
		const profile = await ProfileModel.findOne(
			{ _id: profileId, luckycoins: { $gt: 0 } },
			{ luckycoins: 1, userId: 1 },
			{ session }
		).lean();
		if (!profile) {
			return false;
		}
		const kept = since ? await earnedSince(profile.userId, since, session) : 0;
		const taken = profile.luckycoins - kept;
		if (taken <= 0) {
			return false;
		}
		await applyDeltas(
			profile.userId,
			{ luckycoins: -taken },
			{
				reason: "casino.lottery.reset",
				ref: { id: lotteryId, type: "Lottery" },
				session,
			}
		);
		return true;
	});
}

export interface LuckyCoinReset {
	failed: number;
	reset: number;
}

/** Empty every wallet of lucky coins, one ledgered transaction per profile. */
async function emptyWallets(
	lotteryId: ObjectId,
	since: Date | null
): Promise<LuckyCoinReset> {
	let reset = 0;
	let failed = 0;
	let lastId: ObjectId | null = null;
	for (;;) {
		const filter: Record<string, unknown> = { luckycoins: { $gt: 0 } };
		if (lastId) {
			filter._id = { $gt: lastId };
		}
		// biome-ignore lint/performance/noAwaitInLoops: batched sweep
		const batch = await ProfileModel.find(filter, { _id: 1 })
			.sort({ _id: 1 })
			.limit(200)
			.lean();
		const last = batch.at(-1);
		if (!last) {
			break;
		}
		lastId = last._id;
		const results = await Promise.allSettled(
			batch.map((p) => zeroLuckyCoins(p._id, lotteryId, since))
		);
		for (const [i, r] of results.entries()) {
			if (r.status === "rejected") {
				failed += 1;
				logEvent(
					"warn",
					{
						action: "casino.lucky_coin_reset_failed",
						profileId: String(batch[i]?._id),
					},
					r.reason
				);
			} else if (r.value) {
				reset += 1;
			}
		}
	}
	return { failed, reset };
}

/** Note when the reset of this lottery began; a later try gets that time. */
async function beginReset(
	lotteryId: ObjectId
): Promise<{ returned: boolean; since: Date | null }> {
	const first = await LotteryModel.updateOne(
		{ _id: lotteryId, luckyCoinsResetStartedAt: { $exists: false } },
		{ $set: { luckyCoinsResetStartedAt: new Date() } }
	);
	if (first.modifiedCount > 0) {
		return { returned: false, since: null };
	}
	const lottery = await LotteryModel.findById(lotteryId, {
		luckyCoinsResetStartedAt: 1,
		luckyCoinsReturnedAt: 1,
	}).lean();
	return {
		returned: Boolean(lottery?.luckyCoinsReturnedAt),
		since: lottery?.luckyCoinsResetStartedAt ?? null,
	};
}

/**
 * Reset every player's lucky coins after a draw (legacy UPDATE user SET
 * luckycoins = 0). Coins that wait in a coinflip or the super jackpot go back
 * to their players first; a second round catches a game that was started while
 * the wallets were being emptied. The lottery is marked `luckyCoinsResetAt`
 * only when every profile was reset; otherwise the next job run retries, takes
 * only the coins from before the first try, and ends no games a second time.
 * A game that could not be ended counts as failed and goes on by its own rules.
 */
export async function resetLuckyCoins(
	lotteryId: ObjectId
): Promise<LuckyCoinReset> {
	const { returned, since } = await beginReset(lotteryId);
	if (!returned) {
		await tryReturnHeldCoins();
	}
	let { failed, reset } = await emptyWallets(lotteryId, since);
	const ended = returned ? 0 : await tryReturnHeldCoins();
	if (ended !== 0) {
		const again = await emptyWallets(lotteryId, since);
		failed += again.failed;
		reset += again.reset;
	}
	if (ended === null) {
		failed += 1;
	}
	const now = new Date();
	await LotteryModel.updateOne(
		{ _id: lotteryId },
		{
			$set:
				failed === 0
					? { luckyCoinsResetAt: now }
					: { luckyCoinsReturnedAt: now },
		}
	);
	return { failed, reset };
}

/** Job body: draw every due lottery, reset lucky coins, ensure one is open. */
export async function drawDueLotteries(now = new Date()) {
	const results: DrawResult[] = [];
	const due = await LotteryModel.find(
		{ drawAt: { $lte: now }, status: "open" },
		{ _id: 1 }
	).lean();
	for (const l of due) {
		// biome-ignore lint/performance/noAwaitInLoops: one draw at a time
		const result = await drawLottery(l._id, now);
		if (result) {
			results.push(result);
			announce({
				color: 0x7a_1f_de,
				description: `**The previous lottery has concluded with a total prize pool of $${dollars(result.pot)}.**\nA new lottery has started, earn lucky coins by playing on the servers and spend them on lottery tickets before it draws on ${formatUtcDateTime(nextSunday(now))}.`,
				title: `Lottery #${result.lotteryNumber}`,
				url: siteUrl("/arcade/lottery"),
			});
		}
	}
	// Lucky coin reset (also completes a reset interrupted by a crash).
	const pendingReset = await LotteryModel.find(
		{
			legacyId: { $exists: false },
			luckyCoinsResetAt: { $exists: false },
			status: "drawn",
		},
		{ _id: 1 }
	).lean();
	let resetProfiles = 0;
	let resetFailures = 0;
	for (const l of pendingReset) {
		// biome-ignore lint/performance/noAwaitInLoops: sequential sweep
		const r = await resetLuckyCoins(l._id);
		resetProfiles += r.reset;
		resetFailures += r.failed;
	}
	await ensureOpenLottery();
	return { drawn: results, resetFailures, resetProfiles };
}

/** lottery_report.php: activity + Discord status, once per UTC day (skipped on Sundays, draw day). */
export async function lotteryReport(now = new Date()) {
	if (now.getUTCDay() === 0) {
		return null;
	}
	const lottery = await ensureOpenLottery();
	const key = await recordDailyReport(now, {
		payload: {
			number: lottery.number,
			pot: lottery.pot,
			tickets: lottery.ticketCount,
		},
		refId: lottery._id,
		refType: "Lottery",
		type: ACTIVITY_TYPES.lotteryReport,
	});
	const embed = {
		color: 0xcf_73_36,
		description: `Lottery #${lottery.number.toLocaleString("en-US")} currently has $${dollars(lottery.pot)} with a total of ${lottery.ticketCount.toLocaleString("en-US")} tickets. Earn lucky coins by playing on the servers and spend them on lottery tickets before it draws on ${formatUtcDateTime(lottery.drawAt)}.`,
		title: "Lottery Report",
		url: siteUrl("/arcade/lottery"),
	};
	announce(embed, key);
	return lottery;
}
