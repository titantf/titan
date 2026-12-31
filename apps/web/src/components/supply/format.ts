import { plainText } from "@hype/contracts/colour-codes";
// Text and numbers of the Supply Store UI. Pure functions: shared by server
// and client files, unit-tested in format.test.ts.
import type {
	SupplyLimitPeriod,
	SupplyOffer,
	SupplyOrder,
} from "@hype/contracts/supply";

import { countLabel, formatCredits, formatNumber } from "@/lib/format";

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

/**
 * "$4.50 credits" (cents) or "250 gems", for toasts and other plain text. On
 * screen a price is a `CurrencyAmount`.
 */
export const chargeLabel = (currency: string, price: number): string =>
	currency === "gems"
		? countLabel(price, "gem")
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

/** The shortest delivery time: nothing arrives sooner than a day. */
const MIN_DELIVERY_HOURS = 24;

/** "1 day", "3 days", "30 hours" for a delivery time in hours. */
export function hoursLabel(hours: number): string {
	if (hours >= 24 && hours % 24 === 0) {
		return hours === 24 ? "1 day" : `${hours / 24} days`;
	}
	return hours === 1 ? "1 hour" : `${formatNumber(hours)} hours`;
}

/** Hours an order takes: at least a day, whatever the offer says. */
export const orderHours = (hours: number): number =>
	Math.max(MIN_DELIVERY_HOURS, hours);

/** What the card says about delivery: "Arrives in 3 days". */
export const deliveryLabel = (hours: number): string =>
	`Arrives in ${hoursLabel(orderHours(hours))}`;

/** When an order placed at `now` arrives (ISO). */
export const arrivalAt = (now: string, hours: number): string =>
	new Date(Date.parse(now) + orderHours(hours) * HOUR).toISOString();

const UTC = new Intl.DateTimeFormat("en-US", {
	day: "numeric",
	hour: "2-digit",
	hourCycle: "h23",
	minute: "2-digit",
	month: "short",
	timeZone: "UTC",
	year: "numeric",
});

/** "Mar 4, 2027, 12:00 UTC": a moment on the UTC clock. */
export const utcLabel = (iso: string): string =>
	`${UTC.format(new Date(iso))} UTC`;

const UTC_DAY = new Intl.DateTimeFormat("en-US", {
	day: "numeric",
	month: "short",
	timeZone: "UTC",
	weekday: "short",
});

/** "Thu, Mar 4": the day of an arrival (UTC, like the store's days). */
export const dayLabel = (iso: string): string => UTC_DAY.format(new Date(iso));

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

/**
 * Whole percent `price` is below `compareAt` (the struck-through price of a
 * daily deal); null when there is nothing to strike through.
 */
export function percentOff(
	price: number,
	compareAt: number | null
): number | null {
	if (compareAt === null || compareAt <= 0 || price >= compareAt) {
		return null;
	}
	return Math.max(1, Math.round(((compareAt - price) / compareAt) * 100));
}

type LimitTerms = Pick<
	SupplyOffer,
	"bought" | "limitPeriod" | "perPlayerLimit"
>;

/** The player reached the per-player limit (of the sale, or of today). */
export const atLimit = (offer: LimitTerms): boolean =>
	offer.perPlayerLimit !== null && offer.bought >= offer.perPlayerLimit;

/**
 * The card's limit line: "1 per player, you hold 1", or for a daily limit
 * "2 per player a day, resets at 00:00 UTC. You ordered 1 today". null when
 * the offer has no limit.
 */
export function limitLine(offer: LimitTerms): string | null {
	const limit = offer.perPlayerLimit;
	if (limit === null) {
		return null;
	}
	if (offer.limitPeriod === "day") {
		const today = offer.bought > 0 ? `. You ordered ${offer.bought} today` : "";
		return `${limit} per player a day, resets at 00:00 UTC${today}`;
	}
	return offer.bought > 0
		? `${limit} per player, you hold ${offer.bought}`
		: `${limit} per player`;
}

/** Why a limit stops another order, for the limit's period. */
export const limitReachedText = (period: SupplyLimitPeriod): string =>
	period === "day"
		? "You reached today's limit for this offer. It resets at 00:00 UTC."
		: "You hold as many orders of this offer as one player may.";

/** Why the viewer cannot order the offer right now; null when they can. */
export function orderBlock(
	offer: LimitTerms & Pick<SupplyOffer, "plusOnly" | "state">,
	hasPlus: boolean
): string | null {
	switch (offer.state) {
		case "sold_out":
			return "Sold out: every unit has been ordered.";
		case "ended":
			return "This sale has ended.";
		case "scheduled":
			return "This sale has not opened yet.";
		default:
			if (offer.plusOnly && !hasPlus) {
				return "Only Titan+ players can buy this.";
			}
			return atLimit(offer) ? limitReachedText(offer.limitPeriod) : null;
	}
}

/** The next 00:00 UTC after `iso` (when daily limits start over). */
export function nextUtcMidnight(iso: string): string {
	const d = new Date(iso);
	return new Date(
		Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() + 1)
	).toISOString();
}
