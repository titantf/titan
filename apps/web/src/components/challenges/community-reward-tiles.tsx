"use client";

import {
	type CommunityChests,
	type CommunityReward,
	communityRewardText,
} from "@hype/contracts/community-rewards";
import { chestText } from "@hype/contracts/season-rewards";

import { GemsIcon } from "@/components/core/currency-icon";
import { Num } from "@/components/core/num";
import { ItemThumb } from "@/components/items/item-thumb";

import type { CommunityChestItem, CommunityOverview } from "./types";

const TILE_PX = 56;

/** What the reward pictures need: the chest items, and the inspect window. */
export interface RewardArt {
	/** Missing from an older server: the words stand alone. */
	chests: CommunityOverview["chests"];
	/** Opens the item's inspect window. */
	onInspect: (itemId: string) => void;
}

/** How many, in the picture's corner; nothing for a single one. */
function Count({ value }: { value: number }) {
	return value > 1 ? (
		<span className="pointer-events-none absolute top-1 right-1 rounded bg-background/90 px-1 font-mono text-[11px] text-foreground tabular-nums">
			x<Num value={value} />
		</span>
	) : null;
}

function ChestTile({
	chest,
	item,
	onInspect,
}: {
	chest: CommunityChests;
	item: CommunityChestItem;
	onInspect: RewardArt["onInspect"];
}) {
	return (
		<button
			aria-label={`Inspect ${chestText(chest)}`}
			className="relative shrink-0 rounded-lg outline-none focus-visible:ring-2 focus-visible:ring-ring"
			onClick={() => onInspect(item.itemId)}
			type="button"
		>
			<ItemThumb
				image={item.image}
				preview={{
					count: chest.count > 1 ? chest.count : null,
					description: item.description,
					image: item.image,
					itemId: item.itemId,
					name: item.name,
					quality: item.quality,
					type: item.type,
				}}
				quality={item.quality}
				size={TILE_PX}
			/>
			<Count value={chest.count} />
		</button>
	);
}

/**
 * A community reward in pictures: the chests as the site's item tiles (hover
 * for the item card, click for the inspect window) and the gems with their
 * icon. The words stand beside it, so the gems are not read out twice.
 */
export function CommunityRewardTiles({
	art,
	reward,
}: {
	art: RewardArt;
	reward: CommunityReward;
}) {
	const tiles = reward.chests.flatMap((chest) => {
		const item = art.chests?.[chest.tier];
		return item ? [{ chest, item }] : [];
	});
	if (tiles.length === 0 && reward.gems <= 0) {
		return null;
	}
	return (
		<div className="flex shrink-0 flex-wrap gap-2">
			{tiles.map(({ chest, item }) => (
				<ChestTile
					chest={chest}
					item={item}
					key={chest.tier}
					onInspect={art.onInspect}
				/>
			))}
			{reward.gems > 0 ? (
				<span
					aria-hidden="true"
					className="flex size-14 shrink-0 flex-col items-center justify-center gap-1 rounded-lg bg-tint"
					title={communityRewardText({ chests: [], gems: reward.gems })}
				>
					<GemsIcon className="size-6 scale-100" />
					<Num
						className="font-semibold text-[11px] tabular-nums leading-none"
						value={reward.gems}
					/>
				</span>
			) : null}
		</div>
	);
}
