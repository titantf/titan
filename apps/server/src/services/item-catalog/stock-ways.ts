// Items the Supply Store, the advent calendars, the Workshop and the
// Marketplace know about (#1622), read from their own tables with the rules
// those pages use.
import type { SupplyDropSettings } from "@hype/contracts/supply-drop";
import {
	AdventCalendarModel,
	StoreItemChangeModel,
	SupplyDropPoolEntryModel,
	SupplyOfferModel,
	SupplyOrderModel,
} from "@hype/db";

import {
	type CalendarLike,
	calendarPhase,
	type PartLike,
} from "../advent/rules";
import { dropBlock } from "../commerce/supply/daily-drop-pool";
import { getDropSettings } from "../commerce/supply/daily-drop-settings";
import {
	neverOpened,
	type OfferLean,
	offerState,
} from "../commerce/supply/dto";
import { listedByItem } from "../inventory/staff-items/facts";
import type { CatalogDoc } from "./view";
import {
	addWay,
	makeWay,
	marketWay,
	newWayTable,
	type RowId,
	timesText,
	type WayTable,
} from "./ways";

/* ------------------------------ Supply Store ------------------------------ */

const SUPPLY_HREF = "/supply";

const MONTH = new Intl.DateTimeFormat("en-US", {
	month: "long",
	timeZone: "UTC",
	year: "numeric",
});

/** When an offer that is over stopped selling. */
function offSaleAt(offer: OfferLean): Date {
	const ends = [offer.soldOutAt, offer.endsAt]
		.filter((date) => date instanceof Date)
		.map((date) => date.getTime());
	return ends.length > 0 ? new Date(Math.min(...ends)) : offer.startsAt;
}

/** "3 left, in "Winter bundle", x2". */
function offerText(offer: OfferLean, quantity: number): string {
	const left =
		typeof offer.stockTotal === "number"
			? `${Math.max(0, offer.stockRemaining ?? 0)} left`
			: "";
	const bundle = offer.items.length > 1 ? `in "${offer.title}"` : "";
	return [left, bundle, timesText(quantity)].filter(Boolean).join(", ");
}

/** What the daily drop can still put on sale: an item with a weight. */
function canDrop(
	doc: CatalogDoc | undefined,
	weight: number | null | undefined,
	settings: SupplyDropSettings
): boolean {
	if (!doc || dropBlock(doc) !== null) {
		return false;
	}
	const rarities: Record<string, { weight: number } | undefined> =
		settings.rarities;
	return (weight ?? rarities[doc.quality ?? ""]?.weight ?? 0) > 0;
}

/**
 * Copies the Supply Store sold of each item, by its id. Its orders raise
 * `StoreItem.sold` too, so the rest of that number is what the shops sold.
 */
export async function supplySold(): Promise<Map<string, number>> {
	const rows = await SupplyOrderModel.aggregate<{ _id: RowId; sold: number }>([
		{ $unwind: "$items" },
		{ $group: { _id: "$items.itemId", sold: { $sum: "$items.quantity" } } },
	]);
	return new Map(rows.map(({ _id, sold }) => [String(_id), sold]));
}

export async function supplyWays(
	docs: ReadonlyMap<string, CatalogDoc>,
	now: Date
): Promise<WayTable> {
	const [offers, pool, settings] = await Promise.all([
		SupplyOfferModel.find(
			{},
			{
				currency: 1,
				endsAt: 1,
				items: 1,
				price: 1,
				soldOutAt: 1,
				startsAt: 1,
				stockRemaining: 1,
				stockTotal: 1,
				title: 1,
			}
		)
			// The newest first: an item's line tells its last sale.
			.sort({ startsAt: -1, _id: -1 })
			.lean<OfferLean[]>(),
		SupplyDropPoolEntryModel.find({}, { itemId: 1, weight: 1 }).lean<
			{ itemId: RowId; weight?: number | null }[]
		>(),
		getDropSettings(),
	]);
	const table = newWayTable();
	const live = new Set<string>();
	for (const offer of offers.filter((row) => !neverOpened(row))) {
		const state = offerState(offer, now);
		for (const { itemId, quantity } of offer.items) {
			const id = String(itemId);
			if (state === "scheduled") {
				table.planned.add(id);
			} else if (state === "live") {
				live.add(id);
				addWay(
					table,
					id,
					makeWay("supply", "Supply Store", {
						detail: offerText(offer, quantity),
						href: SUPPLY_HREF,
						price: { amount: offer.price, currency: offer.currency },
					})
				);
			} else {
				addWay(
					table,
					id,
					makeWay("supply", "Was in the Supply Store", {
						detail: `Last on sale in ${MONTH.format(offSaleAt(offer))}`,
						state: "past",
					})
				);
			}
		}
	}
	if (!settings.enabled) {
		return table;
	}
	for (const { itemId, weight } of pool) {
		const id = String(itemId);
		if (!live.has(id) && canDrop(docs.get(id), weight, settings)) {
			addWay(
				table,
				id,
				makeWay("supply", "Supply Store daily drop", {
					detail: "Not in stock today, it can come back any day",
					href: SUPPLY_HREF,
				})
			);
		}
	}
	return table;
}

/* ----------------------------- advent calendars --------------------------- */

const itemsOf = (parts: readonly PartLike[] | null | undefined) =>
	(parts ?? []).flatMap((part) =>
		part.kind === "item" && part.itemId
			? [{ detail: timesText(part.quantity), itemId: String(part.itemId) }]
			: []
	);

/**
 * What a door holds stays on the server until nobody can open it any more
 * (@hype/contracts/advent), so a calendar still being opened tells nothing.
 */
export async function adventWays(now: Date): Promise<WayTable> {
	const calendars = await AdventCalendarModel.find(
		{},
		{ closesAt: 1, doors: 1, liveAt: 1, streakReward: 1, year: 1 }
	).lean<CalendarLike[]>();
	const table = newWayTable();
	for (const calendar of calendars) {
		const phase = calendarPhase(calendar, now);
		const over = phase === "keepsake" || phase === "closed";
		const name = `the ${calendar.year} advent calendar`;
		const gifts = [
			...calendar.doors.flatMap(({ day, reward }) =>
				itemsOf(reward).map((part) => ({
					...part,
					label: `Was behind door ${day} of ${name}`,
				}))
			),
			...itemsOf(calendar.streakReward).map((part) => ({
				...part,
				label: `Was the keepsake of ${name}`,
			})),
		];
		for (const { detail, itemId, label } of gifts) {
			if (over) {
				addWay(
					table,
					itemId,
					makeWay("event", label, { detail, state: "past" })
				);
			} else {
				table.planned.add(itemId);
			}
		}
	}
	return table;
}

/* -------------------------- Workshop and Marketplace ---------------------- */

/** The submission an item was made from. Being made is not a way to get it. */
export async function workshopWays(): Promise<WayTable> {
	const rows = await StoreItemChangeModel.find(
		{ submissionId: { $type: "objectId" } },
		{ itemId: 1, submissionId: 1 }
	).lean<{ itemId: RowId; submissionId: RowId }[]>();
	const table = newWayTable();
	for (const { itemId, submissionId } of rows) {
		addWay(
			table,
			itemId,
			makeWay("workshop", "Made in the Workshop", {
				href: `/workshop/${String(submissionId)}`,
				state: "info",
			})
		);
	}
	return table;
}

export async function marketWays(itemIds: readonly RowId[]): Promise<WayTable> {
	const table = newWayTable();
	for (const [id, listed] of await listedByItem(itemIds)) {
		const way = marketWay(id, listed);
		if (way) {
			addWay(table, id, way);
		}
	}
	return table;
}
