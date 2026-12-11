// Quiet chat deletes: removals viewers are not told about one by one.
//
// Every chat line delete reaches the live feed (./feed.ts) as a change event,
// and the feed publishes it to every viewer and game server so the line
// disappears. That is right for a moderator removing a line, and wrong for
// the retention sweep, which removes up to 100,000 old lines a run that no
// viewer has on screen.
//
// A delete event carries only the line's id, so the sweep marks its deletes
// instead: one transaction writes a `quietDeletes` signal first, then deletes
// the lines. The change stream reports a transaction's writes together, in
// order, each with the transaction's session id and number; the feed sees the
// signal, then drops every delete of that same transaction. Deletes outside
// such a transaction (a moderator's) are published as before.
import {
	ChatMessageModel,
	ChatSignalModel,
	mongoose,
	QUIET_DELETES_SIGNAL,
} from "@hype/db";
import { withTransaction } from "@hype/db/lib/tx";

/** The transaction fields of a change stream event. */
export interface TransactionFields {
	lsid?: { id?: unknown };
	txnNumber?: unknown;
}

/**
 * The transaction a change belongs to, as "session:number", or null for a
 * write outside a transaction.
 */
export function transactionKey(change: TransactionFields): string | null {
	const session = change.lsid?.id;
	const number = change.txnNumber;
	if (
		session === undefined ||
		session === null ||
		number === undefined ||
		number === null
	) {
		return null;
	}
	const id =
		session instanceof mongoose.mongo.Binary
			? session.toString("hex")
			: String(session);
	return `${id}:${String(number)}`;
}

/**
 * Follows a change stream through quiet-delete transactions: `marked` takes
 * the `quietDeletes` signal, `publishes` tells whether a chat delete event is
 * passed on to viewers (always, unless it is part of the marked transaction).
 */
export function quietDeleteTracker() {
	let quiet: string | null = null;
	return {
		marked: (signal: TransactionFields): void => {
			quiet = transactionKey(signal);
		},
		publishes: (change: TransactionFields): boolean => {
			const transaction = transactionKey(change);
			return transaction === null || transaction !== quiet;
		},
	};
}

/**
 * Delete the chat lines `filter` matches without a live delete event per
 * line. Returns how many were deleted.
 */
export function deleteChatLinesQuietly(
	filter: Record<string, unknown>
): Promise<number> {
	return withTransaction(async (session) => {
		await ChatSignalModel.collection.insertOne(
			{ createdAt: new Date(), kind: QUIET_DELETES_SIGNAL },
			{ session }
		);
		const { deletedCount } = await ChatMessageModel.collection.deleteMany(
			filter,
			{ session }
		);
		return deletedCount;
	});
}
