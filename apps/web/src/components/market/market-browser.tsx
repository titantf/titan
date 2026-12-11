"use client";

import type { BrowsePage, MarketPulse } from "@hype/contracts/market-browse";
import type { SupplyPage } from "@hype/contracts/supply";
import { Button } from "@hype/ui/components/button";
import type { UseQueryResult } from "@tanstack/react-query";
import { useQuery } from "@tanstack/react-query";
import { PlusIcon, TagIcon } from "lucide-react";
import dynamic from "next/dynamic";
import { useState } from "react";

import { useOpenedOnce } from "@/components/core/lazy-dialog";

import { PageContainer } from "@/components/site/page-header";
import { ItemCounter } from "@/components/stats/item-counter";
import { useLimitedOffers } from "@/components/supply/hooks";
import { OutpostTab } from "@/components/tf2/outpost/outpost-lazy";
import { useMe } from "@/hooks/use-me";
import { livePoll } from "@/lib/query-policy";
import { steamSignInUrl } from "@/lib/steam-sign-in";
import type { MarketFilters, MarketTab, MarketView } from "./browse/filters";
import { clearedFilters, isFiltered } from "./browse/filters";
import { fetchPulse } from "./browse/market-api";
import { MarketGrid } from "./browse/market-grid";
import { MarketHeader } from "./browse/market-header";
import { MarketShelves } from "./browse/market-shelves";
import { MarketTabs } from "./browse/market-tabs";
import { MarketTicker } from "./browse/market-ticker";
import { PhoneBar } from "./browse/phone-bar";
import { useMarketView } from "./browse/use-market-view";
import type { CursorPage, Mysterybox } from "./types";
import { MARKET_KEY } from "./use-market-action";

/*
 * The Mystery boxes and My market tabs are chunks of their own (the server
 * still draws the one a link opens on); the sell and new-box dialogs load on
 * first open.
 */
const MysteryboxGrid = dynamic(() =>
	import("./mysterybox-grid").then((m) => m.MysteryboxGrid)
);
const MyMarket = dynamic(() =>
	import("./browse/my-market").then((m) => m.MyMarket)
);
const SellItemDialog = dynamic(
	() => import("./sell-item-dialog").then((m) => m.SellItemDialog),
	{ ssr: false }
);
const CreateMysteryboxDialog = dynamic(
	() => import("./mysterybox-dialogs").then((m) => m.CreateMysteryboxDialog),
	{ ssr: false }
);

/** The tape and the shelves follow the market without a reload. */
const PULSE_EVERY_MS = 30_000;

/**
 * The market page: the tape of recent sales, the header with search and live
 * facts, the sections (Listings, Mystery boxes, Trade posts, The Outpost for
 * TF2 items, My market), and on Listings the shelves and the grid. Tab,
 * filters, sort and page live in the page link (`useMarketView`).
 *
 * Nothing here moves credits or items: the grid and the shelves only read,
 * and every buy, sell and trade goes through the market's and the Supply
 * Store's own routes from their dialogs.
 */
export function MarketBrowser({
	initialView,
	initialPage,
	initialPulse,
	initialBoxes,
	initialLimited,
}: {
	/** The page link as the server parsed it. */
	initialView: MarketView;
	/** The grid for `initialView.filters`, when the server could load it. */
	initialPage?: BrowsePage;
	initialPulse?: MarketPulse;
	initialBoxes?: CursorPage<Mysterybox>;
	initialLimited?: SupplyPage;
}) {
	const { data: me } = useMe();
	const { view, update } = useMarketView(initialView);
	const [sellOpen, setSellOpen] = useState(false);
	const [boxOpen, setBoxOpen] = useState(false);
	const pulse = useQuery({
		initialData: initialPulse,
		queryFn: fetchPulse,
		queryKey: [...MARKET_KEY, "pulse"],
		refetchInterval: livePoll(PULSE_EVERY_MS),
		retry: false,
		// `initialData` is optional: the result can still be pending.
	}) as UseQueryResult<MarketPulse>;
	// The Supply Store's limited offers: the same query its shelf reads.
	const limited = useLimitedOffers(initialLimited);
	const limitedLive = limited.data?.offers.length ?? 0;

	const signedIn = Boolean(me);
	const viewer = me
		? { credits: me.balances.credits, userId: me.user.id }
		: null;
	const { filters, tab } = view;
	const setTab = (next: MarketTab) => update((v) => ({ ...v, tab: next }));
	const setFilters = (
		patch: Partial<MarketFilters>,
		mode: "push" | "replace" = "push"
	) =>
		update(
			(v) => ({ ...v, filters: { ...v.filters, ...patch }, tab: "listings" }),
			mode
		);
	const clear = () =>
		update((v) => ({ ...v, filters: clearedFilters(v.filters) }));
	const sellShown = sellOpen || Boolean(view.sell);
	const sellMounted = useOpenedOnce(sellShown);
	const boxMounted = useOpenedOnce(boxOpen);
	const openSell = () => setSellOpen(true);
	// `?sell=<id>` opens the dialog; closing it drops the deep link, so a
	// reload does not open it again.
	const onSellOpenChange = (open: boolean) => {
		setSellOpen(open);
		if (!open && view.sell) {
			update((v) => ({ ...v, sell: "" }), "replace");
		}
	};

	const sellAction = signedIn ? (
		<Button onClick={openSell}>
			<TagIcon data-icon="inline-start" />
			Sell
		</Button>
	) : (
		<Button
			nativeButton={false}
			render={<a href={steamSignInUrl("/market")} />}
		>
			Sign in to sell
		</Button>
	);

	return (
		<PageContainer>
			<MarketTicker sales={pulse.data?.ticker ?? []} />
			<MarketHeader
				facts={pulse.data?.facts ?? null}
				limited={limitedLive > 0 ? limitedLive : null}
				onCreateBox={() => setBoxOpen(true)}
				onSearch={(q) => setFilters({ page: 1, q }, "replace")}
				onSell={openSell}
				q={filters.q}
				signedIn={signedIn}
			>
				<MarketTabs onTab={setTab} view={view} />
			</MarketHeader>
			<div className="space-y-6 pt-4">
				<ItemCounter />
				{tab === "listings" ? (
					<>
						{/* Someone searching wants the results first, not the shelves. */}
						{isFiltered(filters) || filters.page > 1 ? null : (
							<MarketShelves
								initialLimited={initialLimited}
								pulse={pulse.data}
							/>
						)}
						<MarketGrid
							filters={filters}
							initialFilters={initialView.filters}
							initialPage={initialPage}
							onChange={(patch) => setFilters(patch)}
							onClear={clear}
							onSell={openSell}
							phoneAction={sellAction}
							signedIn={signedIn}
						/>
					</>
				) : null}
				{tab === "mysteryboxes" ? (
					<div>
						<PhoneBar action={sellAction}>
							{signedIn ? (
								<Button onClick={() => setBoxOpen(true)} variant="outline">
									<PlusIcon data-icon="inline-start" />
									Create a mystery box
								</Button>
							) : null}
						</PhoneBar>
						<MysteryboxGrid initial={initialBoxes} />
					</div>
				) : null}
				<OutpostTab onLeave={() => setTab("listings")} open={tab === "tf2"} />
				{tab === "mine" ? (
					<div>
						<PhoneBar action={sellAction} />
						<MyMarket onSell={openSell} viewer={viewer} />
					</div>
				) : null}
			</div>
			{signedIn && sellMounted ? (
				<SellItemDialog
					initialItemId={view.sell || undefined}
					onOpenChange={onSellOpenChange}
					open={sellShown}
				/>
			) : null}
			{signedIn && boxMounted ? (
				<CreateMysteryboxDialog onOpenChange={setBoxOpen} open={boxOpen} />
			) : null}
		</PageContainer>
	);
}
