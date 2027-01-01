// What one player sees on the list of active giveaways: which ones they are
// in and which are their own, for the Join button on the list (#2030). The
// list itself is shared by every viewer (./giveaway-reads.ts): never changed here.
import type { GiveawayRow } from "@hype/contracts/casino";
import { GiveawayEntryModel } from "@hype/db";

export async function giveawaysFor(
	rows: GiveawayRow[],
	viewer: { id: string } | null
): Promise<GiveawayRow[]> {
	if (!viewer || rows.length === 0) {
		return rows;
	}
	const entries = await GiveawayEntryModel.find(
		{ giveawayId: { $in: rows.map((row) => row.id) }, userId: viewer.id },
		{ giveawayId: 1 }
	).lean();
	const entered = new Set(entries.map((entry) => String(entry.giveawayId)));
	return rows.map((row) => ({
		...row,
		entered: entered.has(row.id),
		isHost: row.host?.id === viewer.id,
	}));
}
