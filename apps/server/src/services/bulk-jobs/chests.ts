// Bulk job "chests": every chest opens through openChest, with the odds, the
// Golden Key, the Chemistry Set and the records of a single opening.
import type { ChestResult } from "@hype/contracts/inventory";

import { nextChestIds } from "../inventory/chest-list";
import { openChest } from "../inventory/chests";
import { InventoryError } from "../inventory/errors";
import { openingPicker } from "./pick";
import type { BulkGain, BulkHandler } from "./types";

/** Chests that share one transaction, so one wait for the disk (#1467). */
const CHESTS_PER_GROUP = 10;

function gainsOf({ bonus, chemistrySet, ...main }: ChestResult) {
	// A Time Capsule gives two items (#935).
	const gains = (bonus ? [main, bonus] : [main]).map(
		({ item, level, unusual }): BulkGain => ({
			item,
			level,
			paint: item.paint,
			shiny: item.shiny,
			unusual,
			weaponName: item.weaponName,
		})
	);
	if (chemistrySet) {
		gains.push({ bonus: true, item: chemistrySet });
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
		const origin = { auto: Boolean(job.autoAt) };
		const results: ChestResult[] = [];
		for (const id of ids) {
			// biome-ignore lint/performance/noAwaitInLoops: one transaction runs one query at a time
			results.push(await openChest(owner, id, origin, session));
		}
		return { gains: results.flatMap(gainsOf), results };
	},
};
