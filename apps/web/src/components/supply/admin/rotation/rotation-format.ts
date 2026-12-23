// Days, clocks and text of the daily rotation editor. Pure, unit-tested in
// rotation-format.test.ts. Days are UTC calendar days, `YYYY-MM-DD`.
import type {
	SupplyDropItemSearch,
	SupplyDropPick,
	SupplyDropPlan,
	SupplyDropSettings,
} from "@hype/contracts/supply-drop";

const DAY_MS = 86_400_000;

const DAY_LABEL = new Intl.DateTimeFormat("en-US", {
	day: "numeric",
	month: "short",
	timeZone: "UTC",
	weekday: "short",
});

/** The day `n` days after `day`. */
export const addDays = (day: string, n: number): string =>
	new Date(Date.parse(`${day}T00:00:00Z`) + n * DAY_MS)
		.toISOString()
		.slice(0, 10);

/** `today` and the `ahead` days after it. */
export const daysFrom = (today: string, ahead: number): string[] =>
	Array.from({ length: ahead + 1 }, (_, i) => addDays(today, i));

/** "Mon, Dec 21". */
export const dateLabel = (day: string): string =>
	DAY_LABEL.format(new Date(`${day}T00:00:00Z`));

/** "Today", "Tomorrow", "Yesterday" or "Mon, Dec 21". */
export function dayLabel(day: string, today: string): string {
	if (day === today) {
		return "Today";
	}
	if (day === addDays(today, 1)) {
		return "Tomorrow";
	}
	if (day === addDays(today, -1)) {
		return "Yesterday";
	}
	return dateLabel(day);
}

/** "Today, Sat, Dec 19", "Tomorrow, Sun, Dec 20" or "Mon, Dec 21". */
export function longDayLabel(day: string, today: string): string {
	const near = dayLabel(day, today);
	const date = dateLabel(day);
	return near === date ? date : `${near}, ${date}`;
}

/**
 * Milliseconds to add to this device's clock to read the server's: the
 * server's `now` minus when the answer arrived here.
 */
export const clockSkew = (serverNow: string, receivedAt: number): number =>
	receivedAt > 0 ? Date.parse(serverNow) - receivedAt : 0;

/** Picks of one shelf of a day. */
export const picksOf = (
	picks: readonly SupplyDropPick[],
	kind: SupplyDropPick["kind"]
): SupplyDropPick[] => picks.filter((p) => p.kind === kind);

/** "3 of 20 sold" for the picks of a shelf or a day. */
export function soldLabel(
	picks: readonly Pick<SupplyDropPick, "sold" | "stockTotal">[]
): string {
	const sold = picks.reduce((sum, p) => sum + p.sold, 0);
	const total = picks.reduce((sum, p) => sum + p.stockTotal, 0);
	return `${sold} of ${total} sold`;
}

/** The plan of `day`, or an empty one. */
export const planOf = (
	plans: readonly SupplyDropPlan[],
	day: string
): SupplyDropPlan =>
	plans.find((p) => p.day === day) ?? { day, pins: [], skips: [] };

type SearchItem = SupplyDropItemSearch["items"][number];

/**
 * Why an item cannot be pinned to the drop, or null when it can: only pool
 * items can, and shop items are planned with the shop's daily deals. Mirrors
 * the server's check.
 */
export function pinBlock(
	item: Pick<SearchItem, "blocked" | "dealBlock" | "inPool">,
	settings: Pick<SupplyDropSettings, "enabled">
): string | null {
	if (item.inPool && !settings.enabled) {
		return "The daily drop is off";
	}
	if (item.blocked === null) {
		return item.inPool ? null : "Add it to the drop pool first";
	}
	return item.dealBlock ?? "Plan it with the shop's daily deals";
}
