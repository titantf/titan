"use client";

import type { PageResult } from "@hype/contracts/pagination";
import type {
	SupplyAdminOffer,
	SupplyOfferState,
	SupplyRotation,
} from "@hype/contracts/supply";
import { Button } from "@hype/ui/components/button";
import { Skeleton } from "@hype/ui/components/skeleton";
import {
	TableBody,
	TableHead,
	TableHeader,
	TableRow,
} from "@hype/ui/components/table";
import {
	useInfiniteQuery,
	useMutation,
	useQueryClient,
} from "@tanstack/react-query";
import { PackageIcon } from "lucide-react";
import { type ReactNode, useState } from "react";
import { StackCell, StackTable } from "@/components/admin/kit/stack-table";
import { EmptyState } from "@/components/admin/kit/surface";
import { toastError } from "@/components/commerce/use-api-error";
import { CurrencyAmount } from "@/components/core/currency-amount";
import { Num } from "@/components/core/num";
import { ReasonDialog } from "@/components/core/reason-dialog";
import {
	InfiniteEnd,
	nextPageParam,
	uniqueItems,
} from "@/components/site/infinite-list";
import { QueryError } from "@/components/site/query-state";
import { api } from "@/lib/api-client";
import { formatNumber } from "@/lib/format";
import { toast } from "@/lib/toast";
import { formatViewerDateTime } from "@/lib/utc";

import { hoursLabel, linesLabel } from "../format";
import { OfferForm } from "./offer-form";
import { RestockDialog } from "./restock-dialog";
import { offersQuery } from "./supply-filters";
import { OfferFilters, useOffersView } from "./supply-list-filters";

const OFFERS_KEY = ["commerce", "supply", "admin", "offers"] as const;

const STATE_LABEL: Record<SupplyOfferState, string> = {
	ended: "Ended",
	live: "Live",
	scheduled: "Scheduled",
	sold_out: "Sold out",
};
/** Offers the daily rotation put up, told apart from staff offers. */
const ROTATION_LABEL: Record<SupplyRotation, string> = {
	deal: "Daily deal",
	drop: "Daily drop",
};

/** "2 per player. " or "2 per player a day. " (empty without a limit). */
const limitText = (offer: SupplyAdminOffer): string => {
	if (!offer.perPlayerLimit) {
		return "";
	}
	return offer.limitPeriod === "day"
		? `${offer.perPlayerLimit} per player a day. `
		: `${offer.perPlayerLimit} per player. `;
};

const STATE_TONE: Record<SupplyOfferState, string> = {
	ended: "bg-tint text-muted-foreground",
	live: "bg-success/15 text-success",
	scheduled: "bg-brand/15 text-brand-text",
	sold_out: "bg-warning/15 text-warning",
};

function OfferActions({
	offer,
	isRoot,
	onEdit,
	onRestock,
	onEnd,
	onBuyers,
	busy,
}: {
	offer: SupplyAdminOffer;
	isRoot: boolean;
	onEdit: () => void;
	onRestock: () => void;
	onEnd: (reason: string) => unknown;
	onBuyers: () => void;
	busy: boolean;
}) {
	// Offers of gift cards, Titan+ passes or EXP packs: root edits and restocks.
	const mayChange = isRoot || !offer.valueItems;
	return (
		<div className="flex flex-wrap items-center gap-1.5">
			{mayChange ? (
				<Button
					aria-label={`Edit ${offer.title}`}
					onClick={onEdit}
					size="sm"
					variant="outline"
				>
					Edit
				</Button>
			) : (
				<span className="text-muted-foreground text-xs">
					Root edits this offer
				</span>
			)}
			<Button
				aria-label={`Buyers of ${offer.title}`}
				onClick={onBuyers}
				size="sm"
				variant="outline"
			>
				Buyers
			</Button>
			{mayChange && offer.stock ? (
				<Button
					aria-label={`Restock ${offer.title}`}
					onClick={onRestock}
					size="sm"
					variant="outline"
				>
					Restock
				</Button>
			) : null}
			{offer.state === "ended" ? null : (
				<ReasonDialog
					confirmLabel="End sale"
					description="Sales stop now. Orders already placed are still delivered. This cannot be undone: make a new offer to sell again."
					destructive
					onConfirm={onEnd}
					title={`End ${offer.title} now?`}
					trigger={
						<Button
							aria-label={`End now: ${offer.title}`}
							busy={busy}
							size="sm"
							variant="destructive"
						/>
					}
				>
					End now
				</ReasonDialog>
			)}
		</div>
	);
}

function OfferRow({
	offer,
	actions,
}: {
	offer: SupplyAdminOffer;
	actions: ReactNode;
}) {
	return (
		<TableRow>
			<StackCell className="max-w-64 whitespace-normal" lead>
				<p className="flex flex-wrap items-center gap-x-2 gap-y-1 font-medium">
					<span className="min-w-0">{offer.title}</span>
					{offer.rotation ? (
						<span className="rounded-full bg-brand/15 px-2 py-0.5 text-brand-text text-xs">
							{ROTATION_LABEL[offer.rotation]}
						</span>
					) : null}
				</p>
				<p className="text-muted-foreground text-xs">
					{linesLabel(offer.items)}
				</p>
				<p className="text-muted-foreground text-xs">
					{offer.exclusive ? "Only here. " : ""}
					{limitText(offer)}
					{offer.valueItems ? "Holds value items." : ""}
				</p>
			</StackCell>
			<StackCell className="text-right tabular-nums" label="Price">
				<CurrencyAmount amount={offer.price} currency={offer.currency} />
			</StackCell>
			<StackCell className="tabular-nums" label="Stock">
				{offer.stock
					? `${formatNumber(offer.stock.remaining)} of ${formatNumber(offer.stock.total)} left`
					: "Unlimited"}
				<p className="text-muted-foreground text-xs">
					<Num value={offer.sold} /> ordered
				</p>
			</StackCell>
			<StackCell
				className="whitespace-normal text-xs tabular-nums"
				label="On sale"
			>
				<p>{formatViewerDateTime(offer.startsAt)}</p>
				<p className="text-muted-foreground">
					{offer.endsAt ? `to ${formatViewerDateTime(offer.endsAt)}` : "No end"}
				</p>
			</StackCell>
			<StackCell label="Delivery">{hoursLabel(offer.deliveryHours)}</StackCell>
			<StackCell label="State">
				<span
					className={`rounded-full px-2 py-0.5 font-medium text-xs ${STATE_TONE[offer.state]}`}
				>
					{STATE_LABEL[offer.state]}
				</span>
			</StackCell>
			<StackCell>{actions}</StackCell>
		</TableRow>
	);
}

/** Staff table of supply offers: create, edit, end now, restock, buyers. */
export function OffersTable({
	isRoot,
	onBuyers,
}: {
	isRoot: boolean;
	/** Open the order queue on the orders of this offer. */
	onBuyers: (offer: SupplyAdminOffer) => void;
}) {
	const queryClient = useQueryClient();
	const { set, view } = useOffersView();
	const [editing, setEditing] = useState<SupplyAdminOffer | "new" | null>(null);
	const [restocking, setRestocking] = useState<SupplyAdminOffer | null>(null);
	const query = offersQuery(view, 1);
	const offers = useInfiniteQuery({
		getNextPageParam: (last: PageResult<SupplyAdminOffer>) =>
			nextPageParam(last),
		initialPageParam: 1,
		queryFn: ({ pageParam }) =>
			api.get<PageResult<SupplyAdminOffer>>(
				"/api/commerce/admin/supply/offers",
				{ ...query, page: pageParam }
			),
		queryKey: [...OFFERS_KEY, query],
	});
	const filtered = Boolean(query.q || query.state);
	const reload = () =>
		queryClient.invalidateQueries({ queryKey: ["commerce", "supply"] });
	const end = useMutation({
		mutationFn: ({ id, reason }: { id: string; reason: string }) =>
			api.post<SupplyAdminOffer>(
				`/api/commerce/admin/supply/offers/${id}/end`,
				{ reason }
			),
		onError: (error) => toastError(error),
		onSuccess: (saved) => {
			toast.success(`${saved.title} ended`);
			reload();
		},
	});
	const { data } = offers;
	const rows = uniqueItems(data?.pages, (row) => row.id);
	return (
		<div className="space-y-4">
			<OfferFilters
				action={<Button onClick={() => setEditing("new")}>New offer</Button>}
				onChange={set}
				view={view}
			/>
			{offers.isPending ? (
				<Skeleton className="h-64 w-full rounded-xl" />
			) : null}
			{offers.error && !data ? (
				<QueryError
					error={offers.error}
					onRetry={() => offers.refetch()}
					title="Couldn't load the offers"
				/>
			) : null}
			{data && rows.length === 0 ? (
				<EmptyState
					hint={
						filtered
							? "Try another title or state."
							: "Create the first one with New offer."
					}
					icon={PackageIcon}
					title={filtered ? "No offer matches" : "No supply offers yet"}
				/>
			) : null}
			{rows.length > 0 ? (
				<div className="rounded-xl bg-card p-2">
					<StackTable aria-label="Supply offers" stack="xl">
						<TableHeader>
							<TableRow>
								<TableHead>Offer</TableHead>
								<TableHead className="text-right">Price</TableHead>
								<TableHead>Stock</TableHead>
								<TableHead>On sale</TableHead>
								<TableHead>Delivery</TableHead>
								<TableHead>State</TableHead>
								<TableHead>Actions</TableHead>
							</TableRow>
						</TableHeader>
						<TableBody>
							{rows.map((offer) => (
								<OfferRow
									actions={
										<OfferActions
											busy={end.isPending}
											isRoot={isRoot}
											offer={offer}
											onBuyers={() => onBuyers(offer)}
											onEdit={() => setEditing(offer)}
											onEnd={(reason) =>
												end.mutateAsync({ id: offer.id, reason })
											}
											onRestock={() => setRestocking(offer)}
										/>
									}
									key={offer.id}
									offer={offer}
								/>
							))}
						</TableBody>
					</StackTable>
				</div>
			) : null}
			<InfiniteEnd
				count={rows.length}
				noun="offers"
				query={offers}
				skeletonClassName="h-16 rounded-lg"
			/>
			{editing ? (
				<OfferForm
					isRoot={isRoot}
					key={editing === "new" ? "new" : editing.id}
					offer={editing === "new" ? null : editing}
					onClose={() => setEditing(null)}
					onSaved={reload}
				/>
			) : null}
			{restocking ? (
				<RestockDialog
					key={restocking.id}
					offer={restocking}
					onClose={() => setRestocking(null)}
					onDone={reload}
				/>
			) : null}
		</div>
	);
}
