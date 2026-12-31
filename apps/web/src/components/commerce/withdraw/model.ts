// What the withdraw page decides from its data (#524), kept free of React so
// each rule is unit-tested (model.test.ts): what is picked, what it costs,
// which picks are gone, why ordering is closed, and how far an order is.

import {
	type ExchangeOrderItem,
	type ItemDeliveryState,
	type ItemOrderStep,
	MAX_WITHDRAW_ITEMS,
	type WithdrawItem,
	type WithdrawStock,
} from "@hype/contracts/item-withdrawals";
import { QUALITY_NAMES } from "@hype/contracts/tf2-trading";
import {
	QUALITIES,
	QUALITY_IDS,
	type Quality,
} from "@hype/contracts/tf2-trading/item-spec";
import {
	unmetRequirementsText,
	type WithdrawalRequirementFacts,
} from "@hype/contracts/withdrawal-limits";

import type { PickerItem } from "@/components/items/picker/item-picker";
import { classNames, KIND_NAMES } from "@/components/tf2/outpost/picker-items";
import { countLabel, countLabelFull, formatNumberFull } from "@/lib/format";

import { SCRAP_PER_REFINED } from "../format";
import type { ExchangeOrder } from "../types";

/** Sums of thirds and medians are not exact: this much over is no excess. */
const REFINED_SLACK = 0.001;
const DAY_MS = 86_400_000;

/* ------------------------------ the shop list ------------------------------ */

export interface WithdrawPickerItem extends PickerItem {
	stock: WithdrawItem;
}

/** An item in stock as an item of the shared picker. */
export const withdrawPickerItem = (
	stock: WithdrawItem
): WithdrawPickerItem => ({
	classes: classNames(stock.classes),
	count: stock.available,
	id: stock.key,
	image: stock.iconUrl,
	name: stock.name,
	quality: QUALITY_NAMES[stock.spec.quality ?? "unique"],
	stock,
	type: KIND_NAMES[stock.kind],
	// Gems, not cents: one unit for the whole list is all a sort needs.
	valueCents: stock.gems,
});

/* ----------------------------------- picks ---------------------------------- */

/** Picked copies by the item's key. */
export type Picks = Readonly<Record<string, number>>;

const isCount = (value: unknown): value is number =>
	Number.isInteger(value) &&
	Number(value) > 0 &&
	Number(value) <= MAX_WITHDRAW_ITEMS;

/** Where a player's picks are kept: a browser can be shared. */
export const picksKey = (userId: string): string =>
	`titan.withdraw.picks:${userId}`;

/** The picks kept in the browser; anything else in there is left out. */
export function parsePicks(stored: string | null): Picks {
	if (!stored) {
		return {};
	}
	try {
		const value: unknown = JSON.parse(stored);
		if (typeof value !== "object" || value === null || Array.isArray(value)) {
			return {};
		}
		return Object.fromEntries(
			Object.entries(value).filter((entry) => isCount(entry[1]))
		);
	} catch {
		return {};
	}
}

export const pickCount = (picks: Picks): number =>
	Object.values(picks).reduce((sum, count) => sum + count, 0);

/** One copy more, up to the free ones and the most one order may hold. */
export function addOne(picks: Picks, item: WithdrawItem): Picks {
	const count = picks[item.key] ?? 0;
	if (count >= item.available || pickCount(picks) >= MAX_WITHDRAW_ITEMS) {
		return picks;
	}
	return { ...picks, [item.key]: count + 1 };
}

/** Exactly this many copies, as far as they are free and fit in one order. */
export function setCount(
	picks: Picks,
	item: WithdrawItem,
	count: number
): Picks {
	const others = pickCount(dropItem(picks, item.key));
	const most = Math.min(item.available, MAX_WITHDRAW_ITEMS - others);
	const next = Math.min(count, most);
	return next > 0 ? { ...picks, [item.key]: next } : dropItem(picks, item.key);
}

/** A tap on a tile: one more, or a lone copy on and off. */
export const tapItem = (picks: Picks, item: WithdrawItem): Picks =>
	item.available === 1 && picks[item.key]
		? dropItem(picks, item.key)
		: addOne(picks, item);

/** Without this item. */
export function dropItem(picks: Picks, key: string): Picks {
	const { [key]: _dropped, ...rest } = picks;
	return rest;
}

/** One copy less; the last one takes the item off the list. */
export function removeOne(picks: Picks, key: string): Picks {
	const count = picks[key] ?? 0;
	return count > 1 ? { ...picks, [key]: count - 1 } : dropItem(picks, key);
}

export interface PickLine {
	count: number;
	/** Gems for the whole line. */
	gems: number;
	item: WithdrawItem;
}

/** The picks that are in stock, in the stock's own order. */
export function pickLines(
	picks: Picks,
	items: readonly WithdrawItem[]
): PickLine[] {
	return items.flatMap((item) => {
		const count = picks[item.key] ?? 0;
		return count > 0 ? [{ count, gems: count * item.gems, item }] : [];
	});
}

export const linesTotal = (lines: readonly PickLine[]): number =>
	lines.reduce((sum, line) => sum + line.gems, 0);

export const linesRefined = (lines: readonly PickLine[]): number =>
	lines.reduce((sum, line) => sum + line.count * line.item.scrap, 0) /
	SCRAP_PER_REFINED;

/** How many picked copies the bot no longer has free. */
export function goneCount(
	picks: Picks,
	items: readonly WithdrawItem[]
): number {
	const free = new Map(items.map((item) => [item.key, item.available]));
	return Object.entries(picks).reduce(
		(sum, [key, count]) => sum + Math.max(0, count - (free.get(key) ?? 0)),
		0
	);
}

/** The picks cut down to what is still free. */
export function trimPicks(picks: Picks, items: readonly WithdrawItem[]): Picks {
	return Object.fromEntries(
		items.flatMap((item): [string, number][] => {
			const count = Math.min(picks[item.key] ?? 0, item.available);
			return count > 0 ? [[item.key, count]] : [];
		})
	);
}

/* -------------------------------- may I order ------------------------------- */

export interface WithdrawBlock {
	detail: string;
	/** What the page offers to lift it, when it can. */
	fix?: "tradeUrl" | "trim";
	title: string;
}

export interface WithdrawFacts {
	/** Refined the player may still withdraw today; null while unknown. */
	dailyRoom: number | null;
	/** The gems that can be withdrawn, not the whole balance. */
	gems: number;
	hasTradeUrl: boolean;
	picks: Picks;
	/** Null while they load. */
	requirements: readonly WithdrawalRequirementFacts[] | null;
	stock: WithdrawStock;
}

const refinedText = (refined: number): string =>
	`${formatNumberFull(Math.floor(refined * 100) / 100)} refined`;

/** Closed for everyone, whatever they pick; null when the bot delivers. */
export function deliveryBlock(stock: WithdrawStock): WithdrawBlock | null {
	if (stock.delivery === "off") {
		return {
			detail:
				"You can look at the items and their prices now. You order them here once withdrawals open.",
			title: "Withdrawals open later",
		};
	}
	if (stock.delivery === "offline") {
		return {
			detail:
				"It hasn't reported its items in the last few minutes, so no order is taken. Your picks are kept until it is back.",
			title: "Titan Bot is offline",
		};
	}
	if (!stock.readable) {
		return {
			detail:
				"Titan can't read the bot's items right now. Try again in a few minutes.",
			title: "The items can't be read",
		};
	}
	return null;
}

/** Over the requirements: "You can withdraw" only while orders are taken. */
export function requirementsTitle(
	allowed: boolean,
	delivery: ItemDeliveryState | undefined
): string {
	if (delivery === "off") {
		return "What you need once withdrawals open";
	}
	return allowed && delivery === "open"
		? "You can withdraw"
		: "What you need to withdraw";
}

/** What about the account is in the way; null when nothing is. */
function accountBlock({
	hasTradeUrl,
	requirements,
}: WithdrawFacts): WithdrawBlock | null {
	if (!hasTradeUrl) {
		return {
			detail: "Titan Bot sends the items to your Steam trade offer URL.",
			fix: "tradeUrl",
			title: "Set your trade offer URL",
		};
	}
	const unmet = (requirements ?? []).filter((r) => r.state !== "met");
	if (unmet.length > 0) {
		return {
			detail: `Still open: ${unmetRequirementsText(unmet)}.`,
			title: "You can't withdraw yet",
		};
	}
	return null;
}

/**
 * The first thing that stops this order, or null when it can be placed. The
 * server checks every one of them again.
 */
export function withdrawBlock(facts: WithdrawFacts): WithdrawBlock | null {
	const { dailyRoom, gems, picks, stock } = facts;
	const closed = deliveryBlock(stock) ?? accountBlock(facts);
	if (closed) {
		return closed;
	}
	const gone = goneCount(picks, stock.items);
	if (gone > 0) {
		return {
			detail:
				"Another order took them, or the bot no longer has them. Remove them to go on.",
			fix: "trim",
			title: `${countLabel(gone, "pick")} no longer in stock`,
		};
	}
	const lines = pickLines(picks, stock.items);
	const refined = linesRefined(lines);
	if (refined > stock.maxRefined + REFINED_SLACK) {
		return {
			detail: `One withdrawal can be worth up to ${refinedText(stock.maxRefined)}. These items are worth ${refinedText(refined)}.`,
			title: "Too much for one withdrawal",
		};
	}
	if (dailyRoom !== null && refined > dailyRoom + REFINED_SLACK) {
		return {
			detail: `You can still withdraw ${refinedText(dailyRoom)} today. These items are worth ${refinedText(refined)}.`,
			title: "Over your daily limit",
		};
	}
	const total = linesTotal(lines);
	if (total > gems) {
		return {
			detail: `You can withdraw ${countLabelFull(gems, "gem")} and need ${countLabelFull(total - gems, "gem")} more.`,
			title: "Not enough gems to withdraw",
		};
	}
	return null;
}

/* ------------------------------- a placed order ------------------------------ */

export const ORDER_STEPS = ["Items held", "Offer sent", "Accepted"] as const;

/** How many of ORDER_STEPS an order has reached; a returned one fills all. */
export const STEPS_REACHED: Readonly<Record<ItemOrderStep, number>> = {
	accepted: 3,
	checking: 1,
	held: 1,
	returned: 3,
	sent: 2,
};

const CLOSED_STEPS: ReadonlySet<ItemOrderStep> = new Set([
	"accepted",
	"returned",
]);

/** An order whose items or gems are still on their way. */
export const isOpenItemOrder = (order: ExchangeOrder): boolean =>
	Boolean(order.delivery && !CLOSED_STEPS.has(order.delivery.step));

/** When an order ended. Staff may take longer than a day to get to it. */
const closedAt = ({ date, handledAt }: ExchangeOrder): number =>
	Date.parse(handledAt ?? date);

/**
 * The item orders the page shows: every open one, and the one that closed
 * last, for a day, so its player sees how it ended.
 */
export function shownItemOrders(
	orders: readonly ExchangeOrder[],
	now: number
): ExchangeOrder[] {
	const open = orders.filter(isOpenItemOrder);
	const [closed] = orders
		.filter(
			(order) =>
				order.delivery &&
				!isOpenItemOrder(order) &&
				now - closedAt(order) < DAY_MS
		)
		.sort((a, b) => closedAt(b) - closedAt(a));
	return closed ? [...open, closed] : open;
}

/** Metal withdrawals staff still have to send. */
export const openMetalOrders = (
	orders: readonly ExchangeOrder[]
): ExchangeOrder[] =>
	orders.filter(
		(order) =>
			order.type === "Withdraw Gems" &&
			order.status === "pending" &&
			!order.items?.length
	);

export interface ItemGroup {
	count: number;
	iconUrl: string;
	key: string;
	name: string;
	quality: Quality | undefined;
}

const qualityOfId = (id: number): Quality | undefined =>
	QUALITIES.find((quality) => QUALITY_IDS[quality] === id);

/** Equal copies of an order as one group each, in the order they were picked. */
export function groupItems(items: readonly ExchangeOrderItem[]): ItemGroup[] {
	const groups = new Map<string, ItemGroup>();
	for (const { iconUrl, name, quality } of items) {
		const key = `${quality}|${name}|${iconUrl}`;
		const group = groups.get(key);
		if (group) {
			group.count += 1;
		} else {
			groups.set(key, {
				count: 1,
				iconUrl,
				key,
				name,
				quality: qualityOfId(quality),
			});
		}
	}
	return [...groups.values()];
}
