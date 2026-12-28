import { wholeDayNoon } from "@hype/contracts/utc-day";

import { describe } from "@/lib/seo";

/**
 * Search descriptions and article times for the content detail pages (blog,
 * patch notes, updates, help, events, calendar, battle passes): built only
 * from the fields the page already read, never from filler.
 */

const DAY = new Intl.DateTimeFormat("en-GB", {
	day: "numeric",
	month: "short",
	timeZone: "UTC",
	year: "numeric",
});

/** "20 Dec 2026" (UTC) for an ISO time; null for "" or a bad date. */
export function seoDate(iso: string | null | undefined): string | null {
	if (!iso) {
		return null;
	}
	const at = new Date(iso);
	return Number.isNaN(at.getTime()) ? null : DAY.format(at);
}

/** An ISO time that is set and valid, else undefined (schema dates). */
export function isoOrUndefined(
	iso: string | null | undefined
): string | undefined {
	return seoDate(iso) ? (iso as string) : undefined;
}

/** The first candidate that has words, as a description; "" when none has. */
export function firstText(
	...candidates: (string | null | undefined)[]
): string {
	for (const candidate of candidates) {
		const text = candidate ? describe(candidate) : "";
		if (text) {
			return text;
		}
	}
	return "";
}

/** "1 Dec 2026 to 28 Feb 2027", or the one date there is. */
export function dateRange(
	from: string | null | undefined,
	to: string | null | undefined
): string | null {
	const start = seoDate(from);
	const end = seoDate(to);
	if (start && end) {
		return start === end ? start : `${start} to ${end}`;
	}
	return start ?? end;
}

const plural = (n: number, one: string, many: string) =>
	`${n.toLocaleString("en-US")} ${n === 1 ? one : many}`;

export interface BattlepassFacts {
	endsAt: string;
	name: string;
	rewards: number;
	startsAt: string;
	tiers: number;
	/** The rarest reward names, rarest first. */
	top: string[];
}

/**
 * "Winter Pass battle pass, 1 Dec 2026 to 28 Feb 2027: 50 tiers and 120
 * rewards, among them Golden Frying Pan and Australium Rocket Launcher."
 */
export function battlepassDescription(pass: BattlepassFacts): string {
	const when = dateRange(pass.startsAt, pass.endsAt);
	const counts =
		pass.rewards > 0
			? `${plural(pass.tiers, "tier", "tiers")} and ${plural(pass.rewards, "reward", "rewards")}`
			: plural(pass.tiers, "tier", "tiers");
	const top = pass.top.length > 0 ? `, among them ${listOf(pass.top)}` : "";
	return describe(
		`${pass.name} battle pass${when ? `, ${when}` : ""}: ${counts}${top}.`
	);
}

/** "A", "A and B", "A, B and C". */
export function listOf(items: string[]): string {
	if (items.length <= 1) {
		return items[0] ?? "";
	}
	return `${items.slice(0, -1).join(", ")} and ${items.at(-1)}`;
}

export interface EventFacts {
	/** A whole day: its one date, wherever its maker lives. */
	allDay?: boolean;
	endsAt?: string | null;
	host?: string | null;
	startAt: string;
	/** The excerpt or the description's text. */
	text: string;
}

/** "20 Dec 2026, hosted by Medic. <excerpt>" */
export function eventDescription(event: EventFacts): string {
	const when =
		event.allDay && seoDate(event.startAt)
			? seoDate(wholeDayNoon(event.startAt).toISOString())
			: dateRange(event.startAt, event.endsAt);
	const lead = [when, event.host ? `hosted by ${event.host}` : null]
		.filter(Boolean)
		.join(", ");
	return describe(lead ? `${lead}. ${event.text}` : event.text);
}
