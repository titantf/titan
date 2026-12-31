// Staff alert in Discord for each new Gems Exchange order a person has to
// handle: a gem withdrawal (staff deliver or approve it for the bot), a metal
// order (staff confirm the Steam trade) and a paid TF2 key / refined order
// (staff deliver it). Orders the trade bot finishes by itself never get one.
// Posted in the staff tickets channel like every staff alert: the "tickets"
// feed (discord-feeds/webhooks.ts), so by the titan.tf bot (#1339).
//
// The alert holds no personal data: the order id, its kind, the amount and a
// link to the admin queue. Call it after the order's transaction committed;
// it never throws and never makes the order wait.
import type { ExchangeOrderType } from "@hype/db";

import { ENV } from "../../env.server";
import { logEvent } from "../../lib/request-log";
import { absoluteSiteUrl } from "../../lib/site";
import { cardMessage } from "../discord-feeds/card";
import {
	type PostDeps,
	type PostResult,
	postToFeed,
} from "../discord-feeds/post";
import { SCRAP_PER_REFINED } from "./constants";

/** Admin page listing the orders that wait for staff. */
export const EXCHANGE_QUEUE_PATH = "/admin/commerce/orders";

const ALERT_COLOR = 0xff_9d_00;

/** Only what the alert may show. Nothing about the player goes in here. */
export interface ExchangeAlertOrder {
	amount: number;
	id: string;
	/** The picked TF2 items of a withdrawal: only how many are shown. */
	items?: readonly unknown[];
	metalRefined?: number | null;
	type: ExchangeOrderType;
}

const refined = (n: number) =>
	`${Number(n.toFixed(2)).toLocaleString("en-US")} Refined Metal`;

/** "2 TF2 items worth 45.56 Refined Metal", or just the metal. */
function withdrawnText({ amount, items = [] }: ExchangeAlertOrder): string {
	const value = refined(amount / SCRAP_PER_REFINED);
	return items.length > 0
		? `${items.length} TF2 ${items.length === 1 ? "item" : "items"} worth ${value}`
		: value;
}

/** "3 Refined Metal", "6,000 gems for 2 Refined Metal", … */
export function exchangeAmountText(order: ExchangeAlertOrder): string {
	const metal = refined(order.metalRefined ?? 0);
	switch (order.type) {
		case "Withdraw Gems":
			return withdrawnText(order);
		case "Buy Gems":
			return `${order.amount.toLocaleString("en-US")} gems for ${metal}`;
		case "Buy Credits":
			return `$${(order.amount / 100).toFixed(2)} credits for ${metal}`;
		case "Buy Keys":
			return `${order.amount.toLocaleString("en-US")} ${order.amount === 1 ? "key" : "keys"}`;
		case "Buy Refined":
			return refined(order.amount);
		default:
			return order.amount.toLocaleString("en-US");
	}
}

/** The Discord message: order id, kind, amount and the queue link only. */
export function exchangeAlertMessage(
	order: ExchangeAlertOrder
): Record<string, unknown> {
	return cardMessage({
		color: ALERT_COLOR,
		description: [
			`Order: \`${order.id}\``,
			`Kind: ${order.type}`,
			`Amount: ${exchangeAmountText(order)}`,
			`[Open the order queue](${absoluteSiteUrl(EXCHANGE_QUEUE_PATH)})`,
		].join("\n"),
		title: `New exchange order needs staff: ${order.type}`,
		url: EXCHANGE_QUEUE_PATH,
	});
}

/** Posts the alert, once per order ("duplicate" the next time). */
export const postExchangeAlert = (
	order: ExchangeAlertOrder,
	deps: PostDeps = {}
): Promise<PostResult> =>
	postToFeed(
		"tickets",
		`exchange:${order.id}`,
		exchangeAlertMessage(order),
		{},
		deps
	);

/** Fire and forget: the order never waits for, or fails with, Discord. */
export function alertExchangeOrder(order: ExchangeAlertOrder): void {
	if (ENV.NODE_ENV === "test") {
		return;
	}
	postExchangeAlert(order).catch((error: unknown) => {
		logEvent("warn", { action: "exchange.alert.not-sent" }, error);
	});
}
