"use client";

import type { ShopFront } from "@hype/contracts/shop-front";
import { cn } from "@hype/ui/lib/utils";

import { SHELF_TILE, SWIPE_ROW } from "@/components/site/shelf";
import { SectionTitle } from "@/components/supply/section-title";
import { TimeLeft } from "@/components/supply/time-left";

import { drawnLast, orderDeals, type TileSize, tileSize } from "./deal-layout";
import { FrontTile } from "./front-tile";
import { HeroTile } from "./hero-tile";

const TABLET: Record<TileSize, string> = {
	L: "@2xl:col-span-2 @2xl:row-span-2",
	S: "@2xl:col-span-1",
	W: "@2xl:col-span-2",
};
const DESKTOP: Record<TileSize, string> = {
	L: "@4xl:col-span-2 @4xl:row-span-2",
	S: "@4xl:col-span-1",
	W: "@4xl:col-span-2",
};

/** The small tiles a phone shows of the row before a swipe. */
const IN_VIEW = 2;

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
		<section aria-labelledby="shop-deals" className="@container space-y-3">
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
			<div className="@2xl:grid @2xl:auto-rows-[minmax(228px,auto)] @2xl:grid-cols-4 @4xl:grid-cols-5 @2xl:gap-3 @2xl:space-y-0 space-y-2.5">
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
								className={cn(
									SHELF_TILE,
									TABLET[tablet],
									DESKTOP[desktop],
									drawnLast(count, at) && "@4xl:order-last"
								)}
								item={item}
								key={item.id}
								onInspect={onInspect}
								priority={index < IN_VIEW}
								wide={tablet === "W" || desktop === "W"}
							/>
						);
					})}
				</div>
			</div>
		</section>
	);
}
