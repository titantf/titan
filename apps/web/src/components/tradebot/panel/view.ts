// Pure rules of the trade bot panel on /bank (unit-tested in view.test.ts).
import type {
	BotGiftOffer,
	BotOrderRequest,
} from "@hype/contracts/bot-exchange";
import {
	BOT_ITEM_NAMES,
	type BotItem,
	type BotProduct,
} from "@hype/contracts/bot-exchange-limits";

import { formatCreditsFull, formatNumberFull } from "@/lib/format";

import { type KeyOrder, keysFor, type TradebotConfig } from "../types";

/** Statuses that occupy the player's single open order slot. */
const OPEN_STATUSES: KeyOrder["status"][] = ["pending", "held", "accepted"];

export const isOpen = (order: KeyOrder): boolean =>
	OPEN_STATUSES.includes(order.status);

/** After this long in "accepted", stop promising "less than a minute". */
export const SLOW_AFTER_MS = 10 * 60_000;

/* -------------------------------- wording --------------------------------- */

const exact = (n: number, one: string) =>
	`${formatNumberFull(n)} ${n === 1 ? one : `${one}s`}`;

/** "5 Refined Metal", "1 key": always the exact number, never "1.2K". */
export const itemsLabel = (give: BotItem, count: number): string =>
	give === "refined"
		? `${formatNumberFull(count)} Refined Metal`
		: exact(count, "key");

/** The same with the item's full Steam name, for the trade window. */
export const steamItemsLabel = (give: BotItem, count: number): string =>
	`${formatNumberFull(count)} x ${BOT_ITEM_NAMES[give]}`;

/** What an order pays out. */
export function productLabel(
	product: BotProduct,
	payout: number,
	months: number
): string {
	if (product === "gems") {
		return exact(payout, "gem");
	}
	return product === "credits"
		? formatCreditsFull(payout, { unit: true })
		: `${exact(months, "month")} of Titan+`;
}

/** "2 x Refined Metal, 1 x Mann Co. Supply Crate Key" of a gift. */
export const donationItems = (
	items: readonly { count: number; name: string }[]
): string =>
	items.map((i) => `${formatNumberFull(i.count)} x ${i.name}`).join(", ");

/* ---------------------------------- gifts --------------------------------- */

/** The player went to Steam to give items: when, and the newest offer before that. */
export interface GiftSent {
	at: number;
	before: string | null;
}

/** After this long without an offer, stop looking for one. */
export const GIFT_WAIT_MS = 15 * 60_000;

const isWaiting = (
	latest: BotGiftOffer | null,
	sent: GiftSent | null,
	now: number
): boolean =>
	sent !== null &&
	(latest?.id ?? null) === sent.before &&
	now - sent.at < GIFT_WAIT_MS;

/** What to say about the player's newest gift offer; null = nothing to say. */
export function giftNotice(
	latest: BotGiftOffer | null,
	sent: GiftSent | null,
	now: number
): { failed: boolean; message: string; title: string } | null {
	if (latest?.state === "accepting") {
		return {
			failed: false,
			message: "Steam is moving your items. This can take a few minutes.",
			title: "The bot is taking your gift",
		};
	}
	if (isWaiting(latest, sent, now)) {
		return {
			failed: false,
			message:
				"Send the offer on Steam without an order code. This page shows when the bot has it.",
			title: "Waiting for your offer",
		};
	}
	if (latest?.state === "refused") {
		return {
			failed: true,
			message: latest.message ?? "Your items were not taken.",
			title: "The bot did not take your last gift",
		};
	}
	if (latest && sent && latest.id !== sent.before) {
		return {
			failed: false,
			message: "It is in the list below.",
			title: "Gift received. Thank you!",
		};
	}
	return null;
}

/** Ask often while an offer is on its way, else not at all. */
export const giftPollInterval = (
	latest: BotGiftOffer | null,
	sent: GiftSent | null,
	now: number
): number | false =>
	latest?.state === "accepting" || isWaiting(latest, sent, now) ? 5000 : false;

export const orderGives = (o: Pick<KeyOrder, "give" | "itemCount">) =>
	itemsLabel(o.give, o.itemCount);

export const orderGets = (
	o: Pick<KeyOrder, "months" | "payout" | "product">
): string => productLabel(o.product, o.payout, o.months);

/** A heap that grows with the amount (public/art/tf2). */
export function itemArt(give: BotItem, count: number): string {
	if (give === "refined") {
		const step = [1, 5, 10, 20].findIndex((max) => count <= max);
		return `/art/tf2/refined-pile-${step === -1 ? 5 : step + 1}.webp`;
	}
	if (count < 3) {
		return "/art/tf2/crate-key.webp";
	}
	return `/art/tf2/key-pile-${count < 10 ? 3 : 10}.webp`;
}

export const PRODUCT_ART: Record<BotProduct, string> = {
	credits: "/art/currency/credits.webp",
	gems: "/art/currency/gems.webp",
	plus: "/art/tf2/service-medal.webp",
};

export const PRODUCT_NAMES: Record<BotProduct, string> = {
	credits: "Credits",
	gems: "Gems",
	plus: "Titan+",
};

/* ------------------------------- a new order ------------------------------ */

/** What the player picked; `amount` is months for Titan+, else items. */
export interface Choice {
	amount: number;
	give: BotItem;
	want: BotProduct;
}

/** The items the bot takes for `want`, in display order. */
export function itemsFor(config: TradebotConfig, want: BotProduct): BotItem[] {
	if (want === "plus") {
		return ["keys"];
	}
	if (want === "credits") {
		return ["refined"];
	}
	return config.exchange.maxKeys > 0 ? ["keys", "refined"] : ["refined"];
}

/** Most the player may ask for in one order. */
export function maxAmount(config: TradebotConfig, choice: Choice): number {
	if (choice.want === "plus") {
		return config.maxMonths;
	}
	return choice.give === "keys"
		? config.exchange.maxKeys
		: config.exchange.maxRefined;
}

const gemsPer = (config: TradebotConfig, give: BotItem) =>
	give === "keys" ? config.exchange.gemsPerKey : config.exchange.gemsPerRefined;

/** Both sides of the trade and the request for it, or null when not offered. */
export function quote(
	config: TradebotConfig,
	choice: Choice
): {
	count: number;
	give: string;
	/** Months of Titan+ the player gets; 0 for gems and credits. */
	months: number;
	/** Gems, or credits in cents; 0 for Titan+. */
	payout: number;
	request: BotOrderRequest;
} | null {
	const { amount, give, want } = choice;
	if (
		!Number.isInteger(amount) ||
		amount < 1 ||
		amount > maxAmount(config, choice) ||
		!itemsFor(config, want).includes(give)
	) {
		return null;
	}
	if (want === "plus") {
		const count = keysFor(config, amount);
		return {
			count,
			give: itemsLabel("keys", count),
			months: amount,
			payout: 0,
			request: { months: amount },
		};
	}
	const pack = config.exchange.creditPackages.find((p) => p.refined === amount);
	if (want === "credits" && !pack) {
		return null;
	}
	const payout =
		want === "credits"
			? (pack?.creditsCents ?? 0)
			: amount * gemsPer(config, give);
	return {
		count: amount,
		give: itemsLabel(give, amount),
		months: 0,
		payout,
		request: { amount, give, want },
	};
}

/** Keys a plan saves against paying every month at the monthly price. */
export const planSavings = (
	config: TradebotConfig,
	plan: TradebotConfig["plans"][number]
) => plan.months * config.keysPerMonth - plan.keys;

/* ------------------------------ a live order ------------------------------ */

/** Notice for the last closed order (cancelled / expired / closed by staff). */
export function closedNotice(
	order: KeyOrder
): { message: string; title: string } | null {
	switch (order.status) {
		case "cancelled":
			return {
				message: "Nothing was taken and nothing was added to your account.",
				title: "Your last order was cancelled",
			};
		case "expired":
			return {
				message:
					order.lastDecline?.message ??
					"No trade offer for this order arrived in time. Start a new order to try again.",
				title: "Your last order has expired",
			};
		case "failed":
			return {
				message:
					order.lastDecline?.message ??
					"Staff closed this order. Open a support ticket if you sent items.",
				title: "Your last order was closed",
			};
		default:
			return null;
	}
}

export function declineTitle(
	decline: NonNullable<KeyOrder["lastDecline"]>
): string {
	if (decline.kind === "released") {
		return "Your last trade did not complete on Steam";
	}
	if (decline.kind === "held") {
		return "Your offer is on hold for review";
	}
	return "Your last offer was declined";
}

const acceptedFor = (order: KeyOrder, now: number) =>
	order.acceptedAt ? now - Date.parse(order.acceptedAt) : 0;

export const isSlow = (order: KeyOrder, now: number): boolean =>
	order.stuck || acceptedFor(order, now) > SLOW_AFTER_MS;

export const ORDER_STEPS = [
	"Waiting for your offer",
	"Checking the trade",
	"Done",
] as const;

/** How many of ORDER_STEPS are behind the player; 3 = all of them. */
export function stepsDone(order: KeyOrder): number {
	if (order.status === "fulfilled") {
		return ORDER_STEPS.length;
	}
	return order.status === "pending" ? 0 : 1;
}

/** Order polling: fast while something is about to happen, slow while waiting on staff/Steam. */
export function orderPollInterval(
	order: KeyOrder | null,
	now: number
): number | false {
	if (!(order && isOpen(order))) {
		return false;
	}
	return order.status === "held" ||
		(order.status === "accepted" && isSlow(order, now))
		? 30_000
		: 4000;
}

const GIVEN: Record<BotProduct, string> = {
	credits: "Credits added",
	gems: "Gems added",
	plus: "Titan+ activated",
};

/** Heading and explanation of an order that is not closed without a trade. */
export function orderText(
	order: KeyOrder,
	now: number
): { description: string; title: string } {
	const gives = orderGives(order);
	if (order.status === "pending") {
		return {
			description: "Waiting for your Steam offer. This page updates by itself.",
			title: `Send ${gives}`,
		};
	}
	if (order.status === "held") {
		return {
			description: `Steam put your offer of ${gives} on hold, so staff look at it by hand. Do not send another one. ${orderGets(order)} is added once Steam completes the trade. If it is declined, your items stay with you.`,
			title: "Your offer is on hold",
		};
	}
	if (order.status === "fulfilled") {
		return order.refundedAt
			? {
					description: "This trade was reversed, so it was taken back.",
					title: "Trade taken back",
				}
			: { description: "The trade is complete.", title: GIVEN[order.product] };
	}
	if (isSlow(order, now)) {
		return {
			description: `Steam has not completed the trade of ${gives} yet. You do not need to do anything. If it stays like this, open a support ticket with your order code.`,
			title: "This takes longer than usual",
		};
	}
	return {
		description: `The bot has your offer of ${gives} and waits for Steam to complete it. This usually takes less than a minute.`,
		title: "Checking the trade",
	};
}
