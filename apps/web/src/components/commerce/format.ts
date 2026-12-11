import { formatCredits, formatMoney, formatNumber } from "@/lib/format";

import type {
	BillingHistory,
	ExchangeOrder,
	MonthlyGoal,
	OrderStatus,
} from "./types";

export const SCRAP_PER_REFINED = 9;

const TRAILING_ZERO_DECIMALS = /\.00$/u;

export { gemsToUsd } from "@hype/contracts/money";

/** Cents of `currency` (default USD) → "$12.34" / "SGD 12.34". */
export const formatUsd = (cents: number, currency = "USD") =>
	new Intl.NumberFormat("en-US", {
		currency: currency.toUpperCase(),
		style: "currency",
	}).format(cents / 100);

/**
 * /billing header action: the Polar customer portal only exists once the
 * account has paid by card; everyone else gets a link to /plus.
 */
export const billingAction = (
	history: BillingHistory | null | undefined
): "portal" | "plus" => (history?.payments.length ? "portal" : "plus");

/** Display figures of the monthly goal, each amount in its own currency. */
export function goalSummary(goal: MonthlyGoal) {
	const percent =
		goal.targetCents > 0
			? Math.round((goal.raisedCents / goal.targetCents) * 100)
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

export const formatGems = (gems: number) => `${formatNumber(gems)} gems`;

export const STATUS_LABEL: Record<OrderStatus, string> = {
	awaiting_payment: "Awaiting payment",
	awaiting_trade: "Waiting for staff",
	delivered: "Delivered",
	failed: "Failed",
	pending: "Pending",
	refunded: "Refunded",
};

export interface OrderLine {
	label: string;
	sign: "+" | "-";
}

/** "You get / you give" lines per order type (history.php display rules). */
export function describeOrder(o: ExchangeOrder): {
	get: OrderLine;
	give: OrderLine | null;
} {
	switch (o.type) {
		case "Withdraw Gems": {
			const refined = o.amount / SCRAP_PER_REFINED;
			return {
				get: { label: `${formatRefined(refined)} Refined Metal`, sign: "+" },
				give: {
					label: formatGems(o.gemsSpent || Math.round(refined * 1000)),
					sign: "-",
				},
			};
		}
		case "Buy Gems":
			return {
				get: { label: formatGems(o.amount), sign: "+" },
				give: {
					// A metal order states its metal; older rows only have the gems.
					label: `${formatRefined(o.metalRefined || o.amount / 1000)} Refined Metal`,
					sign: "-",
				},
			};
		case "Sell Gems":
			return {
				get: { label: `${formatCredits(o.amount * 30)} credits`, sign: "+" },
				give: { label: formatGems(o.amount), sign: "-" },
			};
		case "Buy Credits":
			return {
				get: { label: `${formatCredits(o.amount)} credits`, sign: "+" },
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
