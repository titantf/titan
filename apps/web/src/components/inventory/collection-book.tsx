"use client";

import { ART_PATH } from "@hype/contracts/art-pieces";
import { Alert, AlertDescription } from "@hype/ui/components/alert";
import { Button } from "@hype/ui/components/button";
import {
	Empty,
	EmptyDescription,
	EmptyHeader,
	EmptyMedia,
	EmptyTitle,
} from "@hype/ui/components/empty";
import { Skeleton } from "@hype/ui/components/skeleton";
import { cn } from "@hype/ui/lib/utils";
import { useQuery } from "@tanstack/react-query";
import {
	BookOpenIcon,
	BookUpIcon,
	CheckIcon,
	InfoIcon,
	LibraryBigIcon,
	LockIcon,
	PawPrintIcon,
	PuzzleIcon,
} from "lucide-react";
import type { Route } from "next";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useState } from "react";
import { Num } from "@/components/core/num";
import { ItemGridSkeleton } from "@/components/items/item-tile";
import { CollectorPanel } from "@/components/progression/collector-panel";
import { PageHeader } from "@/components/site/page-header";
import { QueryError } from "@/components/site/query-state";
import {
	type CollectionView,
	collectionHref,
	petBookHref,
} from "@/config/collection-views";
import { ApiError, api } from "@/lib/api-client";
import { AutoSlotButton } from "./auto-slot-button";
import { type AutoSlotOpening, AutoSlotWindow } from "./auto-slot-window";
import { BookSections } from "./book-sections";
import { formatPercent, percentTone, visibleSections } from "./constants";
import { INVENTORY_KEY } from "./hooks";
import { SlotDialog } from "./slot-dialog";
import { TakeOutDialog } from "./take-out-dialog";
import { canTakeOut } from "./take-out-model";
import { TakeOutWindow } from "./take-out-window";
import type { CollectionItem, CollectionResponse } from "./types";

/** Slotted of all, and why another player's copies are not told (#1666). */
function BookTotal({ data }: { data: CollectionResponse }) {
	const { name, isOwner, privateInventory } = data.owner;
	return (
		<p className="text-muted-foreground text-xs">
			<Num value={data.count} /> / <Num value={data.total} /> items
			{privateInventory && !isOwner
				? `. ${name}'s inventory is private, so how many they have is hidden.`
				: null}
		</p>
	);
}

/** The buttons of the page's header. */
function BookActions({
	href,
	mine,
	onAutoSlot,
	onTakeOut,
	petsHref,
	view,
}: {
	/** The other view of this book. */
	href: Route;
	/** The viewer's own book. */
	mine: boolean;
	/** Null when the viewer can't slot here. */
	onAutoSlot: (() => void) | null;
	/** Null when there is nothing the viewer can take out. */
	onTakeOut: (() => void) | null;
	/** The pet book of the same player (#2592). */
	petsHref: Route;
	view: CollectionView;
}) {
	return (
		<div className="flex flex-wrap gap-2">
			{onAutoSlot ? <AutoSlotButton onClick={onAutoSlot} /> : null}
			{onTakeOut ? (
				<Button onClick={onTakeOut} size="sm" variant="outline">
					<BookUpIcon />
					Take out
				</Button>
			) : null}
			<Button
				nativeButton={false}
				render={<Link href={href} />}
				size="sm"
				variant="outline"
			>
				{view === "book" ? <CheckIcon /> : <BookOpenIcon />}
				{view === "book" ? "Checklist" : "Collection Book"}
			</Button>
			<Button
				nativeButton={false}
				render={<Link href={petsHref} />}
				size="sm"
				variant="outline"
			>
				<PawPrintIcon />
				Pets
			</Button>
			{/* The jigsaws of the art pieces are the viewer's own (#301). */}
			{mine ? (
				<Button
					nativeButton={false}
					render={<Link href={ART_PATH as Route} />}
					size="sm"
					variant="outline"
				>
					<PuzzleIcon />
					Art
				</Button>
			) : null}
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
	);
}

/** A private inventory, or nobody by that name. */
export function NoBook({
	message,
	status,
}: {
	message: string;
	status: number;
}) {
	const hidden = status === 403;
	return (
		<Empty className="border border-dashed">
			<EmptyHeader>
				<EmptyMedia variant="icon">
					{hidden ? <LockIcon /> : <BookOpenIcon />}
				</EmptyMedia>
				<EmptyTitle>{hidden ? "Private inventory" : "Not found"}</EmptyTitle>
				<EmptyDescription>{message}</EmptyDescription>
			</EmptyHeader>
		</Empty>
	);
}

const NO_WEAPONS: CollectionItem[] = [];

/** collection.php + load_collection.php */
export function CollectionBook({
	user,
	view,
}: {
	user: string;
	view: CollectionView;
}) {
	// The item a link opens the book at (`?item=`, #1619).
	const wanted = useSearchParams().get("item");
	const [slotting, setSlotting] = useState<CollectionItem | null>(null);
	const [autoSlot, setAutoSlot] = useState<AutoSlotOpening | null>(null);
	const [takingOut, setTakingOut] = useState<CollectionItem | null>(null);
	const [takeOut, setTakeOut] = useState(false);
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
		return <NoBook message={error.message} status={error.status} />;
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

	const owner = user === "me" ? undefined : data.owner.steamId;
	const other = collectionHref(view === "book" ? "checklist" : "book", owner);
	const canSlot = data.owner.isOwner && view === "book";
	const percent = data.total > 0 ? data.percent : null;
	const sections = visibleSections(data.sections);

	return (
		<div className="space-y-3">
			<PageHeader
				actions={
					<BookActions
						href={other as Route}
						mine={data.owner.isOwner}
						onAutoSlot={canSlot ? () => setAutoSlot({ section: null }) : null}
						onTakeOut={
							canSlot && canTakeOut(sections) ? () => setTakeOut(true) : null
						}
						petsHref={petBookHref(owner) as Route}
						view={view}
					/>
				}
				description={
					view === "book"
						? "Items slotted into the collection book."
						: "Items in the backpack or in the collection book right now."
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
					<InfoIcon />
					<AlertDescription>
						Click a missing item to slot it in from your inventory. Items marked
						with ! are in your backpack, and Auto slot adds many of them at
						once. Click a slotted item to take it out again. Each item pays its
						XP once.
					</AlertDescription>
				</Alert>
			) : null}
			{/* The level counts slotted items only, so the checklist has none. */}
			{view === "book" ? (
				<CollectorPanel
					kind="items"
					sets={sections.map((s) => ({ owned: s.count, total: s.total }))}
				/>
			) : null}
			<BookTotal data={data} />
			<BookSections
				canSlot={canSlot}
				key={view}
				onAutoSlot={(section) => setAutoSlot({ section })}
				onSlot={setSlotting}
				onTakeOut={setTakingOut}
				sections={sections}
				view={view}
				wanted={wanted}
				weapons={data.weapons ?? NO_WEAPONS}
			/>
			<SlotDialog item={slotting} onClose={() => setSlotting(null)} />
			<TakeOutDialog item={takingOut} onClose={() => setTakingOut(null)} />
			{canSlot ? (
				<>
					<AutoSlotWindow
						onClose={() => setAutoSlot(null)}
						opening={autoSlot}
						sections={sections}
					/>
					<TakeOutWindow
						onClose={() => setTakeOut(false)}
						open={takeOut}
						sections={sections}
					/>
				</>
			) : null}
		</div>
	);
}
