"use client";

// /admin/commerce/auctions: put up an item for Titan, and every auction of
// Titan so far with its state, its bids and who won (#244).
import type {
	CreateHouseAuctionBody,
	StaffAuction,
	StaffAuctionList,
} from "@hype/contracts/auctions";
import { plainText } from "@hype/contracts/colour-codes";
import { shownCopyName } from "@hype/contracts/shiny";
import {
	Table,
	TableBody,
	TableCell,
	TableHead,
	TableHeader,
	TableRow,
} from "@hype/ui/components/table";
import { useQuery } from "@tanstack/react-query";
import { GavelIcon } from "lucide-react";
import Link from "next/link";
import { useState } from "react";

import { StaffTime } from "@/components/admin/kit/staff-time";
import { StatusPill } from "@/components/admin/kit/status-pill";
import { EmptyState, Panel, PanelTitle } from "@/components/admin/kit/surface";
import { ConfirmButton } from "@/components/core/confirm-button";
import { Credits } from "@/components/core/num";
import { QualityTag } from "@/components/items/item-image";
import { ItemTile } from "@/components/items/item-tile";
import { useNow } from "@/components/market/auctions/use-now";
import { auctionHref } from "@/components/market/auctions/views";
import {
	MARKET_KEY,
	useMarketAction,
} from "@/components/market/use-market-action";
import { UserChip } from "@/components/market/user-chip";
import { ColouredText } from "@/components/name-tags/coloured-text";
import {
	firstLoadError,
	QueryState,
	SkeletonList,
} from "@/components/site/query-state";
import { api } from "@/lib/api-client";
import { countLabel } from "@/lib/format";

import { houseAuctionState } from "./house-auction-draft";
import { HouseAuctionForm } from "./house-auction-form";

const API = "/api/admin/auctions";

export function HouseAuctions() {
	// Counts the auctions put up here: each one mounts an empty form.
	const [created, setCreated] = useState(0);
	const query = useQuery({
		queryFn: () => api.get<StaffAuctionList>(API),
		queryKey: [...MARKET_KEY, "house-auctions"],
	});
	const create = useMarketAction(
		(body: CreateHouseAuctionBody, attempt) =>
			api.post<StaffAuction>(API, body, attempt),
		{
			onSuccess: () => setCreated((n) => n + 1),
			success: (auction) =>
				`${plainText(shownCopyName(auction.item))} is up for auction.`,
		}
	);
	const list = query.data;
	return (
		<div className="space-y-5">
			<Panel className="space-y-4">
				<PanelTitle title="New auction" />
				<HouseAuctionForm
					busy={create.isPending}
					key={created}
					onCreate={(body) => create.mutate(body)}
				/>
			</Panel>
			<QueryState
				empty={<EmptyState icon={GavelIcon} title="No Titan auctions yet" />}
				error={firstLoadError(query)}
				isEmpty={list?.auctions.length === 0}
				loading={query.isPending}
				onRetry={query.refetch}
				skeleton={
					<div className="space-y-2">
						<SkeletonList className="h-16 rounded-xl" count={3} />
					</div>
				}
			>
				{list ? <AuctionTable list={list} /> : null}
			</QueryState>
		</div>
	);
}

function AuctionTable({ list }: { list: StaffAuctionList }) {
	const now = useNow(Date.parse(list.now));
	const cancel = useMarketAction(
		(id: string, attempt) =>
			api.post<StaffAuction>(`${API}/${id}/cancel`, {}, attempt),
		{ success: () => "Auction cancelled." }
	);
	return (
		<Panel flush>
			<Table aria-label="Titan auctions">
				<TableHeader>
					<TableRow>
						<TableHead>Item</TableHead>
						<TableHead>State</TableHead>
						<TableHead className="text-right">Bid</TableHead>
						<TableHead>Starts</TableHead>
						<TableHead>Ends</TableHead>
						<TableHead>Put up by</TableHead>
						<TableHead>Winner</TableHead>
						<TableHead>
							<span className="sr-only">Cancel</span>
						</TableHead>
					</TableRow>
				</TableHeader>
				<TableBody>
					{list.auctions.map((auction) => (
						<AuctionRow
							auction={auction}
							cancelling={cancel.isPending && cancel.variables === auction.id}
							key={auction.id}
							now={now}
							onCancel={() => cancel.mutate(auction.id)}
						/>
					))}
				</TableBody>
			</Table>
		</Panel>
	);
}

function AuctionRow({
	auction,
	cancelling,
	now,
	onCancel,
}: {
	auction: StaffAuction;
	cancelling: boolean;
	now: number;
	onCancel: () => void;
}) {
	const { label, tone } = houseAuctionState(auction, now);
	const name = shownCopyName(auction.item);
	const canCancel =
		auction.status === "active" && Date.parse(auction.endsAt) > now;
	return (
		<TableRow>
			<TableCell>
				<Link
					className="flex min-w-48 items-center gap-2.5 hover:underline"
					href={auctionHref(auction.id)}
				>
					<ItemTile item={auction.item} size={40} tooltip={false} />
					<span>
						<span className="block font-medium">
							<ColouredText text={name} />
						</span>
						<QualityTag quality={auction.item.quality} />
					</span>
				</Link>
			</TableCell>
			<TableCell>
				<StatusPill tone={tone}>{label}</StatusPill>
			</TableCell>
			<TableCell className="text-right tabular-nums">
				<Credits cents={auction.currentBid ?? auction.startPrice} />
				<span className="block text-muted-foreground text-xs">
					{auction.bidCount === 0
						? "Starting bid"
						: countLabel(auction.bidCount, "bid")}
				</span>
			</TableCell>
			<TableCell>
				<StaffTime date={auction.startedAt} />
			</TableCell>
			<TableCell>
				<StaffTime date={auction.endsAt} />
			</TableCell>
			<TableCell>
				<UserChip user={auction.createdBy} />
			</TableCell>
			<TableCell>
				{auction.winner ? (
					<UserChip user={auction.winner} />
				) : (
					<span className="text-muted-foreground">None</span>
				)}
			</TableCell>
			<TableCell className="text-right">
				{canCancel ? (
					<ConfirmButton
						busy={cancelling}
						confirmLabel="Cancel auction"
						description={
							auction.bidCount === 0
								? "Nobody has bid yet. Nobody gets the item."
								: "The highest bid goes back to its bidder at once. Nobody gets the item."
						}
						destructive
						onConfirm={onCancel}
						title={`Cancel the auction of ${plainText(name)}?`}
					>
						Cancel
					</ConfirmButton>
				) : null}
			</TableCell>
		</TableRow>
	);
}
