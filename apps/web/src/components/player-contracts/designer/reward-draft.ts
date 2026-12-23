// The reward items of a contract draft (#1496): what an author can still
// give, how many players that pays, and the reward as the previews show it.
// Pure functions; the server checks ownership and quantity again.
import type { RewardView } from "@hype/contracts/challenges";
import {
	ITEM_REWARD_LIMITS as I,
	playersPaidBy,
} from "@hype/contracts/item-reward-limits";
import type {
	RewardItemChoice,
	RewardItems,
} from "@hype/contracts/item-rewards";
import { pluralName } from "@hype/contracts/plural";

import { formatNumber } from "@/lib/format";

/** An item of the reward and how many of it each player gets. */
export interface RewardPick {
	item: Omit<RewardItemChoice, "available"> &
		Partial<Pick<RewardItemChoice, "available">>;
	quantity: number;
}

/** Copies of the author's own that are already held for what is edited. */
export interface HeldCopies {
	copies: number;
	itemId: string;
}

/** What the author may offer (null: not loaded yet). */
export type RewardStock = Pick<RewardItems, "items" | "source"> | null;

const countLabel = (n: number, one: string) =>
	`${formatNumber(n)} ${one}${n === 1 ? "" : "s"}`;

/** Copies one player gets. */
export const copiesPerPlayer = (picks: readonly RewardPick[]): number =>
	picks.reduce((n, pick) => n + pick.quantity, 0);

export const itemsLabel = (n: number): string => countLabel(n, "item");
export const playersLabel = (n: number): string => countLabel(n, "player");

/** The author's own copies are held (staff items are not). */
export const isHeld = (stock: RewardStock): boolean =>
	stock?.source === "inventory";

/** The stock with the copies that saving again would free. */
export const withHeld = (
	stock: RewardStock,
	held: readonly HeldCopies[]
): RewardStock =>
	stock && isHeld(stock) && held.length > 0
		? {
				...stock,
				items: stock.items.map((item) => ({
					...item,
					available:
						(item.available ?? 0) +
						(held.find((h) => h.itemId === item.id)?.copies ?? 0),
				})),
			}
		: stock;

/** Copies of a picked item the author can give; null when there is no limit. */
export function availableOf(
	{ item }: RewardPick,
	stock: RewardStock
): number | null {
	if (!(stock && isHeld(stock))) {
		return null;
	}
	const now = stock.items.find((entry) => entry.id === item.id);
	return now?.available ?? item.available ?? 0;
}

/** Players the items pay before one of them runs out; null: no limit. */
export function playersPaid(
	picks: readonly RewardPick[],
	stock: RewardStock
): number | null {
	const each = picks.flatMap((pick) => {
		const available = availableOf(pick, stock);
		return available === null ? [] : [playersPaidBy(available, pick.quantity)];
	});
	return each.length > 0 ? Math.min(...each) : null;
}

/** Why these items cannot pay `slots` players, in plain words (null: fine). */
export function itemsProblem(
	picks: readonly RewardPick[],
	slots: number,
	stock: RewardStock
): string | null {
	if (picks.length === 0 || !isHeld(stock)) {
		return null;
	}
	const paid = playersPaid(picks, stock);
	if (paid !== null && paid < slots) {
		return paid === 0
			? "You do not have enough of these items to pay one player"
			: `Your items pay ${playersLabel(paid)}, not ${formatNumber(slots)}`;
	}
	return copiesPerPlayer(picks) * slots > I.heldMax
		? `At most ${itemsLabel(I.heldMax)} can be held at once`
		: null;
}

/** A pick as the board card and the ConTracker preview show it. */
export function pickView({ item, quantity }: RewardPick): RewardView {
	const name = quantity > 1 ? pluralName(item.name) : item.name;
	const shown = item.type === "Display" ? name : `${item.quality} ${name}`;
	return {
		description: "",
		image: item.image,
		itemId: item.id,
		label: quantity > 1 ? `${formatNumber(quantity)} ${shown}` : shown,
		legacyItemId: item.legacyItemId,
		name: item.name,
		quality: item.quality,
		quantity,
		type: item.type,
	};
}

/** The reward items of a saved contract, to start a new draft from. */
export const picksOf = (rewards: readonly RewardView[]): RewardPick[] =>
	rewards.map((r) => ({
		item: {
			available: null,
			id: r.itemId,
			image: r.image,
			legacyItemId: r.legacyItemId,
			name: r.name,
			quality: r.quality,
			type: r.type,
		},
		quantity: Math.min(I.quantityMax, Math.max(1, r.quantity)),
	}));
