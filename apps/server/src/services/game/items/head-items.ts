// The heads of robots and bosses (#883, #4163, #4593) as catalog items before
// anybody has one: the collection book shows every head there is, so a section
// a player finished does not grow when somebody finds a new one.
import { StoreItemModel } from "@hype/db";
import { isDuplicateKeyError } from "@hype/db/lib/errors";

import { allHeadLooks, headDefinition } from "./heads";

/**
 * Adds the heads the catalog does not have; the others keep what staff wrote.
 * Safe next to a first keep (./heads.ts) and on several API instances: the
 * unique `weaponKey`. Returns how many were added.
 */
export async function ensureHeadItems(): Promise<number> {
	const looks = allHeadLooks();
	const have = new Set(
		(
			await StoreItemModel.find(
				{ weaponKey: { $in: looks.map(({ key }) => key), $type: "string" } },
				{ weaponKey: 1 }
			).lean()
		).map(({ weaponKey }) => weaponKey)
	);
	let added = 0;
	for (const look of looks.filter(({ key }) => !have.has(key))) {
		try {
			// biome-ignore lint/performance/noAwaitInLoops: once per head, each may lose a race on its own
			await StoreItemModel.create(headDefinition(look));
			added += 1;
		} catch (err) {
			if (!isDuplicateKeyError(err)) {
				throw err;
			}
		}
	}
	return added;
}
