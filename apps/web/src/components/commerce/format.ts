import { countLabel, formatMoney, formatNumber } from "@/lib/format";

import type {
	BillingHistory,
	BillingSubscription,
	CardPlan,
	ExchangeOrder,
	MonthlyGoal,
	OrderStatus,
} from "./types";

export const SCRAP_PER_REFINED = 9;

const TRAILING_ZERO_DECIMALS = /\.00$/;

export { gemsToUsd } from "@hype/contracts/money";

/** Cents of `currency` (default USD) → "$12.34" / "SGD 12.34". */
export const formatUsd = (cents: number, currency = "USD") =>
	new Intl.NumberFormat("en-US", {
		currency: currency.toUpperCase(),
		style: "currency",
	}).format(cents / 100);

/** "$2.39 per month", or "$6.99 every 3 months". */
export const cardPrice = (plan: CardPlan): string =>
	`${formatUsd(plan.amountCents, plan.currency)} ${
		plan.intervalCount === 1
			? `per ${plan.interval}`
			: `every ${plan.intervalCount} ${plan.interval}s`
	}`;

/**
 * /billing header action. "subscription": a Titan+ card subscription runs, to
 * manage or cancel in the Polar portal. "receipts": no subscription, but the
 * account has paid by card, so the portal has its invoices. Everyone else gets
 * a link to /plus.
 */
export const billingAction = (
	history: BillingHistory | null | undefined
): "subscription" | "receipts" | "plus" => {
	if (history?.subscription) {
		return "subscription";
	}
	return history?.payments.length ? "receipts" : "plus";
};

/**
 * What happens next with a Titan+ card subscription, in one or two sentences.
 * `zone` is `useShownZone()`: the server renders this text too (#5955).
 */
export function subscriptionText(
	sub: BillingSubscription,
	zone: string
): string {
	const end = sub.currentPeriodEnd
		? new Date(sub.currentPeriodEnd).toLocaleDateString("en-US", {
				dateStyle: "medium",
				timeZone: zone,
			})
		: null;
	if (sub.cancelAtPeriodEnd) {
		return `Cancelled: your card is not charged again.${end ? ` Your paid month runs until ${end}.` : ""}`;
	}
	if (sub.status === "past_due" || sub.status === "unpaid") {
		return "The last payment did not go through. Update your card under Manage or cancel to keep Titan+.";
	}
	return `Titan+ renews ${end ? `on ${end}` : "every month"}. Cancel any time: you keep Titan+ until the end of the month you paid for.`;
}

/** Display figures of the monthly goal, each amount in its own currency. 100% only once it is met. */
export function goalSummary(goal: MonthlyGoal) {
	const percent =
		goal.targetCents > 0
			? Math.floor((goal.raisedCents / goal.targetCents) * 100)
			: 0;
	return {
		others: (goal.otherCurrencies ?? [])
			.map((o) => formatMoney(o.amountCents / 100, o.currency))
			.join(", "),
		percent: Math.min(100, Math.max(0, percent)),
		raised: formatMoney(goal.raisedCents / 100, goal.currency),
		target: formatMoney(goal.targetCents / 100, goal.currency),
	};
}

/** 2 decimals with a trailing ".00" stripped (legacy refined display). */
export const formatRefined = (refined: number) =>
	refined.toFixed(2).replace(TRAILING_ZERO_DECIMALS, "");

export const STATUS_LABEL: Record<OrderStatus, string> = {
	awaiting_payment: "Awaiting payment",
	awaiting_trade: "Waiting for staff",
	cancelled: "Cancelled",
	delivered: "Delivered",
	failed: "Failed",
	pending: "Pending",
	refunded: "Refunded",
};

/** Goods in words, or an amount of a site currency (credits in cents). */
export type OrderLine = { sign: "+" | "-" } & (
	| { label: string }
	| { amount: number; currency: "credits" | "gems" }
);

/** What gems were bought with: metal, keys, or nothing for a gift from staff. */
function givenForGems(o: ExchangeOrder): OrderLine | null {
	if (!o.metalRefined && o.given) {
		return { label: o.given, sign: "-" };
	}
	// Rows of the old site have an invoice number, and only the gems.
	const refined = o.metalRefined || (o.invoice === null ? 0 : o.amount / 1000);
	return refined
		? { label: `${formatRefined(refined)} Refined Metal`, sign: "-" }
		: null;
}

/** "You get / you give" lines per order type (history.php display rules). */
export function describeOrder(o: ExchangeOrder): {
	get: OrderLine;
	give: OrderLine | null;
} {
	switch (o.type) {
		case "Withdraw Gems": {
			if (o.items?.length) {
				const [first, ...rest] = o.items;
				return {
					get: {
						label:
							first && rest.length === 0
								? first.name
								: countLabel(o.items.length, "TF2 item"),
						sign: "+",
					},
					give: { amount: o.gemsSpent, currency: "gems", sign: "-" },
				};
			}
			const refined = o.amount / SCRAP_PER_REFINED;
			return {
				get: { label: `${formatRefined(refined)} Refined Metal`, sign: "+" },
				give: {
					amount: o.gemsSpent || Math.round(refined * 1000),
					currency: "gems",
					sign: "-",
				},
			};
		}
		case "Buy Gems":
			return {
				get: { amount: o.amount, currency: "gems", sign: "+" },
				give: givenForGems(o),
			};
		case "Sell Gems":
			return {
				get: { amount: o.amount * 30, currency: "credits", sign: "+" },
				give: { amount: o.amount, currency: "gems", sign: "-" },
			};
		case "Buy Credits":
			return {
				get: { amount: o.amount, currency: "credits", sign: "+" },
				give: o.metalRefined
					? {
							label: `${formatRefined(o.metalRefined)} Refined Metal`,
							sign: "-",
						}
					: null,
			};
		case "Buy Keys":
			return {
				get: { label: `${formatNumber(o.amount)} Keys`, sign: "+" },
				give: { label: formatUsd(o.priceCents), sign: "-" },
			};
		default:
			return {
				get: { label: `${formatNumber(o.amount)} Refined Metal`, sign: "+" },
				give: { label: formatUsd(o.priceCents), sign: "-" },
			};
	}
}
