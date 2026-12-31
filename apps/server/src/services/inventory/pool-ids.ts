// The items a random pick can draw (./items `pickRandomItem`). A transaction
// reads one snapshot, so the list of a pool is the same for all of it: opening
// many chests of one kind reads the pool once per transaction, not twice for
// every chest (#5065).
import { StoreItemModel } from "@hype/db";

import type { ClientSession, StoreItemDoc } from "./items";

type ItemId = StoreItemDoc["_id"];

const pools = new WeakMap<ClientSession, Map<string, Promise<ItemId[]>>>();

/** A filter as text; plain JSON drops what a regular expression says. */
const keyOf = (filter: Record<string, unknown>): string =>
	JSON.stringify(filter, (_key, value: unknown) =>
		value instanceof RegExp ? String(value) : value
	);

async function readPool(
	filter: Record<string, unknown>,
	session?: ClientSession
): Promise<ItemId[]> {
	const rows = await StoreItemModel.find(
		filter,
		{ _id: 1 },
		// The whole pool in one answer; the default stops after 101 rows.
		{ batchSize: 5000, session }
	).lean<{ _id: ItemId }[]>();
	return rows.map(({ _id }) => _id);
}

/** The ids of the items `filter` matches, read once per transaction. */
export function poolIds(
	filter: Record<string, unknown>,
	session?: ClientSession
): Promise<ItemId[]> {
	if (!session?.inTransaction()) {
		return readPool(filter, session);
	}
	const known = pools.get(session) ?? new Map<string, Promise<ItemId[]>>();
	pools.set(session, known);
	const key = keyOf(filter);
	const kept = known.get(key);
	if (kept) {
		return kept;
	}
	const ids = readPool(filter, session);
	known.set(key, ids);
	// `withTransaction` tries again on the same session: a read that failed is
	// not the answer of the next try (#5170).
	ids.catch(() => known.delete(key));
	return ids;
}
