"use client";

// The top of the windows that open from somebody's wishlist or collection
// book (#4987): the item, and whom it is for.
import { shownName } from "@hype/contracts/colour-codes";
import {
	DialogDescription,
	DialogHeader,
	DialogTitle,
} from "@hype/ui/components/dialog";
import { cn } from "@hype/ui/lib/utils";

import { QualityTag } from "@/components/items/item-image";
import { ItemPicture } from "@/components/items/item-picture";
import { ColouredText } from "@/components/name-tags/coloured-text";
import { PlayerLevel } from "@/components/player/player-level";
import { PlayerPicture } from "@/components/player/player-picture";

import type { WishOption, WishPlayer } from "./wish-list";
import { QUALITY_TINT, qualityVar } from "./wish-parts";

/** The item's picture on the colour of its quality. */
export function WishPicture({ item }: Pick<WishOption, "item">) {
	return (
		<div
			className={cn(
				"grid size-24 shrink-0 place-items-center rounded-xl",
				QUALITY_TINT
			)}
			style={qualityVar(item.quality)}
		>
			<div className="grid size-20 place-items-center">
				<ItemPicture
					item={{ ...item, itemId: item.id }}
					nameBeside
					preview={false}
					size={80}
				/>
			</div>
		</div>
	);
}

/** "Gift for NightOwl": the item and the player it goes to. */
export function WishWindowTop({
	item,
	player,
	title,
}: {
	player: WishPlayer;
	title: string;
} & Pick<WishOption, "item">) {
	return (
		<div className="flex items-center gap-4">
			<WishPicture item={item} />
			<DialogHeader className="min-w-0 flex-1 gap-2 text-left">
				<DialogTitle className="break-words leading-tight md:pr-6">
					{title}
				</DialogTitle>
				<DialogDescription className="space-y-2" render={<div />}>
					<p className="font-medium text-foreground">
						<ColouredText text={shownName(item)} />
					</p>
					<QualityTag quality={item.quality} />
					<p className="flex min-w-0 items-center gap-1.5">
						<PlayerPicture className="size-5" player={player} />
						<span className="truncate">{player.name}</span>
						<PlayerLevel brief steamId={player.steamId} />
					</p>
				</DialogDescription>
			</DialogHeader>
		</div>
	);
}
