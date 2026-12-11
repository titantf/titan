"use client";

import { ITEM_QUALITIES } from "@hype/contracts/items";
import {
	Empty,
	EmptyDescription,
	EmptyHeader,
	EmptyMedia,
	EmptyTitle,
} from "@hype/ui/components/empty";
import { Input } from "@hype/ui/components/input";
import { NativeSelect } from "@hype/ui/components/native-select";
import { ToggleGroup, ToggleGroupItem } from "@hype/ui/components/toggle-group";
import { GavelIcon } from "lucide-react";
import type { Route } from "next";
import { useMemo, useState } from "react";

import { countLabel } from "@/lib/format";

import { AuctionCard } from "./auction-card";
import type { AuctionFilter, AuctionSort } from "./auction-list";
import { AUCTION_FILTERS, AUCTION_SORTS, browseAuctions } from "./auction-list";
import type { Auction } from "./types";

/** Cards in the first grid row at the widest breakpoint. */
const FIRST_ROW = 5;

/**
 * Every running auction, the ones that end soonest first. Search by name,
 * narrow to ending soon, no bids or buyout, pick a quality and an order.
 */
export function AuctionBrowser({
	auctions,
	now,
	hrefOf,
}: {
	auctions: Auction[];
	now: number;
	hrefOf: (auction: Auction) => Route;
}) {
	const [search, setSearch] = useState("");
	const [filter, setFilter] = useState<AuctionFilter>("all");
	const [quality, setQuality] = useState("");
	const [sort, setSort] = useState<AuctionSort>("ending");
	const shown = useMemo(
		() => browseAuctions(auctions, { filter, quality, search, sort }, now),
		[auctions, filter, quality, search, sort, now]
	);
	const narrowed = search !== "" || filter !== "all" || quality !== "";

	return (
		<div className="space-y-3">
			<div className="flex flex-wrap items-center gap-2">
				<Input
					aria-label="Search auctions"
					className="w-full sm:max-w-56"
					onChange={(e) => setSearch(e.target.value)}
					placeholder="Search auctions…"
					value={search}
				/>
				<ToggleGroup
					aria-label="Show"
					onValueChange={(value) => {
						if (value[0]) {
							setFilter(value[0] as AuctionFilter);
						}
					}}
					size="sm"
					value={[filter]}
					variant="outline"
				>
					{AUCTION_FILTERS.map((f) => (
						<ToggleGroupItem
							className="aria-pressed:bg-brand aria-pressed:text-brand-foreground aria-pressed:hover:bg-brand"
							key={f.value}
							value={f.value}
						>
							{f.label}
						</ToggleGroupItem>
					))}
				</ToggleGroup>
				<div className="flex gap-2 max-sm:w-full sm:ml-auto">
					<div className="max-sm:flex-1">
						<NativeSelect
							aria-label="Quality"
							onChange={(e) => setQuality(e.target.value)}
							value={quality}
						>
							<option value="">Every quality</option>
							{ITEM_QUALITIES.map((q) => (
								<option key={q} value={q}>
									{q}
								</option>
							))}
						</NativeSelect>
					</div>
					<div className="max-sm:flex-1">
						<NativeSelect
							aria-label="Sort by"
							onChange={(e) => setSort(e.target.value as AuctionSort)}
							value={sort}
						>
							{AUCTION_SORTS.map((s) => (
								<option key={s.value} value={s.value}>
									{s.label}
								</option>
							))}
						</NativeSelect>
					</div>
				</div>
			</div>
			<p
				aria-live="polite"
				className="text-muted-foreground text-xs"
				role="status"
			>
				{countLabel(shown.length, "auction")}
				{narrowed ? " match" : " running"}
			</p>
			{shown.length === 0 ? (
				<Empty className="bg-card">
					<EmptyHeader>
						<EmptyMedia variant="icon">
							<GavelIcon />
						</EmptyMedia>
						<EmptyTitle>No auctions found.</EmptyTitle>
						<EmptyDescription>
							{narrowed
								? "No running auction matches. Clear the search or the filters."
								: "Nothing is up for auction right now. Start one from your inventory."}
						</EmptyDescription>
					</EmptyHeader>
				</Empty>
			) : (
				<div className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5">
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
