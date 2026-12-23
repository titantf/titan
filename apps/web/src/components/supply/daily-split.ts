// Which offers of the Supply Store page go on the daily shelves. Pure, so the
// rules (a shelf that is off or empty is not shown) are unit-tested in
// daily-split.test.ts.
import type { SupplyOffer, SupplyPage } from "@hype/contracts/supply";

/** The picks of one daily shelf. */
export interface DailyShelf {
	/** Today's picks: on sale first, then sold out. */
	current: SupplyOffer[];
	/** Picks whose day is over (yesterday's linger for a day). */
	ended: SupplyOffer[];
}

export interface DailySplit {
	/** The "Daily drop" shelf; null = not shown. */
	drop: DailyShelf | null;
	/** Every other offer, for the shelves below. */
	rest: SupplyOffer[];
}

/** On sale first, then the ones that open later, then sold out. */
const STATE_RANK: Record<SupplyOffer["state"], number> = {
	ended: 3,
	live: 0,
	scheduled: 1,
	sold_out: 2,
};

const byState = (offers: SupplyOffer[]) =>
	offers
		.map((offer, index) => ({ index, offer }))
		.sort(
			(a, b) =>
				STATE_RANK[a.offer.state] - STATE_RANK[b.offer.state] ||
				a.index - b.index
		)
		.map(({ offer }) => offer);

function shelfOf(offers: SupplyOffer[]): DailyShelf | null {
	if (offers.length === 0) {
		return null;
	}
	return {
		current: byState(offers.filter((o) => o.state !== "ended")),
		ended: offers.filter((o) => o.state === "ended"),
	};
}

/**
 * Today's picks (and yesterday's, while they linger as ended) on their
 * shelf. It is shown only while it is on (`rotation`) and has an offer. The
 * picks of a shelf staff turned off stay on sale until the day ends, so they
 * fall back to the shelves below instead of disappearing. So do deals: the
 * daily deals are the shop's now.
 */
export function splitDaily(
	page: Pick<SupplyPage, "offers" | "rotation">
): DailySplit {
	const drop = page.rotation?.drop
		? page.offers.filter((o) => o.rotation === "drop")
		: [];
	const shelved = new Set(drop);
	return {
		drop: shelfOf(drop),
		rest: page.offers.filter((o) => !shelved.has(o)),
	};
}
