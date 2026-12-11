// Reads from models owned by other packages (events `DailyRaid`, commerce
// `Donation`) through their typed models — never by runtime name lookup, so a
// schema change is a compile error instead of a silent null.
import type { DailyRaidInfo } from "@hype/contracts/servers";
import { DailyRaidModel, DonationModel } from "@hype/db";

export type { DailyRaidInfo } from "@hype/contracts/servers";

/** Current daily raid (legacy `SELECT gamemode, post FROM dailyraid`). */
export async function getDailyRaid(): Promise<DailyRaidInfo | null> {
	const doc = await DailyRaidModel.findOne({})
		.sort({ startedAt: -1, _id: -1 })
		.select("gamemode postId")
		.lean();
	if (!doc?.gamemode) {
		return null;
	}
	const postId = doc.postId ? String(doc.postId) : null;
	return {
		gamemode: doc.gamemode,
		// Migrated raids link their legacy post; new raids publish a feed
		// activity (not a post), so they link to the raids page.
		href: postId ? `/activity/${postId}` : "/raids",
		postId,
	};
}

export interface DonationTotals {
	/** Major units per upper-cased currency code, e.g. { SGD: 120.5, USD: 30 }. */
	byCurrency: Record<string, number>;
}

/**
 * Σ donation amounts with a payment `date` since `since`, per currency
 * (legacy servers.php monthly costs bar). Legacy rows are SGD, Polar rows
 * USD; no exchange rates are stored, so currencies are kept apart.
 */
export async function sumDonationsSince(since: Date): Promise<DonationTotals> {
	const rows = await DonationModel.aggregate<{ _id: string; cents: number }>([
		{ $match: { date: { $gte: since } } },
		{
			$group: {
				_id: { $toUpper: { $ifNull: ["$currency", "SGD"] } },
				cents: { $sum: "$amountCents" },
			},
		},
	]);
	const byCurrency: Record<string, number> = {};
	for (const row of rows) {
		byCurrency[row._id] = row.cents / 100;
	}
	return { byCurrency };
}
