// Lottery play (legacy buy_ticket.php, contribute_items.php): lucky-coin
// ticket purchases and inventory item contributions to the open lottery.
import {
	LOTTERY_RULES,
	LotteryItemModel,
	LotteryModel,
	LotteryTicketModel,
	ProfileModel,
} from "@hype/db";
import { withTransaction } from "@hype/db/lib/tx";
import { debit, InsufficientFunds } from "@hype/db/lib/wallet";

import { ACTIVITY_TYPES, recordActivity } from "./common";
import { CasinoError, isDuplicateKey } from "./errors";
import { lockRefOf } from "./lottery";
import { holdItems } from "./round-holds";

/* -------------------------------- tickets --------------------------------- */

export interface BuyTicketsResult {
	luckycoins: number;
	purchased: number[];
	/** Numbers in the range that someone already owned (legacy "purchased"/skipped count). */
	taken: number[];
}

/**
 * Buy `amount` consecutive ticket numbers starting at `start` for 1 lucky coin
 * each. Numbers already owned by anyone are skipped (legacy behaviour). The
 * debit, ticket inserts (unique per lottery+number) and counter update commit
 * atomically; a concurrent buyer of the same number makes the whole batch
 * retry with fresh availability.
 */
export async function buyTickets(
	user: { id: string; steamId?: string | null },
	input: { lotteryId: string; start: number; amount: number }
): Promise<BuyTicketsResult> {
	const { start, amount } = input;
	if (!Number.isInteger(start) || start < 1) {
		throw new CasinoError(400, "ZERO", "Ticket 0 cannot be bought.");
	}
	if (
		!Number.isInteger(amount) ||
		amount < 1 ||
		amount > LOTTERY_RULES.maxBatch
	) {
		throw new CasinoError(
			400,
			"INVALID_AMOUNT",
			`You can buy between 1 and ${LOTTERY_RULES.maxBatch} tickets at once.`
		);
	}
	const end = start + amount - 1;
	if (end > LOTTERY_RULES.maxTicket) {
		throw new CasinoError(400, "INVALID_TICKET", "Ticket number too high.");
	}
	for (let attempt = 0; ; attempt += 1) {
		try {
			// biome-ignore lint/performance/noAwaitInLoops: retry on a concurrent purchase of the same number
			return await withTransaction(async (session) => {
				const lottery = await LotteryModel.findOne(
					{ _id: input.lotteryId, status: "open" },
					{ _id: 1 },
					{ session }
				).lean();
				if (!lottery) {
					throw new CasinoError(
						409,
						"LOTTERY_ENDED",
						"This lottery has already ended! Please refresh for the next one."
					);
				}
				const existing = await LotteryTicketModel.find(
					{ lotteryId: lottery._id, ticket: { $gte: start, $lte: end } },
					{ _id: 0, ticket: 1 },
					{ session }
				).lean();
				const taken = new Set(existing.map((t) => t.ticket));
				const free: number[] = [];
				for (let n = start; n <= end; n += 1) {
					if (!taken.has(n)) {
						free.push(n);
					}
				}
				if (free.length === 0) {
					const profile = await ProfileModel.findOne(
						{ userId: user.id },
						{ luckycoins: 1 },
						{ session }
					).lean();
					return {
						luckycoins: profile?.luckycoins ?? 0,
						purchased: [],
						taken: [...taken].sort((a, b) => a - b),
					};
				}
				const luckycoins = await debit(
					user.id,
					"luckycoins",
					free.length * LOTTERY_RULES.ticketCost,
					{
						meta: { count: free.length, start },
						reason: "casino.lottery.tickets",
						ref: { id: lottery._id, type: "Lottery" },
						session,
					}
				);
				const now = new Date();
				await LotteryTicketModel.insertMany(
					free.map((ticket) => ({
						createdAt: now,
						lotteryId: lottery._id,
						steamId: user.steamId ?? undefined,
						ticket,
						userId: user.id,
					})),
					{ ordered: true, session }
				);
				const counted = await LotteryModel.updateOne(
					{ _id: lottery._id, status: "open" },
					{ $inc: { ticketCount: free.length } },
					{ session }
				);
				if (counted.modifiedCount !== 1) {
					throw new CasinoError(
						409,
						"LOTTERY_ENDED",
						"This lottery has ended."
					);
				}
				return {
					luckycoins,
					purchased: free,
					taken: [...taken].sort((a, b) => a - b),
				};
			});
		} catch (error) {
			if (isDuplicateKey(error) && attempt < 3) {
				continue;
			}
			if (isDuplicateKey(error)) {
				throw CasinoError.wrap(
					error,
					409,
					"TICKET_TAKEN",
					"Those tickets were just bought by someone else."
				);
			}
			if (error instanceof InsufficientFunds) {
				throw CasinoError.wrap(
					error,
					400,
					"INSUFFICIENT",
					"You do not have enough lucky coins.",
					{ required: error.required }
				);
			}
			throw error;
		}
	}
}

/**
 * Lowest gap in the sold ticket numbers (legacy: first number after which a
 * gap starts, or the highest sold number when contiguous; 0 when none sold).
 */
/* ------------------------------ contributions ----------------------------- */

/**
 * Pool inventory items into the open lottery (contribute_items.php). The
 * lottery holds the items (they leave the inventory) and the pot grows by
 * their catalog price. Does not change winning chances. Atomic; a
 * stale/foreign item aborts everything.
 */
export async function contributeItems(
	user: { id: string; steamId?: string | null },
	input: { lotteryId: string; itemIds: string[] }
) {
	const result = await withTransaction(async (session) => {
		const lottery = await LotteryModel.findOne(
			{ _id: input.lotteryId, status: "open" },
			{ _id: 1, number: 1 },
			{ session }
		).lean();
		if (!lottery) {
			throw new CasinoError(
				409,
				"LOTTERY_ENDED",
				"This lottery has already ended! Please refresh for the next one."
			);
		}
		const items = await holdItems(
			user.id,
			input.itemIds,
			lockRefOf(lottery),
			session
		);
		const sum = items.reduce((acc, i) => acc + i.price, 0);
		const now = new Date();
		await LotteryItemModel.insertMany(
			items.map((i) => ({
				bankItemId: i.id,
				createdAt: now,
				lotteryId: lottery._id,
				price: i.price,
				source: "contribution",
				steamId: user.steamId ?? undefined,
				userId: user.id,
			})),
			{ session }
		);
		const updated = await LotteryModel.findOneAndUpdate(
			{ _id: lottery._id, status: "open" },
			{ $inc: { itemCount: items.length, pot: sum } },
			{ returnDocument: "after", session }
		).lean();
		if (!updated) {
			throw new CasinoError(409, "LOTTERY_ENDED", "This lottery has ended.");
		}
		await recordActivity(
			{
				actorId: user.id,
				payload: { items: items.length, sum },
				refId: lottery._id,
				refType: "Lottery",
				type: ACTIVITY_TYPES.lotteryContribution,
			},
			session
		);
		return { items: items.length, pot: updated.pot, sum };
	});
	return result;
}
