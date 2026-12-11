// Matching: the confirmed players are shuffled into ONE cycle (each gives to
// the next), from a seed stored on the event so staff can replay the draw.
// A cycle of 3 or more means nobody draws themselves and nobody gives to the
// player who gives to them.
//
// Titan has no block or mute list between players today, so there is nothing
// to avoid when matching; if one is added, filter the cycle here.
import { SANTA_MIN_PLAYERS } from "@hype/contracts/secret-santa";
import {
	SecretSantaEntryModel,
	SecretSantaEventModel,
	SecretSantaThreadModel,
} from "@hype/db";
import { generateServerSeed, rollInt } from "@hype/db/lib/fair";
import { withTransaction } from "@hype/db/lib/tx";
import type { EntryDoc, EventDoc, ObjectId } from "./common";
import { santaNotify, utcLabel } from "./common";

/**
 * Fisher-Yates over the ids in ascending order; swap `i` uses
 * rollInt(seed, "secret-santa:<year>", i, i + 1) (HMAC-SHA256, lib/fair).
 * Same seed, same players: same cycle.
 */
export function buildCycle(
	userIds: string[],
	seed: string,
	year: number
): string[] {
	const order = [...new Set(userIds)].sort();
	const label = `secret-santa:${year}`;
	for (let i = order.length - 1; i > 0; i -= 1) {
		const j = rollInt(seed, label, i, i + 1);
		[order[i], order[j]] = [order[j] as string, order[i] as string];
	}
	return order;
}

export interface Pair {
	recipient: string;
	santa: string;
}

/** Each player gives to the next one in the cycle (the last to the first). */
export function cyclePairs(order: string[]): Pair[] {
	if (order.length < 2) {
		return [];
	}
	return order.map((santa, i) => ({
		recipient: order[(i + 1) % order.length] as string,
		santa,
	}));
}

/**
 * Re-link the cycle over the players who gave: the order is kept, players
 * who gave nothing drop out, and each remaining giver gives to the next
 * remaining one. One giver left: nobody to give to (`solo`).
 */
export function relinkCycle(
	order: string[],
	gave: ReadonlySet<string>
): { pairs: Pair[]; solo: string | null } {
	const givers = order.filter((id) => gave.has(id));
	if (givers.length === 1) {
		return { pairs: [], solo: givers[0] as string };
	}
	return { pairs: cyclePairs(givers), solo: null };
}

export type MatchResult =
	| { status: "skipped" }
	| { status: "cancelled"; confirmed: number }
	| { status: "matched"; dropped: number; players: number };

/**
 * The match job (at `confirmClosesAt`): players who did not confirm are
 * dropped without penalty, the rest are matched. Fewer than 3: the event is
 * cancelled with a notice. Claims the event first (`matchedAt`), so a second
 * run changes nothing.
 */
export function runMatch(eventId: ObjectId, now: Date): Promise<MatchResult> {
	return withTransaction(async (session) => {
		const seed = generateServerSeed();
		const event = await SecretSantaEventModel.findOneAndUpdate(
			{
				_id: eventId,
				confirmClosesAt: { $lte: now },
				matchedAt: null,
				status: "active",
			},
			{ $set: { matchedAt: now, seed } },
			{ returnDocument: "after", session }
		).lean<EventDoc>();
		if (!event) {
			return { status: "skipped" as const };
		}
		const dropped = await SecretSantaEntryModel.updateMany(
			{ eventId, state: "joined" },
			{ $set: { state: "dropped" } },
			{ session }
		);
		const confirmed = await SecretSantaEntryModel.find(
			{ eventId, state: "confirmed" },
			{ userId: 1 },
			{ session }
		).lean<Pick<EntryDoc, "_id" | "userId">[]>();
		if (confirmed.length < SANTA_MIN_PLAYERS) {
			const reason = `Fewer than ${SANTA_MIN_PLAYERS} players confirmed.`;
			await SecretSantaEventModel.updateOne(
				{ _id: eventId },
				{
					$set: { cancelledAt: now, cancelReason: reason, status: "cancelled" },
				},
				{ session }
			);
			await santaNotify(
				confirmed.map((e) => ({
					message: `Secret Santa ${event.year} was cancelled: fewer than ${SANTA_MIN_PLAYERS} players confirmed. Nothing was taken from your inventory.`,
					recipientId: e.userId,
					title: "Secret Santa cancelled",
					type: "santa.cancelled",
				})),
				session
			);
			return { confirmed: confirmed.length, status: "cancelled" as const };
		}
		const order = buildCycle(
			confirmed.map((e) => String(e.userId)),
			seed,
			event.year
		);
		const pairs = cyclePairs(order);
		const santaOf = new Map(pairs.map((p) => [p.recipient, p.santa]));
		await SecretSantaEntryModel.bulkWrite(
			pairs.map((pair, index) => ({
				updateOne: {
					filter: { eventId, state: "confirmed", userId: pair.santa },
					update: {
						$set: {
							order: index,
							originalRecipientId: pair.recipient,
							recipientId: pair.recipient,
							santaId: santaOf.get(pair.santa),
							state: "matched",
						},
					},
				},
			})),
			{ session }
		);
		await SecretSantaThreadModel.insertMany(
			pairs.map((pair) => ({
				eventId,
				recipientId: pair.recipient,
				santaId: pair.santa,
			})),
			{ session }
		);
		await santaNotify(
			order.map((userId) => ({
				message: `You have been matched. See who you are giving to and wrap your gift before ${utcLabel(event.giftDeadlineAt)}.`,
				recipientId: userId,
				title: "Secret Santa: you have been matched",
				type: "santa.matched",
			})),
			session
		);
		return {
			dropped: dropped.modifiedCount,
			players: order.length,
			status: "matched" as const,
		};
	});
}
