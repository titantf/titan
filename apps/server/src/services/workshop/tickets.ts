// Voting tickets = InventoryItem stacks of StoreItem legacy 3698.
import { DomainError } from "@hype/contracts/errors";
import {
	InventoryItemModel,
	StoreItemModel,
	VOTING_TICKET_LEGACY_ITEM_ID,
} from "@hype/db";

import { spendFromStack } from "../inventory";
import { NOT_WRAPPED } from "../inventory/wrapped";
import { type ClientSession, type ObjectId, toObjectId } from "./common";

export class NoVotingTickets extends DomainError {
	declare readonly code: "NO_VOTING_TICKETS";
	readonly required: number;
	constructor(required: number) {
		super(
			400,
			"NO_VOTING_TICKETS",
			`You need ${required} voting ticket${required === 1 ? "" : "s"}`,
			{ required }
		);
		this.name = "NoVotingTickets";
		this.required = required;
	}
}

/** StoreItem _id of the voting ticket, or null when the catalog has none. */
export async function votingTicketItemId(
	session?: ClientSession | null
): Promise<ObjectId | null> {
	const item = await StoreItemModel.findOne(
		{ legacyId: VOTING_TICKET_LEGACY_ITEM_ID },
		{ _id: 1 },
		{ session }
	).lean();
	return item?._id ?? null;
}

/**
 * Legacy: SUM(item_quantity) FROM store_inventory WHERE item_id=3698 AND
 * steamid=me. A ticket wrapped as a present is not one to spend (#5009).
 */
export async function countVotingTickets(
	userId: string | ObjectId,
	session?: ClientSession | null
): Promise<number> {
	const itemId = await votingTicketItemId(session);
	if (!itemId) {
		return 0;
	}
	const [row] = await InventoryItemModel.aggregate<{ total: number }>([
		{ $match: { ...NOT_WRAPPED, itemId, userId: toObjectId(userId) } },
		{ $group: { _id: null, total: { $sum: "$quantity" } } },
	]).session(session ?? null);
	return row?.total ?? 0;
}

/**
 * Consume `count` tickets inside the caller's transaction, favourited ones
 * last. Each ticket is a guarded `$inc: -1` on a stack with quantity ≥ 1
 * (legacy deleted a whole row instead — fixed); emptied stacks are removed.
 * Throws NoVotingTickets.
 */
export async function consumeVotingTickets(
	userId: string | ObjectId,
	count: number,
	session: ClientSession
): Promise<void> {
	const itemId = await votingTicketItemId(session);
	if (!itemId) {
		throw new NoVotingTickets(count);
	}
	const owner = toObjectId(userId);
	for (let i = 0; i < count; i += 1) {
		// Through the item gateway: an emptied stack ends with a history entry.
		// biome-ignore lint/performance/noAwaitInLoops: each decrement must be guarded and sequential inside the transaction
		const spent = await spendFromStack(
			owner,
			itemId,
			{ event: "used", via: "tickets" },
			session
		);
		if (!spent) {
			throw new NoVotingTickets(count);
		}
	}
}
