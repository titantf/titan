"use client";

import { plainText } from "@hype/contracts/colour-codes";

import { ItemImg, itemFrame, QualityTag } from "@/components/items/item-image";
import { ItemName } from "@/components/items/item-name";
import { fromMarketItem } from "@/components/items/preview/preview-from";
import { SectionTitle } from "@/components/supply/section-title";

import { OwnedCount } from "../owned-count";
import type { ShopItem } from "../types";
import { artRounding } from "./front-tile";
import { TilePrice } from "./tile-parts";

/** What players bought most this week: rank only, no sales numbers. */
export function PopularShelf({
	items,
	onInspect,
}: {
	items: ShopItem[];
	onInspect: (itemId: string) => void;
}) {
	return (
		<section aria-labelledby="shop-popular" className="space-y-3">
			<SectionTitle id="shop-popular" title="Popular this week" />
			{/* Phones swipe columns of three. */}
			<ol className="page-bleed grid snap-x snap-mandatory scroll-px-[calc(1rem+var(--page-side,0rem))] auto-cols-[300px] grid-flow-col grid-rows-3 gap-2.5 overflow-x-auto pb-2 md:mx-0 md:grid-flow-row md:grid-cols-2 md:grid-rows-none md:gap-3 md:overflow-visible md:px-0 md:pb-0 lg:grid-cols-3">
				{items.map((item, index) => (
					<li className="snap-start" key={item.id}>
						<button
							className="shop-tile flex w-full items-center gap-3 rounded-xl bg-card p-2 text-left outline-none focus-visible:ring-2 focus-visible:ring-ring"
							onClick={() => onInspect(item.id)}
							type="button"
						>
							<span className="w-5 shrink-0 text-center font-display font-extrabold text-muted-foreground text-xl tabular-nums">
								{index + 1}
							</span>
							<span
								className="shop-art flex size-18 shrink-0 items-center justify-center overflow-hidden rounded-lg p-1.5"
								{...itemFrame(item.quality)}
							>
								<ItemImg
									alt={plainText(item.name)}
									className={artRounding(item.type)}
									effect={{ fn: item.effect, type: item.type }}
									image={item.image}
									preview={fromMarketItem(item)}
									quality={item.quality}
									size={72}
								/>
							</span>
							<span className="flex min-w-0 flex-1 flex-col gap-0.5">
								<ItemName
									className="font-medium text-sm"
									lines={2}
									name={item.name}
								/>
								<span className="flex flex-wrap items-center gap-x-2">
									<QualityTag quality={item.quality} />
									<OwnedCount
										className="text-muted-foreground text-xs"
										itemId={item.id}
									/>
								</span>
								<TilePrice item={item} />
							</span>
						</button>
					</li>
				))}
			</ol>
		</section>
	);
}
