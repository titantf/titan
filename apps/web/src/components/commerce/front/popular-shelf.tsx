"use client";

import { shownName } from "@hype/contracts/colour-codes";

import { QualityTag } from "@/components/items/item-image";
import { ItemName } from "@/components/items/item-name";
import { SoldThisWeek } from "@/components/items/item-numbers";
import { ItemPicture } from "@/components/items/item-picture";
import { ShelfRank } from "@/components/site/shelf";
import { SectionTitle } from "@/components/supply/section-title";

import { OwnedCount } from "../owned-count";
import type { ShopItem } from "../types";
import { artRounding } from "./front-tile";
import { shopArt } from "./shop-art";
import { TilePrice } from "./tile-parts";

/** What players bought most this week: most buyers first. */
export function PopularShelf({
	items,
	onInspect,
}: {
	items: ShopItem[];
	onInspect: (itemId: string) => void;
}) {
	return (
		<section aria-labelledby="shop-popular" className="@container space-y-3">
			<SectionTitle id="shop-popular" title="Popular this week" />
			{/* Phones and narrow shelves swipe columns of three. */}
			<ol className="page-bleed relative @2xl:mx-0 @2xl:mt-0 -mt-1 grid snap-x snap-mandatory scroll-px-[calc(1rem+var(--page-side,0rem))] auto-cols-[minmax(300px,1fr)] @2xl:grid-flow-row grid-flow-col @2xl:grid-cols-2 @4xl:grid-cols-3 @2xl:grid-rows-none grid-rows-3 @2xl:gap-3 gap-2.5 @2xl:overflow-visible overflow-x-auto @2xl:px-0 @2xl:pt-0 @2xl:pb-0 pt-1 pb-2">
				{items.map((item, index) => (
					<li className="snap-start" key={item.id}>
						<button
							className="shop-tile flex h-full w-full items-center gap-3 rounded-xl bg-card p-2 text-left outline-none focus-visible:ring-2 focus-visible:ring-ring max-[19rem]:flex-wrap"
							onClick={() => onInspect(item.id)}
							type="button"
						>
							<ShelfRank rank={index + 1} />
							<span
								className="shop-art flex size-18 shrink-0 items-center justify-center overflow-hidden rounded-lg p-1.5"
								{...shopArt(item.quality)}
							>
								<ItemPicture
									className={artRounding(item.type)}
									item={item}
									nameBeside
									size={72}
								/>
							</span>
							<span className="flex min-w-0 flex-1 flex-col gap-0.5 max-[19rem]:basis-full">
								<ItemName
									className="font-medium text-sm"
									lines={2}
									name={shownName(item)}
								/>
								<span className="flex flex-wrap items-center gap-x-2">
									<QualityTag quality={item.quality} />
									<OwnedCount
										className="text-muted-foreground text-xs"
										itemId={item.id}
									/>
								</span>
								<SoldThisWeek sold={item.soldThisWeek} />
								<TilePrice item={item} />
							</span>
						</button>
					</li>
				))}
			</ol>
		</section>
	);
}
