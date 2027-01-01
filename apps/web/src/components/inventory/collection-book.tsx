"use client";

import { ART_PATH } from "@hype/contracts/art-pieces";
import { Alert, AlertDescription } from "@hype/ui/components/alert";
import { Button } from "@hype/ui/components/button";
import { Skeleton } from "@hype/ui/components/skeleton";
import { cn } from "@hype/ui/lib/utils";
import { useQuery } from "@tanstack/react-query";
import {
	BookOpenIcon,
	BookUpIcon,
	BotIcon,
	CheckIcon,
	InfoIcon,
	LibraryBigIcon,
	PawPrintIcon,
	PuzzleIcon,
} from "lucide-react";
import type { Route } from "next";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { type ReactNode, useState } from "react";
import { Num } from "@/components/core/num";
import { ItemGridSkeleton } from "@/components/items/item-tile";
import { CollectorPanel } from "@/components/progression/collector-panel";
import { PageHeader } from "@/components/site/page-header";
import { firstLoadError, QueryError } from "@/components/site/query-state";
import { HiddenTab } from "@/components/social/hidden-tab";
import {
	BookWishesProvider,
	useBookWishes,
} from "@/components/wishlist/book-wishes-provider";
import {
	type CollectionView,
	collectionHref,
	mvmBookHref,
	petBookHref,
} from "@/config/collection-views";
import { ApiError, api } from "@/lib/api-client";
import { AutoSlotButton } from "./auto-slot-button";
import { type AutoSlotOpening, AutoSlotWindow } from "./auto-slot-window";
import { BookSections } from "./book-sections";
import { BookTabTop, NoBook } from "./book-top";
import { type CollectionTop, collectionTop } from "./collection-top";
import { formatPercent, percentTone, visibleSections } from "./constants";
import { INVENTORY_KEY } from "./hooks";
import { SlotDialog } from "./slot-dialog";
import { TakeOutDialog } from "./take-out-dialog";
import { TakeOutWindow } from "./take-out-window";
import type { CollectionItem, CollectionResponse } from "./types";

/** Slotted of all. */
function BookTotal({ count, total }: { count: number; total: number }) {
	return (
		<p className="text-muted-foreground text-xs">
			<Num value={count} /> / <Num value={total} /> items
		</p>
	);
}

/** What the viewer can do with their own book. */
function OwnBookButtons({
	onAutoSlot,
	onTakeOut,
	waiting,
}: {
	/** Null when the viewer can't slot here. */
	onAutoSlot: (() => void) | null;
	/** Null when there is nothing the viewer can take out. */
	onTakeOut: (() => void) | null;
	/** The items are on their way: nothing to slot or take out yet. */
	waiting: boolean;
}) {
	return (
		<>
			{onAutoSlot ? (
				<AutoSlotButton disabled={waiting} onClick={onAutoSlot} />
			) : null}
			{onTakeOut ? (
				<Button
					disabled={waiting}
					onClick={onTakeOut}
					size="sm"
					variant="outline"
				>
					<BookUpIcon />
					Take out
				</Button>
			) : null}
		</>
	);
}

/** The buttons of the page's header. */
function BookActions({
	children,
	href,
	mine,
	mvmHref,
	petsHref,
	view,
}: {
	/** The buttons of the viewer's own book. */
	children: ReactNode;
	/** The other view of this book. */
	href: Route;
	/** The viewer's own book. */
	mine: boolean;
	/** The MvM Book of the same player (#4074). */
	mvmHref: Route;
	/** The pet book of the same player (#2592). */
	petsHref: Route;
	view: CollectionView;
}) {
	return (
		<div className="flex flex-wrap gap-2">
			{children}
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
			<Button
				nativeButton={false}
				render={<Link href={mvmHref} />}
				size="sm"
				variant="outline"
			>
				<BotIcon />
				MvM Book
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

const ABOUT: Record<CollectionView, string> = {
	book: "Items slotted into the collection book.",
	checklist: "Items in the backpack or in the collection book right now.",
};

/** What the page shows; on a friend's, that you can help to fill it (#4987). */
function useAbout(view: CollectionView): string {
	return useBookWishes()?.kind === "friend"
		? "Green means you have a spare to give."
		: ABOUT[view];
}

/** The title with the percentage, the buttons, the level and the total. */
function BookTop({
	canSlot,
	onAutoSlot,
	onTakeOut,
	top,
	user,
	view,
	views,
	waiting,
}: {
	canSlot: boolean;
	onAutoSlot: () => void;
	/** Null when there is nothing the viewer can take out. */
	onTakeOut: (() => void) | null;
	top: CollectionTop;
	user: string;
	view: CollectionView;
	/** The switch of a profile's Collection tab, in place of the page's title. */
	views: ReactNode;
	/** The items are not here yet. */
	waiting: boolean;
}) {
	const owner = user === "me" ? undefined : top.owner.steamId;
	const other = collectionHref(view === "book" ? "checklist" : "book", owner);
	const percent = top.total > 0 ? top.percent : null;
	const about = useAbout(view);
	const ownButtons = (
		<OwnBookButtons
			onAutoSlot={canSlot ? onAutoSlot : null}
			onTakeOut={onTakeOut}
			waiting={waiting}
		/>
	);
	return (
		<>
			{views ? (
				<BookTabTop about={about} buttons={ownButtons} percent={percent}>
					{views}
				</BookTabTop>
			) : (
				<PageHeader
					actions={
						<BookActions
							href={other as Route}
							mine={top.owner.isOwner}
							mvmHref={mvmBookHref(owner) as Route}
							petsHref={petBookHref(owner) as Route}
							view={view}
						>
							{ownButtons}
						</BookActions>
					}
					description={about}
					title={
						<>
							{top.owner.name}'s{" "}
							{view === "book" ? "Collection Book" : "Checklist"}{" "}
							<span className={cn("font-mono", percentTone(percent))}>
								({formatPercent(percent)})
							</span>
						</>
					}
				/>
			)}
			{canSlot ? (
				<Alert>
					<InfoIcon />
					<AlertDescription>
						Click an item marked with ! to slot it in from your backpack, or use
						Auto slot to add many at once. Click any other missing item to see
						how to get it. Click a slotted item to take it out again. Each item
						pays its XP once.
					</AlertDescription>
				</Alert>
			) : null}
			{/* The level counts slotted items only, so the checklist has none. */}
			{view === "book" ? (
				<CollectorPanel kind="items" sets={top.sets} unique={top.count} />
			) : null}
			<BookTotal count={top.count} total={top.total} />
		</>
	);
}

/** The title while nothing is read yet; a failed read leaves only it. */
function BareTitle({
	failed,
	view,
}: {
	failed: boolean;
	view: CollectionView;
}) {
	return failed ? (
		<PageHeader
			description={ABOUT[view]}
			title={view === "book" ? "Collection Book" : "Checklist"}
		/>
	) : (
		<Skeleton className="h-8 w-72" />
	);
}

const NO_WEAPONS: CollectionItem[] = [];

/** collection.php + load_collection.php */
export function CollectionBook({
	top,
	user,
	view,
	views = null,
}: {
	/**
	 * What the page read: a slow phone shows the title before the scripts run
	 * (#3152). The items, a long list, are read here.
	 */
	top?: CollectionTop;
	user: string;
	view: CollectionView;
	/**
	 * On a profile's Collection tab: the switch between the book, the checklist
	 * and the pets. It stands in for the page's title and links.
	 */
	views?: ReactNode;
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

	const failed = firstLoadError(query);
	const error = failed instanceof ApiError ? failed : null;
	const closed = error?.status === 403 || error?.status === 404;
	if (error && closed) {
		return views ? (
			<HiddenTab message={error.message} />
		) : (
			<NoBook message={error.message} status={error.status} />
		);
	}
	const { data } = query;
	const shown = data ? collectionTop(data) : top;
	// In place of the items. The title and the tabs stay when the read failed.
	const noItems = failed ? (
		<QueryError
			error={failed}
			onRetry={() => query.refetch()}
			title="Couldn't load this collection"
		/>
	) : (
		<ItemGridSkeleton count={30} fill />
	);
	if (!shown) {
		return (
			<div className="space-y-3">
				{views ?? <BareTitle failed={failed !== null} view={view} />}
				{noItems}
			</div>
		);
	}

	const canSlot = shown.owner.isOwner && view === "book" && !failed;
	const head = (
		<BookTop
			canSlot={canSlot}
			onAutoSlot={() => setAutoSlot({ section: null })}
			onTakeOut={canSlot && shown.canTakeOut ? () => setTakeOut(true) : null}
			top={shown}
			user={user}
			view={view}
			views={views}
			waiting={!data}
		/>
	);
	if (!data) {
		return (
			<div className="space-y-3">
				{head}
				{noItems}
			</div>
		);
	}

	const sections = visibleSections(data.sections);
	return (
		<div className="space-y-3">
			<BookWishesProvider owner={data.owner}>
				{head}
				<BookSections
					canSlot={canSlot}
					inProfile={views !== null}
					key={view}
					onAutoSlot={(section) => setAutoSlot({ section })}
					onSlot={setSlotting}
					onTakeOut={setTakingOut}
					sections={sections}
					view={view}
					wanted={wanted}
					weapons={data.weapons ?? NO_WEAPONS}
				/>
			</BookWishesProvider>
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
