"use client";

import "./shop-front.css";

import type { ShopBundles } from "@hype/contracts/shop-bundles";
import type { ShopFront } from "@hype/contracts/shop-front";
import type { ShopSeasonal } from "@hype/contracts/shop-seasonal";
import type { SupplyOffer, SupplyPage } from "@hype/contracts/supply";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";

import { BuyDialog } from "@/components/supply/buy-dialog";
import { splitDaily } from "@/components/supply/daily-split";
import { useSupplyPage } from "@/components/supply/hooks";
import { api } from "@/lib/api-client";
import { livePoll } from "@/lib/query-policy";

import { BundlesShelf } from "./bundles-shelf";
import { DealsShelf } from "./deals-shelf";
import { DropShelf } from "./drop-shelf";
import { NewShelf } from "./new-shelf";
import { PopularShelf } from "./popular-shelf";
import { SeasonalShelf } from "./seasonal-shelf";
import { ShelvesSkeleton } from "./shelves-skeleton";
import { ThemesShelf } from "./themes-shelf";

/** What the server page fetched; a part that failed is left out. */
export interface InitialShelves {
	/** Only what the shelves show (./front-bundles.ts). */
	bundles?: ShopBundles;
	front?: ShopFront;
	seasonal?: ShopSeasonal;
	supply?: SupplyPage;
}

/** Between two looks for the new deals once the countdown ran out. */
const NEW_DEALS_POLL_MS = 30_000;

/** The server puts the new deals up within a minute; look that long and more. */
const NEW_DAY_MS = 5 * 60_000;
const DAY_MS = 86_400_000;

/** No deals in the first minutes of a day (UTC): they may still come. */
const dealsDue = (front: ShopFront | undefined): boolean =>
	front !== undefined &&
	front.deals === null &&
	Date.parse(front.now) % DAY_MS < NEW_DAY_MS;

/** The front page's data, asked again when its deals end. */
function useShopFront(initial: ShopFront | undefined) {
	// The end of the deals whose countdown ran out here.
	const [ended, setEnded] = useState<string | null>(null);
	const query = useQuery({
		initialData: initial,
		queryFn: () => api.get<ShopFront>("/api/commerce/shop/front"),
		// Under ["commerce"]: a purchase refreshes it with the rest of the shop.
		queryKey: ["commerce", "shop", "front"],
		// The answer at zero can still be the old one: look until it changes.
		refetchInterval: livePoll<ShopFront>((data) => {
			const endsAt = data?.deals?.endsAt ?? ended;
			return dealsDue(data) || (ended !== null && endsAt === ended)
				? NEW_DEALS_POLL_MS
				: false;
		}),
		retry: false,
	});
	return { query, setEnded };
}

/**
 * The shelves over the catalogue: today's deals, seasonal items, the Supply
 * Store's daily drop, new items, bundles, profile themes and popular items. A
 * shelf without items is not drawn, and none is when their data cannot be
 * loaded: the catalogue below still works.
 */
export function ShopShelves({
	initial,
	newIds,
	onInspect,
}: {
	initial: InitialShelves;
	/** Items that came since the player's last visit (#1559): shown first. */
	newIds: ReadonlySet<string>;
	onInspect: (itemId: string) => void;
}) {
	const { query, setEnded } = useShopFront(initial.front);
	const front = query.data;
	const supply = useSupplyPage(initial.supply);
	const page = supply.data;
	const [orderId, setOrderId] = useState<string | null>(null);
	const drop = page ? (splitDaily(page).drop?.current ?? []) : [];
	// Always the offer as the server last described it (price, stock, state).
	const ordered = page?.offers.find((o) => o.id === orderId) ?? null;
	const reloadDrop = () => {
		supply.refetch();
	};
	const deals = front?.deals ?? null;
	const newItems = front?.newItems ?? [];
	const newShelf =
		newItems.length > 0 ? (
			<NewShelf items={newItems} newIds={newIds} onInspect={onInspect} />
		) : null;
	// Something came since the last visit: the New shelf goes on top, from the
	// start or not at all. What is new is known late when the page itself loads;
	// moved then, the shelf pushed the deals away under the player's finger.
	const [newOnTop] = useState(() =>
		newItems.some((item) => newIds.has(item.id))
	);
	return (
		<>
			{front || query.isError ? null : <ShelvesSkeleton />}
			{newOnTop ? newShelf : null}
			{front && deals && deals.items.length > 0 ? (
				<DealsShelf
					deals={deals}
					now={front.now}
					onExpire={() => {
						setEnded(deals.endsAt);
						query.refetch();
						// The daily drop changes at the same time.
						reloadDrop();
					}}
					onInspect={onInspect}
				/>
			) : null}
			<SeasonalShelf initial={initial.seasonal} onInspect={onInspect} />
			{page && drop.length > 0 ? (
				<DropShelf
					offers={drop}
					onExpire={reloadDrop}
					onOrder={(offer: SupplyOffer) => setOrderId(offer.id)}
					page={page}
				/>
			) : null}
			{newOnTop === false ? newShelf : null}
			<BundlesShelf initial={initial.bundles} />
			<ThemesShelf initial={initial.bundles} />
			{front && front.popular.length > 0 ? (
				<PopularShelf items={front.popular} onInspect={onInspect} />
			) : null}
			{page ? (
				<BuyDialog
					callbackURL="/shop"
					offer={ordered}
					onClose={() => setOrderId(null)}
					serverNow={page.now}
				/>
			) : null}
		</>
	);
}
