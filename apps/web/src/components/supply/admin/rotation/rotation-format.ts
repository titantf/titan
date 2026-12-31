// Days, clocks and text of the daily rotation editor. Pure, unit-tested in
// rotation-format.test.ts. Days are UTC calendar days, `YYYY-MM-DD`.
import type {
	SupplyDropItemSearch,
	SupplyDropPick,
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

/** What staff pinned and skipped for one day, here or in the daily deals. */
export interface DayPlan<Item extends { id: string }> {
	day: string;
	pins: Item[];
	skips: Item[];
}

/** A day's plan as a save sends it: the ids of its items. */
export interface PlanIds {
	pins: string[];
	skips: string[];
}

/**
 * What staff changed, by day. A day that is not here has its saved plan.
 * `seen`: the saved plan the changes started from.
 */
export type PlanEdits<Item extends { id: string }> = Readonly<
	Record<string, DayPlan<Item> & { seen?: PlanIds }>
>;

/** The plan of `day`, or an empty one. */
export const planOf = <Item extends { id: string }>(
	plans: readonly DayPlan<Item>[],
	day: string
): DayPlan<Item> =>
	plans.find((p) => p.day === day) ?? { day, pins: [], skips: [] };

export const planIds = ({
	pins,
	skips,
}: Record<keyof PlanIds, readonly { id: string }[]>): PlanIds => ({
	pins: pins.map((item) => item.id),
	skips: skips.map((item) => item.id),
});

/** The same items in another order are still the same plan. */
const sameItems = (
	a: readonly { id: string }[],
	b: readonly { id: string }[]
): boolean =>
	a.length === b.length && a.every((i) => b.some((j) => j.id === i.id));

/** The days whose picks are not what is saved, first day first. */
export const unsavedDays = <Item extends { id: string }>(
	edits: PlanEdits<Item>,
	plans: readonly DayPlan<Item>[]
): string[] =>
	Object.values(edits)
		.filter((edit) => {
			const saved = planOf(plans, edit.day);
			return !(
				sameItems(edit.pins, saved.pins) && sameItems(edit.skips, saved.skips)
			);
		})
		.map((edit) => edit.day)
		.sort();

/** `day` was saved: the day that waits next and what is left, or null. */
export function afterSave<Item extends { id: string }>(
	edits: PlanEdits<Item>,
	plans: readonly DayPlan<Item>[],
	day: string
): { day: string; edits: PlanEdits<Item> } | null {
	const { [day]: _done, ...rest } = edits;
	const [next] = unsavedDays(rest, plans);
	return next ? { day: next, edits: rest } : null;
}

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
