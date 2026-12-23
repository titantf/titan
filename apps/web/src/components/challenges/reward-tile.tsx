"use client";

import { plainText } from "@hype/contracts/colour-codes";
import { qualityColor } from "@hype/contracts/items";
import { cn } from "@hype/ui/lib/utils";

import { ItemImg } from "@/components/items/item-image";
import { ItemThumb } from "@/components/items/item-thumb";
import { ItemHover } from "@/components/items/preview/item-hover";

import { isAmount, rewardBadge } from "./reward-badge";
import type { RewardView } from "./types";

export type RewardTileSize = 32 | 40 | 44 | 48 | 56;

/**
 * A reward's tile; it opens the item preview card (with how many it gives).
 * `tint` draws the campaign tile: the item's quality colour at 15% behind
 * the picture, no frame rule (titan#1329). The x200 badge sits bottom right
 * (titan#1538); the exact number is in the tile's label. XP, Gems and Credits
 * show none, as the words beside the tile say the amount (titan#1553): set
 * `amount` where no words stand beside it.
 */
export function RewardTile({
	amount = false,
	reward,
	size = 48,
	tint = false,
}: {
	/** No words beside the tile: XP, Gems and Credits keep their number. */
	amount?: boolean;
	reward: RewardView;
	size?: RewardTileSize;
	tint?: boolean;
}) {
	const badge = rewardBadge(reward, amount);
	// "3 copies" in the card is for items; Gems, XP and Credits are amounts.
	const copies = badge !== null && !isAmount(reward);
	const padding = Math.round(size * (size < 48 ? 0.08 : 0.1));
	return (
		<ItemHover
			item={{
				count: copies ? reward.quantity : null,
				description: reward.description,
				image: reward.image,
				itemId: reward.itemId,
				name: reward.name,
				quality: reward.quality,
				type: reward.type,
			}}
			label={plainText(reward.label)}
			render={
				<span className="relative inline-flex shrink-0">
					{tint ? (
						<span
							className="flex shrink-0 items-center justify-center overflow-hidden rounded-lg"
							style={{
								backgroundColor: `color-mix(in srgb, ${qualityColor(reward.quality)} 15%, transparent)`,
								height: size,
								padding,
								width: size,
							}}
						>
							<ItemImg
								alt={plainText(reward.name)}
								image={reward.image}
								quality={reward.quality}
								size={size}
							/>
						</span>
					) : (
						<ItemThumb
							alt={plainText(reward.name)}
							image={reward.image}
							quality={reward.quality}
							size={size}
						/>
					)}
					{badge ? (
						<span
							aria-hidden="true"
							className={cn(
								"absolute -right-1 -bottom-1 whitespace-nowrap rounded-full bg-background px-1 font-semibold text-[10px] text-foreground tabular-nums leading-4",
								!tint && "border"
							)}
						>
							{badge}
						</span>
					) : null}
				</span>
			}
		/>
	);
}

/** Reward pictures without words, so each one carries its number. */
export function RewardList({
	rewards,
	empty = "There are no rewards.",
	size,
	tint,
}: {
	empty?: string;
	rewards: RewardView[];
	size?: RewardTileSize;
	tint?: boolean;
}) {
	if (rewards.length === 0) {
		return <p className="text-muted-foreground text-xs">{empty}</p>;
	}
	return (
		<div className="flex flex-wrap gap-2.5">
			{rewards.map((r) => (
				<RewardTile
					amount
					key={`${r.itemId}:${r.quantity}`}
					reward={r}
					size={size}
					tint={tint}
				/>
			))}
		</div>
	);
}
