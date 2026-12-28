// Closing the poker tables (#848), also in the middle of a hand: every coin in
// the stacks and in the pots goes back to whoever brought it there, and all
// chairs are free. For the weekly Lucky Coins reset
// (../coinflip/return-held-coins.ts) and, but for the tables staff try the game
// at, while the flag `poker` is off (../../jobs/poker-play.ts).
import { adminRoleQuery } from "@hype/auth/role-rank";
import { POKER_TABLES, type PokerTable } from "@hype/contracts/poker-rules";
import {
	CasinoTableRoundModel,
	CasinoTableSeatModel,
	CasinoTableStackModel,
	NotificationModel,
	UserModel,
} from "@hype/db";

import { Failures } from "../../lib/failures";
import { returnCoins } from "../coinflip/escrow";
import { load, openRound } from "./poker-rounds";
import { pokerRef, step, touchTable } from "./poker-stacks";
import type { ObjectId, Session } from "./types";

interface Owed {
	coins: number;
	refId: ObjectId;
	userId: ObjectId;
}

/** Each player once: the stack, and what is in the pots of an open hand. */
function owedTo(
	rows: readonly { _id: ObjectId; coins: number; userId: ObjectId }[]
): Owed[] {
	const owed = new Map<string, Owed>();
	for (const { _id, coins, userId } of rows) {
		const key = String(userId);
		const before = owed.get(key);
		owed.set(key, {
			coins: (before?.coins ?? 0) + coins,
			refId: before?.refId ?? _id,
			userId,
		});
	}
	return [...owed.values()].filter(({ coins }) => coins > 0);
}

/** Asked in the transaction that would close the table: true leaves it open. */
type Keep = (users: ObjectId[], session: Session) => Promise<boolean>;

/**
 * A table of admins and nobody else, who can still play while the flag is off
 * (`requireFlagOrStaff`). One player with coins on it, and it is not.
 */
export const isStaffTable: Keep = async (users, session) => {
	const ids = [...new Map(users.map((id) => [String(id), id])).values()];
	const staff = await UserModel.countDocuments(
		{ _id: { $in: ids }, role: adminRoleQuery() },
		{ session }
	);
	return staff === ids.length;
};

/** False when nobody was at the table, or `keep` left it open. */
async function closeTable(
	table: PokerTable,
	now: Date,
	message: string,
	keep: Keep | undefined,
	session: Session
): Promise<boolean> {
	const loaded = await load({ table }, session);
	if (!loaded) {
		return false;
	}
	const { round, seats, stacks } = loaded;
	if (seats.length + stacks.length === 0) {
		return false;
	}
	const users = [...stacks, ...seats].map(({ userId }) => userId);
	if (await keep?.(users, session)) {
		return false;
	}
	// The stacks first: they are what the coins of a player are booked on.
	const owed = owedTo([...stacks, ...seats]);
	for (const { coins, refId, userId } of owed) {
		// biome-ignore lint/performance/noAwaitInLoops: one session, one write at a time
		await returnCoins(pokerRef(refId), userId, coins, session);
	}
	await CasinoTableStackModel.deleteMany(
		{ _id: { $in: stacks.map((stack) => stack._id) } },
		{ session }
	);
	await NotificationModel.insertMany(
		owed.map(({ userId }) => ({
			category: "casino" as const,
			createdAt: now,
			message,
			payload: { href: "/arcade/poker" },
			recipientId: userId,
			title: "Your Lucky Coins from the poker table",
			type: "poker.refunded",
		})),
		{ session }
	);
	if (seats.length === 0) {
		await touchTable(table, now, session);
		return true;
	}
	const end = { $set: { settledAt: now, status: "refunded" as const } };
	await CasinoTableSeatModel.updateMany(
		{ roundId: round._id, status: "open" },
		end,
		{ session }
	);
	await CasinoTableRoundModel.updateOne(
		{ _id: round._id, status: "open" },
		end,
		{ session }
	);
	// Everybody starts new, and so do the button and the blinds.
	await openRound(table, session, now, null);
	return true;
}

/**
 * Give every coin at the poker tables back; how many tables were closed.
 * Without `keep` that is every table. A table that fails does not stop the
 * others; the call throws after them.
 */
export async function refundPokerTables(
	now: Date,
	message: string,
	keep?: Keep
): Promise<number> {
	const failures = new Failures();
	let closed = 0;
	for (const table of POKER_TABLES) {
		// biome-ignore lint/performance/noAwaitInLoops: one transaction per table
		const done = await failures.run(
			{ action: "casino.poker_refund_failed", table },
			() => step((s) => closeTable(table, now, message, keep, s))
		);
		closed += done ? 1 : 0;
	}
	failures.throwIfAny("poker tables could not be closed");
	return closed;
}
