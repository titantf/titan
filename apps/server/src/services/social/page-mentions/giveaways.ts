// Giveaways in a text (#1757): the prize, the time left, the entries and
// whether the reader is in. 18+ (./index.ts closes it before this is asked).
import { plainText } from "@hype/contracts/colour-codes";
import { GiveawayEntryModel, GiveawayItemModel, GiveawayModel } from "@hype/db";

import { groupedItemViews, type ItemView } from "../../casino/common";
import { giveawayEntryCounts } from "../../casino/giveaway-entry-counts";
import { searchSection } from "../../core/search";
import { plainCredits } from "../../market/trade-post-text";
import {
	byRefs,
	count,
	type PageBody,
	type PageSource,
	type PageViewer,
	toFind,
} from "./source";

const loadGiveaways = (refs: readonly string[]) =>
	GiveawayModel.find(byRefs(refs, "number"))
		.select({
			endsAt: 1,
			entryCount: 1,
			hostId: 1,
			itemCount: 1,
			legacyId: 1,
			maxEntries: 1,
			number: 1,
			pot: 1,
			status: 1,
			title: 1,
		})
		.lean();

type GiveawayRow = Awaited<ReturnType<typeof loadGiveaways>>[number];

function prizeOf(items: readonly ItemView[], total: number): string {
	const [top] = items;
	if (!top) {
		return `${count(total)} item${total === 1 ? "" : "s"}`;
	}
	return total > 1 ? `${top.name} and ${count(total - 1)} more` : top.name;
}

function bodyOf(
	row: GiveawayRow,
	items: readonly ItemView[],
	entryCount: number,
	entered: boolean,
	viewer: PageViewer
): PageBody {
	const open = row.status === "active" && row.endsAt.getTime() > Date.now();
	const own = viewer.userId === String(row.hostId);
	const [top] = items;
	const total = row.itemCount ?? items.length;
	const pot = row.pot ?? 0;
	const entries = count(entryCount);
	const status = open ? "You are in" : "Ended";
	return {
		action: open && !entered && !own ? "Enter" : "View",
		facts: [
			...(open && !entered ? [] : [{ label: "Status", value: status }]),
			{ label: "Prize", value: prizeOf(items, total) },
			...(pot > 0
				? [{ cents: pot, label: "Worth", value: plainCredits(pot) }]
				: []),
			{
				label: "Entries",
				value: row.maxEntries
					? `${entries} of ${count(row.maxEntries)}`
					: entries,
			},
		],
		image: null,
		item: top
			? {
					fn: top.effect ?? "",
					id: top.itemId ?? "",
					image: top.image,
					name: top.name,
					quality: top.quality,
					type: top.type,
				}
			: null,
		progress: null,
		time: open ? { at: row.endsAt.toISOString(), label: "Ends" } : null,
		title: plainText(row.title),
	};
}

async function enteredBy(
	rows: readonly GiveawayRow[],
	{ userId }: PageViewer
): Promise<ReadonlySet<string>> {
	if (!userId) {
		return new Set();
	}
	const entries = await GiveawayEntryModel.find({
		giveawayId: { $in: rows.map((row) => row._id) },
		userId,
	})
		.select({ giveawayId: 1 })
		.lean();
	return new Set(entries.map((entry) => String(entry.giveawayId)));
}

export const giveawayPages: PageSource = {
	cards: async (refs, viewer) => {
		const rows = await loadGiveaways(refs);
		const [prizes, entered, entries] = await Promise.all([
			GiveawayItemModel.find({ giveawayId: { $in: rows.map((r) => r._id) } })
				.select({ bankItemId: 1, giveawayId: 1, price: 1 })
				.lean(),
			enteredBy(rows, viewer),
			giveawayEntryCounts(rows),
		]);
		const items = await groupedItemViews(
			prizes.map(({ bankItemId, giveawayId, price }) => ({
				bankItemId,
				group: giveawayId,
				price,
			}))
		);
		return new Map(
			rows.flatMap((row): [string, PageBody][] => {
				const id = String(row._id);
				const body = bodyOf(
					row,
					items.get(id) ?? [],
					entries.get(id) ?? 0,
					entered.has(id),
					viewer
				);
				return [
					[id, body],
					[String(row.number), body],
				];
			})
		);
	},
	search: async (q, viewer, limit) =>
		(await searchSection("giveaways", q, limit, viewer.userId)).map(toFind),
};
