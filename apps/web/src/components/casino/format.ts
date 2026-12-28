import type { BuyTicketsResult } from "@hype/contracts/casino";
import { formatNumber } from "@/lib/format";
import { UNKNOWN_DATE, validDate } from "@/lib/utc";
import { zonedFormat, zoneLabel } from "@/lib/zone";

/** 1 → "1 code", 1200 → "1,200 codes" (shared helper). */
export { countLabel } from "@/lib/format";

/** 7 → "0007" */
export const padCode = (code: number): string => String(code).padStart(4, "0");

/**
 * Tickets the "All" quick amount in "Auto buy" fills in: the lucky coin
 * balance, capped at the per-purchase limit (`rules.maxBatch`) so it never
 * exceeds what the API accepts in one request.
 */
export const maxTicketPurchase = (luckycoins: number, maxBatch: number) =>
	Math.max(0, Math.min(Math.floor(luckycoins), Math.floor(maxBatch)));

/** 42 → "00000042" */
export const padTicket = (ticket: number): string =>
	String(ticket).padStart(8, "0");

/** What a purchase of `amount` numbers from `start` bought; `bought` is false when all were taken. */
export function ticketsMessage(
	{ amount, start }: { amount: number; start: number },
	{ purchased, taken }: Pick<BuyTicketsResult, "purchased" | "taken">
): { bought: boolean; text: string } {
	const bought = purchased.length > 0;
	if (amount === 1) {
		return {
			bought,
			text: `Ticket ${padTicket(start)} ${bought ? "purchased" : "was already purchased"}.`,
		};
	}
	return {
		bought,
		text: bought
			? `${formatNumber(purchased.length)} lottery ${purchased.length === 1 ? "ticket" : "tickets"} purchased (${formatNumber(taken.length)} failed)`
			: `All ${formatNumber(taken.length)} tickets were already purchased. Nothing was bought.`,
	};
}

export function ordinal(n: number): string {
	const mod100 = n % 100;
	if (mod100 >= 11 && mod100 <= 13) {
		return `${n}th`;
	}
	const last = n % 10;
	if (last === 1) {
		return `${n}st`;
	}
	if (last === 2) {
		return `${n}nd`;
	}
	if (last === 3) {
		return `${n}rd`;
	}
	return `${n}th`;
}

const UNITS: [string, number][] = [
	["d", 86_400],
	["h", 3600],
	["m", 60],
	["s", 1],
];

/** 93784 → "1d 2h 3m 4s" (legacy SecondsToTime_Days). */
export function formatDuration(totalSeconds: number): string {
	let rest = Math.max(0, Math.floor(totalSeconds));
	const parts: string[] = [];
	for (const [label, size] of UNITS) {
		const value = Math.floor(rest / size);
		rest -= value * size;
		if (value > 0 || (parts.length > 0 && label !== "s")) {
			parts.push(`${value}${label}`);
		}
	}
	return parts.length > 0 ? parts.join(" ") : "0s";
}

/** Human label for a giveaway length option. */
export function formatLength(seconds: number): string {
	const table: [number, string][] = [
		[2_629_743, "month"],
		[604_800, "week"],
		[86_400, "day"],
		[3600, "hour"],
		[60, "minute"],
	];
	for (const [size, label] of table) {
		if (seconds >= size) {
			const n = Math.round(seconds / size);
			return `${n} ${label}${n === 1 ? "" : "s"}`;
		}
	}
	return `${seconds} seconds`;
}

const dateTime = zonedFormat("en-US", {
	dateStyle: "medium",
	timeStyle: "short",
});

/** "Dec 4, 2026, 3:07 PM SGT", in the viewer's zone (#960). */
export const formatDateTime = (value: string | Date | null): string => {
	const date = validDate(value);
	return date ? `${dateTime.format(date)} ${zoneLabel(date)}` : UNKNOWN_DATE;
};
