// Bulk job "chests": every chest opens through openChest, with the odds, the
// Golden Key, the Chemistry Set and the records of a single opening.
import type { ChestResult } from "@hype/contracts/inventory";
import { InventoryItemModel, StoreItemModel } from "@hype/db";

import { nextChestIds } from "../inventory/chest-list";
import { openChest } from "../inventory/chests";
import { InventoryError } from "../inventory/errors";
import { serverOf } from "./auto-opened";
import { openingPicker } from "./pick";
import type { BulkGain, BulkHandler, Session } from "./types";

/** Chests that share one transaction, so one wait for the disk (#1467). */
const CHESTS_PER_GROUP = 10;

/** The chests of `ids` by name: the level-up panel names the one it waits for (#7029). */
async function namesOf(
	ids: readonly string[],
	session: Session
): Promise<Map<string, string>> {
	const rows = await InventoryItemModel.find(
		{ _id: { $in: ids } },
		{ itemId: 1 },
		{ session }
	).lean<{ _id: unknown; itemId: unknown }[]>();
	const items = await StoreItemModel.find(
		{ _id: { $in: rows.map(({ itemId }) => itemId) } },
		{ name: 1 },
		{ session }
	).lean<{ _id: unknown; name: string }[]>();
	const names = new Map(items.map(({ _id, name }) => [String(_id), name]));
	return new Map(
		rows.map(({ _id, itemId }) => [
			String(_id),
			names.get(String(itemId)) ?? "Chest",
		])
	);
}

function gainsOf(
	{ bonus, chemistrySet, ...main }: ChestResult,
	from: string | undefined
) {
	// A Time Capsule gives two items (#935).
	const gains = (bonus ? [main, bonus] : [main]).map(
		({ item, level, unusual }): BulkGain => ({
			from,
			item,
			level,
			paint: item.paint,
			shiny: item.shiny,
			unusual,
			weaponName: item.weaponName,
		})
	);
	if (chemistrySet) {
		gains.push({ bonus: true, from, item: chemistrySet });
	}
	return gains;
}

export const chestsHandler: BulkHandler = {
	groupSize: CHESTS_PER_GROUP,
	paid: true,
	picker: ({ userId }) =>
		openingPicker((count, itemId) => nextChestIds(userId, count, 0, itemId)),
	refused: (error): error is InventoryError => error instanceof InventoryError,
	async work(job, owner, ids, session) {
		const origin = {
			auto: Boolean(job.autoAt),
			// Everyone there reads what the chest gave (./auto.ts).
			saidOn: job.autoAt ? await serverOf(owner.steamId, session) : null,
		};
		// Read first: an opened chest is gone.
		const names = job.autoAt ? await namesOf(ids, session) : null;
		const gains: BulkGain[] = [];
		const results: ChestResult[] = [];
		for (const id of ids) {
			// biome-ignore lint/performance/noAwaitInLoops: one transaction runs one query at a time
			const result = await openChest(owner, id, origin, session);
			results.push(result);
			gains.push(...gainsOf(result, names?.get(id)));
		}
		return { gains, results };
	},
};
