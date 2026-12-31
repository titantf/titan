// "6 owners, found 214 days ago": the short line next to a market listing or
// a trade item. One indexed aggregation for a page of serials. Kept apart
// from ./history-views.ts so the market services can import it without a
// cycle.
import { type HistoryBrief, OWNER_EVENTS } from "@hype/contracts/item-history";
import { ItemHistoryModel } from "@hype/db";

import { TEST_VIA } from "../core/test-accounts";

/** Owners and first sight of each serial (serials without entries are absent). */
export async function historyBriefs(
	serials: Iterable<number | null | undefined>
): Promise<Map<number, HistoryBrief>> {
	const wanted = [
		...new Set([...serials].filter((s): s is number => typeof s === "number")),
	];
	if (wanted.length === 0) {
		return new Map();
	}
	const rows = await ItemHistoryModel.aggregate<{
		_id: number;
		complete: boolean;
		foundAt: Date;
		owners: number;
	}>([
		{
			$match: {
				event: { $in: [...OWNER_EVENTS] },
				serial: { $in: wanted },
				via: { $ne: TEST_VIA },
			},
		},
		{
			$group: {
				_id: "$serial",
				// false sorts below true: one unrecorded entry makes it incomplete.
				complete: { $min: "$recorded" },
				foundAt: { $min: "$at" },
				owners: { $sum: 1 },
			},
		},
	]);
	return new Map(
		rows.map((row) => [
			row._id,
			{
				complete: row.complete !== false,
				foundAt: row.foundAt.toISOString(),
				owners: row.owners,
			},
		])
	);
}
