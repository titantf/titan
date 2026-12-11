import { plainText } from "@hype/contracts/colour-codes";
// Text and numbers of the Supply Store UI. Pure functions: shared by server
// and client files, unit-tested in format.test.ts.
import type { SupplyOrder } from "@hype/contracts/supply";

import { formatCredits, formatNumber } from "@/lib/format";

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

/** "$4.50" for credits (cents), "250 gems" for gems. */
export const priceLabel = (currency: string, price: number): string =>
	currency === "gems" ? `${formatNumber(price)} gems` : formatCredits(price);

/** The same with the unit spelled out: "$4.50 credits", "250 gems". */
export const chargeLabel = (currency: string, price: number): string =>
	currency === "gems"
		? `${formatNumber(price)} gems`
		: formatCredits(price, { unit: true });

/**
 * Time left as its two largest units: "2 d 4 h", "3 h 10 min", "12 min",
 * "45 s". Zero or less is "0 s".
 */
export function durationLabel(ms: number): string {
	if (ms <= 0) {
		return "0 s";
	}
	if (ms < MINUTE) {
		return `${Math.ceil(ms / 1000)} s`;
	}
	const days = Math.floor(ms / DAY);
	const hours = Math.floor((ms % DAY) / HOUR);
	const minutes = Math.floor((ms % HOUR) / MINUTE);
	if (days > 0) {
		return hours > 0 ? `${days} d ${hours} h` : `${days} d`;
	}
	if (hours > 0) {
		return minutes > 0 ? `${hours} h ${minutes} min` : `${hours} h`;
	}
	return `${minutes} min`;
}

/** "6 hours", "1 hour", "2 days" for a delivery time in hours. */
export function hoursLabel(hours: number): string {
	if (hours >= 48 && hours % 24 === 0) {
		return `${hours / 24} days`;
	}
	return hours === 1 ? "1 hour" : `${formatNumber(hours)} hours`;
}

/** What the card says about delivery. */
export const deliveryLabel = (hours: number): string =>
	hours === 0
		? "Arrives at once"
		: `Arrives ${hoursLabel(hours)} after you order`;

const UTC = new Intl.DateTimeFormat("en-US", {
	day: "numeric",
	hour: "2-digit",
	hourCycle: "h23",
	minute: "2-digit",
	month: "short",
	timeZone: "UTC",
	year: "numeric",
});

/** "Mar 4, 2027, 12:00 UTC": the moment as staff scheduled it. */
export const utcLabel = (iso: string): string =>
	`${UTC.format(new Date(iso))} UTC`;

/** Share of the stock that is left, 0..100, for the filled bar. */
export const stockPercent = (stock: { remaining: number; total: number }) =>
	stock.total > 0
		? Math.min(100, Math.max(0, (stock.remaining / stock.total) * 100))
		: 0;

/** How far an order has travelled from ordered to arrival, 0..1. */
export function travelled(
	order: Pick<SupplyOrder, "deliverAt" | "orderedAt">,
	now: number
): number {
	const from = Date.parse(order.orderedAt);
	const to = Date.parse(order.deliverAt);
	if (to <= from) {
		return 1;
	}
	return Math.min(1, Math.max(0, (now - from) / (to - from)));
}

export const ORDER_STATUS_LABEL: Record<SupplyOrder["status"], string> = {
	cancelled: "Cancelled",
	delivered: "Arrived",
	failed: "Stopped by staff",
	queued: "On the way",
	refunded: "Refunded",
};

/** "1 × Wonder Trail, 2 × Skull Charm" */
export const linesLabel = (
	items: { name: string; quantity: number }[]
): string =>
	items.map((i) => `${i.quantity} × ${plainText(i.name)}`).join(", ");

/** `<input type="datetime-local">` value (UTC) of an ISO instant. */
export const toUtcInput = (iso: string | null | undefined): string =>
	iso ? new Date(iso).toISOString().slice(0, 16) : "";

/** ISO instant of a `datetime-local` value read as UTC; null when empty. */
export const fromUtcInput = (value: string): string | null =>
	value ? `${value.length === 16 ? `${value}:00` : value}Z` : null;
