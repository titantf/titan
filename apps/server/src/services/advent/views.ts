// Reward parts as the page shows them: item names and art from the store
// catalogue copy, flair names from the flair catalogue. Read only.
import type { AdventRewardView } from "@hype/contracts/advent";
import { FLAIR_KIND_LABEL, findFlairItem } from "@hype/contracts/flair-catalog";

import { isChestFunction, toItemDefView } from "../inventory/catalog";
import { storeCatalog } from "../inventory/catalog-cache";
import type { PartLike } from "./rules";

const itemIdsOf = (rewards: readonly PartLike[][]): string[] => [
	...new Set(
		rewards
			.flat()
			.filter((p) => p.kind === "item" && p.itemId)
			.map((p) => String(p.itemId))
	),
];

const CHEST_HINT = "Open it on the Chests page for one random item.";

type CatalogRow = Parameters<typeof toItemDefView>[0];

/** An item part; `row` is its catalogue row (missing when it was deleted). */
function itemView(
	part: PartLike,
	row: CatalogRow | undefined
): AdventRewardView {
	const itemId = String(part.itemId);
	const quantity = part.quantity ?? 1;
	if (!row) {
		// The definition was deleted after the door was paid.
		return {
			chest: false,
			description: "",
			image: "",
			itemId,
			kind: "item",
			name: "Item",
			quality: "Common",
			quantity,
		};
	}
	const def = toItemDefView(row);
	const chest = isChestFunction(def.function);
	return {
		chest,
		description: def.description || (chest ? CHEST_HINT : ""),
		image: def.image,
		itemId,
		kind: "item",
		name: def.name,
		quality: def.quality,
		quantity,
	};
}

/** A flair part, named from the flair catalogue. */
function flairView(part: PartLike): AdventRewardView {
	const flair = findFlairItem(part.flairId ?? "");
	return {
		blurb: flair?.blurb ?? "",
		flairId: part.flairId ?? "",
		flairKind: flair ? FLAIR_KIND_LABEL[flair.kind] : "Flair",
		kind: "flair",
		name: flair?.name ?? "Flair item",
		quality: flair?.quality ?? "Common",
	};
}

/**
 * A mapper from stored parts to view parts. It loads the catalogue rows of
 * every item in `rewards` once, so mapping 25 doors is one cache read.
 */
export async function rewardViewer(
	rewards: readonly PartLike[][]
): Promise<(parts: readonly PartLike[]) => AdventRewardView[]> {
	const ids = itemIdsOf(rewards);
	const catalog = ids.length > 0 ? await storeCatalog(ids) : null;
	const one = (part: PartLike): AdventRewardView | null => {
		if (
			part.kind === "credits" ||
			part.kind === "gems" ||
			part.kind === "luckycoins"
		) {
			return { amount: part.amount ?? 0, kind: part.kind };
		}
		if (part.kind === "item") {
			return itemView(part, catalog?.get(String(part.itemId)));
		}
		if (part.kind === "plus") {
			return { amount: part.amount ?? 0, kind: "plus" };
		}
		return part.kind === "flair" ? flairView(part) : null;
	};
	return (parts) =>
		parts.map(one).filter((v): v is AdventRewardView => v !== null);
}

/** Views of one reward. */
export async function rewardViews(
	parts: readonly PartLike[]
): Promise<AdventRewardView[]> {
	return (await rewardViewer([[...parts]]))(parts);
}

const money = (cents: number) => (cents / 100).toFixed(2);

/** One line for the staff log: "10.00 credits + 1x Rare Chest". */
export function describeReward(views: readonly AdventRewardView[]): string {
	if (views.length === 0) {
		return "nothing";
	}
	return views
		.map((v) => {
			switch (v.kind) {
				case "credits":
					return `${money(v.amount)} credits`;
				case "gems":
					return `${v.amount} gems`;
				case "luckycoins":
					return `${v.amount} lucky coins`;
				case "item":
					return `${v.quantity}x ${v.name} (${v.itemId})`;
				case "plus":
					return `${v.amount} month(s) of Titan Plus`;
				default:
					return `flair ${v.name} (${v.flairId})`;
			}
		})
		.join(" + ");
}
