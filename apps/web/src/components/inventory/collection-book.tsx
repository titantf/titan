"use client";

import { plainText } from "@hype/contracts/colour-codes";
import { Alert, AlertDescription } from "@hype/ui/components/alert";
import { Button } from "@hype/ui/components/button";
import {
	Collapsible,
	CollapsibleContent,
	CollapsibleTrigger,
} from "@hype/ui/components/collapsible";
import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogHeader,
	DialogTitle,
} from "@hype/ui/components/dialog";
import {
	Empty,
	EmptyDescription,
	EmptyHeader,
	EmptyMedia,
	EmptyTitle,
} from "@hype/ui/components/empty";
import { Skeleton } from "@hype/ui/components/skeleton";
import {
	Tooltip,
	TooltipContent,
	TooltipTrigger,
} from "@hype/ui/components/tooltip";
import { cn } from "@hype/ui/lib/utils";
import { useMutation, useQuery } from "@tanstack/react-query";
import {
	BookOpenIcon,
	CheckIcon,
	ChevronDownIcon,
	LibraryBigIcon,
	LockIcon,
	StarIcon,
	TriangleAlertIcon,
} from "lucide-react";
import type { Route } from "next";
import Link from "next/link";
import { useState } from "react";
import { Num } from "@/components/core/num";
import { CollectorPanel } from "@/components/progression/collector-panel";
import { PageHeader } from "@/components/site/page-header";
import { QueryError, QueryState } from "@/components/site/query-state";
import { ApiError, api } from "@/lib/api-client";
import { formatNumber } from "@/lib/format";
import { toast } from "@/lib/toast";
import {
	completionPercent,
	formatPercent,
	percentTone,
	visibleSections,
} from "./constants";
import { INVENTORY_KEY, toastError, useInvalidateInventory } from "./hooks";

import { ItemGrid, ItemGridSkeleton, ItemTile } from "./item-tile";
import type {
	CollectionItem,
	CollectionResponse,
	CollectionSection,
	InventoryRow,
} from "./types";

/** collection.php + load_collection.php */
export function CollectionBook({
	user,
	view,
}: {
	user: string;
	view: "book" | "checklist";
}) {
	const [slotting, setSlotting] = useState<CollectionItem | null>(null);
	const query = useQuery({
		queryFn: () =>
			api.get<CollectionResponse>(
				`/api/inventory/collection/${encodeURIComponent(user)}`,
				{ view }
			),
		queryKey: [...INVENTORY_KEY, "collection", user, view],
	});

	const error = query.error instanceof ApiError ? query.error : null;
	if (query.error && !(error?.status === 403 || error?.status === 404)) {
		return (
			<QueryError
				error={query.error}
				onRetry={() => query.refetch()}
				title="Couldn't load this collection"
			/>
		);
	}
	if (error) {
		return (
			<Empty className="border border-dashed">
				<EmptyHeader>
					<EmptyMedia variant="icon">
						{error.status === 403 ? <LockIcon /> : <BookOpenIcon />}
					</EmptyMedia>
					<EmptyTitle>
						{error.status === 403 ? "Private inventory" : "Not found"}
					</EmptyTitle>
					<EmptyDescription>{error.message}</EmptyDescription>
				</EmptyHeader>
			</Empty>
		);
	}
	const { data } = query;
	if (!data) {
		return (
			<div className="space-y-3">
				<Skeleton className="h-8 w-72" />
				<ItemGridSkeleton count={30} />
			</div>
		);
	}

	const base =
		user === "me" ? "/collection" : `/collection/${data.owner.steamId}`;
	const canSlot = data.owner.isOwner && view === "book";
	const percent = data.total > 0 ? data.percent : null;
	const sections = visibleSections(data.sections);

	return (
		<div className="space-y-3">
			<PageHeader
				actions={
					<div className="flex flex-wrap gap-2">
						<Button
							nativeButton={false}
							render={
								<Link
									href={
										(view === "book" ? `${base}?view=checklist` : base) as Route
									}
								/>
							}
							size="sm"
							variant="outline"
						>
							{view === "book" ? <CheckIcon /> : <BookOpenIcon />}
							{view === "book" ? "Checklist" : "Collection Book"}
						</Button>
						{/* Every item, owned or not, with how to get it (#1078). */}
						<Button
							nativeButton={false}
							render={<Link href="/items" />}
							size="sm"
							variant="ghost"
						>
							<LibraryBigIcon />
							Item Catalog
						</Button>
					</div>
				}
				description={
					view === "book"
						? "Items permanently slotted into the collection book."
						: "Items owned right now, whether slotted or not."
				}
				title={
					<>
						{data.owner.name}'s{" "}
						{view === "book" ? "Collection Book" : "Checklist"}{" "}
						<span className={cn("font-mono", percentTone(percent))}>
							({formatPercent(percent)})
						</span>
					</>
				}
			/>
			{canSlot ? (
				<Alert>
					<TriangleAlertIcon />
					<AlertDescription>
						Click a missing item to slot it in from your inventory. Items marked
						with ! are in your backpack. Slotting permanently removes the item
						from your inventory and awards XP.
					</AlertDescription>
				</Alert>
			) : null}
			<CollectorPanel
				kind="items"
				sets={sections.map((s) => ({ owned: s.count, total: s.total }))}
			/>
			<p className="text-muted-foreground text-xs">
				<Num value={data.count} /> / <Num value={data.total} /> items
			</p>
			{sections.map((section) => (
				<SectionPanel
					canSlot={canSlot}
					key={section.key}
					onSlot={setSlotting}
					section={section}
				/>
			))}
			<SlotDialog item={slotting} onClose={() => setSlotting(null)} />
		</div>
	);
}

function SectionPanel({
	section,
	canSlot,
	onSlot,
}: {
	section: CollectionSection;
	canSlot: boolean;
	onSlot: (item: CollectionItem) => void;
}) {
	const percent = completionPercent(section.count, section.total);
	return (
		<Collapsible className="rounded-lg bg-tint">
			<CollapsibleTrigger className="group flex w-full items-center gap-3 px-3 py-2.5 text-left hover:bg-muted/50">
				<div className="min-w-0 flex-1">
					<div className="flex items-center gap-2 font-medium text-sm">
						{section.title}
						{section.note ? (
							<Tooltip>
								<TooltipTrigger
									render={<span className="inline-flex text-warning" />}
								>
									<StarIcon className="size-3.5 fill-current" />
								</TooltipTrigger>
								<TooltipContent className="max-w-64">
									{section.note}
								</TooltipContent>
							</Tooltip>
						) : null}
					</div>
					{section.subtitle ? (
						<div className="text-muted-foreground text-xs">
							{section.subtitle}
						</div>
					) : null}
				</div>
				<span className="font-mono text-muted-foreground text-xs tabular-nums">
					{section.count}/{section.total}
				</span>
				<Tooltip>
					<TooltipTrigger
						render={
							<span
								className={cn(
									"w-16 text-right font-mono text-xs tabular-nums",
									percentTone(percent)
								)}
							/>
						}
					>
						{formatPercent(percent)}
					</TooltipTrigger>
					<TooltipContent>
						{section.total - section.count} Remaining
					</TooltipContent>
				</Tooltip>
				<ChevronDownIcon className="size-4 text-muted-foreground transition group-data-panel-open:rotate-180" />
			</CollapsibleTrigger>
			<CollapsibleContent className="border-t p-3">
				<ItemGrid>
					{section.items.map((item) => (
						<ItemTile
							badge={
								item.available ? (
									<span className="absolute top-0.5 right-0.5 flex size-4 items-center justify-center rounded-full bg-warning font-bold text-[10px] text-black">
										!
									</span>
								) : null
							}
							item={item}
							key={item.itemId}
							missing={!item.owned}
							onClick={canSlot && !item.owned ? () => onSlot(item) : undefined}
							size="sm"
						/>
					))}
				</ItemGrid>
			</CollapsibleContent>
		</Collapsible>
	);
}

/** load_available_items_for_collection.php + slot_item.php */
function SlotDialog({
	item,
	onClose,
}: {
	item: CollectionItem | null;
	onClose: () => void;
}) {
	const invalidate = useInvalidateInventory();
	const copies = useQuery({
		enabled: Boolean(item),
		queryFn: () =>
			api.get<{ items: InventoryRow[] }>(
				`/api/inventory/collection/available/${item?.itemId}`
			),
		queryKey: [...INVENTORY_KEY, "collection-available", item?.itemId],
	});
	const slot = useMutation({
		mutationFn: (id: string) =>
			api.post<{ reward: number }>(`/api/inventory/items/${id}/slot`),
		onError: toastError,
		onSuccess: async (res) => {
			toast.success(
				`${item?.quality} ${plainText(item?.name)} was slotted into your collection book${
					res.reward ? ` (+${formatNumber(res.reward)} XP)` : ""
				}.`
			);
			await invalidate();
			onClose();
		},
	});

	return (
		<Dialog
			onOpenChange={(open) => (open ? null : onClose())}
			open={Boolean(item)}
		>
			<DialogContent className="sm:max-w-lg">
				<DialogHeader>
					<DialogTitle>Select item to slot</DialogTitle>
					<DialogDescription className="text-destructive">
						The selected item will be permanently removed from your backpack and
						added to your collection book.
					</DialogDescription>
				</DialogHeader>
				<QueryState
					empty={
						<p className="text-muted-foreground text-sm">
							You do not have any items of this type to slot in.
						</p>
					}
					error={copies.error}
					errorTitle="Couldn't load your copies"
					isEmpty={!copies.data?.items.length}
					loading={copies.isPending}
					onRetry={() => copies.refetch()}
					skeleton={<ItemGridSkeleton count={4} />}
				>
					<ItemGrid>
						{copies.data?.items.map((row) => (
							<ItemTile
								disabled={slot.isPending}
								favourite={row.favourite}
								item={row}
								key={row.id}
								onClick={() => slot.mutate(row.id)}
							/>
						))}
					</ItemGrid>
				</QueryState>
			</DialogContent>
		</Dialog>
	);
}
