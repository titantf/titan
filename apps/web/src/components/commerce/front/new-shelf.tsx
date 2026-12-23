"use client";

import type { ShopFront } from "@hype/contracts/shop-front";
import { cn } from "@hype/ui/lib/utils";
import { ArrowRightIcon } from "lucide-react";
import Link from "next/link";

import { SectionTitle } from "@/components/supply/section-title";
import { newFirst } from "@/hooks/use-news";

import { SWIPE_ROW } from "./deals-shelf";
import { FrontTile } from "./front-tile";

/** How many fit one row: four on tablets, six on desktop, all on phones. */
function shownAt(index: number) {
	if (index < 4) {
		return "";
	}
	return index < 6 ? "md:hidden lg:flex" : "md:hidden";
}

/** The newest items. */
export function NewShelf({
	items,
	newIds,
	onInspect,
}: {
	items: ShopFront["newItems"];
	/** Items that came since the player's last visit (#1559): marked, and first. */
	newIds: ReadonlySet<string>;
	onInspect: (itemId: string) => void;
}) {
	return (
		<section aria-labelledby="shop-new" className="space-y-3">
			<div className="flex items-end justify-between gap-3">
				<SectionTitle id="shop-new" title="New" />
				<Link
					className="inline-flex items-center gap-1 font-medium text-brand-text text-sm hover:underline max-md:min-h-11"
					href="/shop?category=Any&order=3"
				>
					See all new
					<ArrowRightIcon aria-hidden className="size-3.5" />
				</Link>
			</div>
			<div className="md:grid md:grid-cols-4 md:gap-3 lg:grid-cols-6">
				<div className={SWIPE_ROW}>
					{newFirst(items, (item) => newIds.has(item.id)).map((item, index) => (
						<FrontTile
							className={cn(
								"w-39 shrink-0 snap-start md:w-auto",
								shownAt(index)
							)}
							creator={item.creator}
							isNew={newIds.has(item.id)}
							item={item}
							key={item.id}
							onInspect={onInspect}
						/>
					))}
				</div>
			</div>
		</section>
	);
}
