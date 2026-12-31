"use client";

import type { MarketPulse } from "@hype/contracts/market-browse";
import { BROWSE_SEARCH_MAX } from "@hype/contracts/market-browse-limits";
import { Button } from "@hype/ui/components/button";
import { cn } from "@hype/ui/lib/utils";
import { PlusIcon, TagIcon } from "lucide-react";
import { Num } from "@/components/core/num";
import { ListSearchBox } from "@/components/items/picker/list-bar";
import { useIsSample } from "@/components/site/skullet";
import { SteamSignInButton } from "@/components/site/steam-sign-in-button";
import { useItemCount } from "@/components/stats/item-counter";
import { StatGrid, StatTile } from "@/components/stats/stat-tile";
import { useT } from "@/i18n/provider";
import { formatNumberFull } from "@/lib/format";

import { MarketTitle } from "./market-title";

/**
 * What matters on the market right now, as numbers from the live routes: the
 * list's own `pulse`, the Supply Store's limited offers and the site's item
 * counter. A number whose route did not answer is left out, never made up.
 */
function Facts({
	facts,
	limited,
}: {
	facts: MarketPulse["facts"] | null;
	limited: number | null;
}) {
	const t = useT();
	const count = useItemCount();
	return (
		<StatGrid
			className={cn(
				// On a phone the last of an odd number takes the whole row.
				"max-sm:[&>:last-child:nth-child(odd)]:col-span-2 lg:grid-cols-3",
				limited === null ? "xl:grid-cols-5" : "xl:grid-cols-6"
			)}
		>
			{facts ? (
				<>
					<StatTile
						label={
							facts.forSale === 1 ? t("item for sale") : t("items for sale")
						}
						value={<Num value={facts.forSale} />}
					/>
					<StatTile
						label={t("sold in the last 24 hours")}
						value={<Num value={facts.sold24h} />}
					/>
					<StatTile
						label={
							facts.openOrders === 1
								? t("open buy order")
								: t("open buy orders")
						}
						value={<Num value={facts.openOrders} />}
					/>
				</>
			) : null}
			{limited === null ? null : (
				<StatTile
					label={
						limited === 1 ? t("limited offer live") : t("limited offers live")
					}
					value={<Num value={limited} />}
				/>
			)}
			{count ? (
				<>
					<StatTile
						label={t("items in existence")}
						value={<Num value={count.total} />}
					/>
					<StatTile
						label={t("latest item number")}
						value={`#${formatNumberFull(count.latestId)}`}
					/>
				</>
			) : null}
		</StatGrid>
	);
}
/**
 * Top of the market page, under its sections (market-tabs.tsx): the page
 * title and, from a tablet up, the two things a player can start here (on a
 * phone those live in the bar that stays on screen, market-browser.tsx),
 * then the search and the live facts as number tiles. On the loading screen
 * the title already stands above it (market-title.tsx).
 */
export function MarketHeader({
	q,
	onSearch,
	facts,
	limited,
	signedIn,
	onSell,
	onCreateBox,
}: {
	q: string;
	onSearch: (q: string) => void;
	facts: MarketPulse["facts"] | null;
	/** Limited offers on sale in the Supply Store; null: not known. */
	limited: number | null;
	signedIn: boolean;
	onSell: () => void;
	onCreateBox: () => void;
}) {
	const t = useT();
	const sample = useIsSample();
	return (
		<div className="space-y-4">
			{sample ? null : (
				<MarketTitle
					actions={
						<div className="hidden items-center gap-2 md:flex">
							{signedIn ? (
								<>
									<Button onClick={onCreateBox} variant="outline">
										<PlusIcon data-icon="inline-start" />
										{t("Create a bundle")}
									</Button>
									<Button onClick={onSell}>
										<TagIcon data-icon="inline-start" />
										{t("Sell an item")}
									</Button>
								</>
							) : (
								<SteamSignInButton
									label={t("Sign in to buy and sell")}
									size="default"
								/>
							)}
						</div>
					}
					className="pb-0"
				/>
			)}
			<search className="flex">
				<ListSearchBox
					label={t("Search the Market")}
					max={BROWSE_SEARCH_MAX}
					onChange={onSearch}
					placeholder={t("Search by item name or quality")}
					remote
					value={q}
				/>
			</search>
			<Facts facts={facts} limited={limited} />
		</div>
	);
}
