"use client";

import { msUntilStart } from "@hype/contracts/auction-rules";
import { ITEM_QUALITIES, qualityColor } from "@hype/contracts/items";
import {
	Empty,
	EmptyDescription,
	EmptyHeader,
	EmptyMedia,
	EmptyTitle,
} from "@hype/ui/components/empty";
import { ListReset } from "@hype/ui/components/list-reset";
import { useListMemory } from "@hype/ui/hooks/use-list-memory";
import { GavelIcon } from "lucide-react";
import type { Route } from "next";
import { useMemo, useState } from "react";

import { ListBar, ListLine } from "@/components/items/picker/list-bar";
import { sortList } from "@/components/items/picker/list-sort";
import { countLabel } from "@/lib/format";

import { AuctionCard } from "./auction-card";
import {
	AUCTION_FILTERS,
	AUCTION_LIST,
	AUCTION_SORTS,
	type AuctionFilter,
	type AuctionSort,
	browseAuctions,
} from "./auction-list";
import type { Auction } from "./types";

/** Cards in the first grid row at the widest breakpoint. */
const FIRST_ROW = 5;

const SORTS = sortList(AUCTION_SORTS);
const SHOW_NAMES: Readonly<Record<string, string>> = Object.fromEntries(
	AUCTION_FILTERS.map(({ label, value }) => [value, label])
);
const SHOWS = AUCTION_FILTERS.filter(({ value }) => value !== "all");
const QUALITIES = ITEM_QUALITIES.map((value) => ({ value }));

/**
 * Every running auction, the ones that end soonest first, then the Titan
 * auctions that have not started, under the shared
 * bar (#1771): search by name, narrow to ending soon, no bids or buyout, pick
 * a rarity and an order.
 */
export function AuctionBrowser({
	auctions,
	now,
	playerAuctions,
	hrefOf,
}: {
	auctions: Auction[];
	now: number;
	/** Players may put items up themselves. */
	playerAuctions: boolean;
	hrefOf: (auction: Auction) => Route;
}) {
	const memory = useListMemory(AUCTION_LIST);
	const [search, setSearch] = useState("");
	const { quality, show: filter, sort } = memory.values;
	const shown = useMemo(
		() => browseAuctions(auctions, { filter, quality, search, sort }, now),
		[auctions, filter, quality, search, sort, now]
	);
	const upcoming = shown.filter((a) => msUntilStart(a, now) > 0).length;
	const running = `${countLabel(shown.length - upcoming, "auction")} running`;
	const narrowed = search !== "" || filter !== "all" || quality !== "";

	return (
		<div className="space-y-3" {...memory.pending}>
			<ListBar
				filters={[
					{
						anyLabel: "All auctions",
						display: (value) => SHOW_NAMES[value] ?? value,
						facets: SHOWS,
						label: "Show",
						onChange: (value) =>
							memory.set({ show: (value || "all") as AuctionFilter }),
						value: filter === "all" ? "" : filter,
					},
					{
						anyLabel: "All rarities",
						colorOf: qualityColor,
						facets: QUALITIES,
						label: "Rarity",
						onChange: (value) => memory.set({ quality: value }),
						value: quality,
					},
				]}
				noun="auctions"
				onClear={() => memory.set({ quality: "", show: "all" })}
				search={{
					label: "Search auctions",
					onChange: setSearch,
					placeholder: "Search auctions",
					value: search,
				}}
				shown={shown.length}
				sort={{
					...SORTS,
					onChange: (value) => memory.set({ sort: value as AuctionSort }),
					value: sort,
				}}
			/>
			<ListLine
				action={<ListReset changed={memory.changed} onReset={memory.reset} />}
				status={
					narrowed
						? `${countLabel(shown.length, "auction")} match`
						: `${running}${upcoming > 0 ? `, ${upcoming} not started yet` : ""}`
				}
			/>
			{shown.length === 0 ? (
				<Empty className="bg-card">
					<EmptyHeader>
						<EmptyMedia variant="icon">
							<GavelIcon />
						</EmptyMedia>
						<EmptyTitle>No auctions found.</EmptyTitle>
						<EmptyDescription>
							{narrowed
								? "No auction matches. Clear the search or the filters."
								: `Nothing is up for auction right now.${playerAuctions ? " Start one from your inventory." : ""}`}
						</EmptyDescription>
					</EmptyHeader>
				</Empty>
			) : (
				<div className="grid grid-cols-2 gap-3 max-[19rem]:grid-cols-1 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5">
					{shown.map((auction, index) => (
						<AuctionCard
							auction={auction}
							href={hrefOf(auction)}
							key={auction.id}
							now={now}
							priority={index < FIRST_ROW}
						/>
					))}
				</div>
			)}
		</div>
	);
}
