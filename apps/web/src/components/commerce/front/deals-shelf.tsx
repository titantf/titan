"use client";

import type { ShopFront } from "@hype/contracts/shop-front";
import { cn } from "@hype/ui/lib/utils";

import { SectionTitle } from "@/components/supply/section-title";
import { TimeLeft } from "@/components/supply/time-left";

import { drawnLast, orderDeals, type TileSize, tileSize } from "./deal-layout";
import { FrontTile } from "./front-tile";
import { HeroTile } from "./hero-tile";

/** A sideways row on phones; from tablets up its tiles join the grid. */
export const SWIPE_ROW =
	"page-bleed flex snap-x snap-mandatory scroll-px-[calc(1rem+var(--page-side,0rem))] gap-2.5 overflow-x-auto pb-2 md:contents";

const TABLET: Record<TileSize, string> = {
	L: "md:col-span-2 md:row-span-2",
	S: "md:col-span-1 md:flex-col",
	W: "md:col-span-2 md:flex-row",
};
const DESKTOP: Record<TileSize, string> = {
	L: "lg:col-span-2 lg:row-span-2",
	S: "lg:col-span-1 lg:flex-col",
	W: "lg:col-span-2 lg:flex-row",
};
const TABLET_ART: Record<TileSize, string> = {
	L: "",
	S: "md:h-36 md:w-full",
	W: "md:h-auto md:w-[45%]",
};
const DESKTOP_ART: Record<TileSize, string> = {
	L: "",
	S: "lg:h-36 lg:w-full",
	W: "lg:h-auto lg:w-[45%]",
};

/** Today's deals with one countdown, on the server's clock. */
export function DealsShelf({
	deals,
	now,
	onExpire,
	onInspect,
}: {
	deals: NonNullable<ShopFront["deals"]>;
	now: string;
	onExpire: () => void;
	onInspect: (itemId: string) => void;
}) {
	const items = orderDeals(deals.items);
	const count = items.length;
	// Five or six deals have a large tile; on phones it has its own row.
	const hero = tileSize("desktop", count, 0) === "L" ? items[0] : undefined;
	const rest = hero ? items.slice(1) : items;
	const offset = hero ? 1 : 0;
	return (
		<section aria-labelledby="shop-deals" className="space-y-3">
			<div className="flex flex-col gap-1 md:flex-row md:items-end md:justify-between">
				<SectionTitle id="shop-deals" title="Today's deals" />
				<p className="text-muted-foreground text-sm">
					New deals in{" "}
					<TimeLeft
						className="font-semibold text-foreground"
						doneLabel="a moment"
						// New deals are a new countdown (it fires once).
						key={deals.endsAt}
						onDone={onExpire}
						serverNow={now}
						to={deals.endsAt}
					/>
				</p>
			</div>
			<div className="space-y-2.5 md:grid md:auto-rows-[minmax(228px,auto)] md:grid-cols-4 md:gap-3 md:space-y-0 lg:grid-cols-5">
				{hero ? (
					<HeroTile
						className={cn(TABLET.L, DESKTOP.L)}
						item={hero}
						onInspect={onInspect}
					/>
				) : null}
				<div className={SWIPE_ROW}>
					{rest.map((item, index) => {
						const at = index + offset;
						const tablet = tileSize("tablet", count, at);
						const desktop = tileSize("desktop", count, at);
						return (
							<FrontTile
								artClassName={cn(TABLET_ART[tablet], DESKTOP_ART[desktop])}
								className={cn(
									"w-39 shrink-0 snap-start md:w-auto",
									TABLET[tablet],
									DESKTOP[desktop],
									drawnLast("tablet", count, at) &&
										"md:order-last lg:order-none",
									drawnLast("desktop", count, at) && "lg:order-last"
								)}
								item={item}
								key={item.id}
								onInspect={onInspect}
								priceClassName={cn(
									tablet === "W" && "md:text-2xl",
									desktop === "W" ? "lg:text-2xl" : "lg:text-xl"
								)}
							/>
						);
					})}
				</div>
			</div>
		</section>
	);
}
