"use client";

import type { BrowsePage, MarketPulse } from "@hype/contracts/market-browse";
import type { SupplyPage } from "@hype/contracts/supply";
import { Button } from "@hype/ui/components/button";
import { type UseQueryResult, useQuery } from "@tanstack/react-query";
import { PlusIcon, TagIcon } from "lucide-react";
import dynamic from "next/dynamic";
import { useState } from "react";

import { useOpenedOnce } from "@/components/core/lazy-dialog";

import { PageContainer } from "@/components/site/page-header";
import { SignInLink } from "@/components/site/sign-in-link";
import { useIsSample } from "@/components/site/skullet";
import { ItemCounter } from "@/components/stats/item-counter";
import { useLimitedOffers } from "@/components/supply/hooks";
import type { MarketSection } from "@/config/market-sections";
import { useMe } from "@/hooks/use-me";
import { useT } from "@/i18n/provider";
import { livePoll } from "@/lib/query-policy";

import {
	clearedFilters,
	isFiltered,
	type MarketFilters,
	type MarketView,
} from "./browse/filters";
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
 * The Bundles and My market tabs are chunks of their own (the server
 * still draws the one a link opens on); the sell and new-box dialogs load on
 * first open.
 */
const MysteryboxGrid = dynamic(
	() => import("./mysterybox-grid").then((m) => m.MysteryboxGrid),
	// A boundary of its own: the page stays while this loads (#2081).
	{ loading: () => <div className="min-h-96" /> }
);
const MyMarket = dynamic(
	() => import("./browse/my-market").then((m) => m.MyMarket),
	{ loading: () => <div className="min-h-96" /> }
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

/** The sell and new-box dialogs: signed-in only, mounted on first open. */
function MarketDialogs({
	boxMounted,
	boxOpen,
	onBoxChange,
	onSellOpenChange,
	sellItemId,
	sellMounted,
	sellShown,
	signedIn,
}: {
	boxMounted: boolean;
	boxOpen: boolean;
	onBoxChange: (open: boolean) => void;
	onSellOpenChange: (open: boolean) => void;
	/** `?sell=<id>`: the copy the sell dialog opens with ("" for none). */
	sellItemId: string;
	sellMounted: boolean;
	sellShown: boolean;
	signedIn: boolean;
}) {
	return (
		<>
			{signedIn && sellMounted ? (
				<SellItemDialog
					initialItemId={sellItemId || undefined}
					onOpenChange={onSellOpenChange}
					open={sellShown}
				/>
			) : null}
			{signedIn && boxMounted ? (
				<CreateMysteryboxDialog onOpenChange={onBoxChange} open={boxOpen} />
			) : null}
		</>
	);
}

/**
 * The market page: the tape of recent sales, the header with search and live
 * facts, the sections (Listings, Bundles, My market), and on Listings
 * the shelves and the grid. The section is the path, filters, sort and page
 * its query (`useMarketView`). The Outpost is a page of its own (/outpost, #1637).
 *
 * Nothing here moves credits or items: the grid and the shelves only read,
 * and every buy, sell and trade goes through the market's and the Supply
 * Store's own routes from their dialogs. The loading screen draws the tabs, the
 * tape's place and the title itself (market-title.tsx), so its sample starts
 * under them.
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
	const t = useT();
	const sample = useIsSample();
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
	const setTab = (next: MarketSection) => update((v) => ({ ...v, tab: next }));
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
			{t("Sell")}
		</Button>
	) : (
		<Button nativeButton={false} render={<SignInLink callbackURL="/market" />}>
			{t("Sign in to sell")}
		</Button>
	);

	const parts = (
		<>
			{sample ? null : (
				<>
					<MarketTabs inPlace={{ onTab: setTab, view }} />
					<MarketTicker sales={pulse.data?.ticker ?? []} />
				</>
			)}
			<MarketHeader
				facts={pulse.data?.facts ?? null}
				limited={limitedLive > 0 ? limitedLive : null}
				onCreateBox={() => setBoxOpen(true)}
				onSearch={(q) => setFilters({ page: 1, q }, "replace")}
				onSell={openSell}
				q={filters.q}
				signedIn={signedIn}
			/>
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
									{t("Create a bundle")}
								</Button>
							) : null}
						</PhoneBar>
						<MysteryboxGrid initial={initialBoxes} />
					</div>
				) : null}
				{tab === "mine" ? (
					<div>
						<PhoneBar action={sellAction} />
						<MyMarket onSell={openSell} viewer={viewer} />
					</div>
				) : null}
			</div>
			<MarketDialogs
				boxMounted={boxMounted}
				boxOpen={boxOpen}
				onBoxChange={setBoxOpen}
				onSellOpenChange={onSellOpenChange}
				sellItemId={view.sell}
				sellMounted={sellMounted}
				sellShown={sellShown}
				signedIn={signedIn}
			/>
		</>
	);
	return sample ? parts : <PageContainer>{parts}</PageContainer>;
}
