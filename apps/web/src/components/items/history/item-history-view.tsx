"use client";

import { catalogHref } from "@hype/contracts/item-catalog";
import type { HistoryEvent, ItemHistory } from "@hype/contracts/item-history";
import { buttonVariants } from "@hype/ui/components/button";
import type { Route } from "next";
import dynamic from "next/dynamic";
import Link from "next/link";

import { useCursorList } from "@/components/market/use-cursor-list";
import { BackLink } from "@/components/site/back-link";
import { PageContainer } from "@/components/site/page-header";
import { ITEM_DESCRIPTION_CLASS } from "@/lib/item-description";
import { ItemDetailsBlock } from "../item-details";
import { previewDescription } from "../preview/preview-data";
import { ITEMS_KEY } from "../query-keys";
import { HistoryTimeline } from "./history-timeline";
import { ItemPapers } from "./item-papers";
import { PastOwners } from "./past-owners";
import { RecentMoves } from "./recent-moves";
import { SerialLookupLazy } from "./serial-lookup-lazy";

// Only who may share the copy sees the button: its code comes after the page.
const ShareHistoryButton = dynamic(() =>
	import("../share/share-history").then((module) => module.ShareHistoryButton)
);

/**
 * The page of one copy (`/item/<serial>`): its papers, its events newest
 * first, what other copies of the same item did lately, and the lookup.
 * `initial` is the first page as the server read it for this viewer.
 */
export function ItemHistoryView({ initial }: { initial: ItemHistory }) {
	const { items: events, query } = useCursorList<HistoryEvent, ItemHistory>({
		initial,
		path: `/api/items/history/${initial.serial}`,
		queryKey: [...ITEMS_KEY, "history", initial.serial],
		select: (page) => ({ items: page.events, nextCursor: page.nextCursor }),
	});
	// No id for a present somebody wrapped: nothing says which item is inside.
	const { description: text, id: itemId, name } = initial.item;
	// Null for the old "No description." filler too.
	const description = previewDescription({ description: text, name });
	const details = initial.details?.uses.length ? initial.details : null;
	return (
		<PageContainer className="space-y-4">
			<div className="flex flex-wrap items-center justify-between gap-2">
				<BackLink className="mb-0" href="/drops">
					Recent drops
				</BackLink>
				{/* This copy's item in the catalog: how to get one, its value (#1078). */}
				<div className="flex flex-wrap items-center gap-2">
					<ShareHistoryButton history={initial} />
					{itemId ? (
						<Link
							className={buttonVariants({ size: "sm", variant: "outline" })}
							href={catalogHref({ id: itemId, name }) as Route}
						>
							About this item
						</Link>
					) : null}
				</div>
			</div>
			<ItemPapers history={initial} />
			{details || description ? (
				<section
					aria-labelledby="item-details-title"
					className="space-y-3 rounded-3xl bg-card p-4 sm:p-6"
				>
					<h2
						className="font-display font-extrabold text-2xl uppercase leading-none"
						id="item-details-title"
					>
						Details
					</h2>
					{description ? (
						<p
							className={`${ITEM_DESCRIPTION_CLASS} max-w-prose text-muted-foreground text-sm`}
						>
							{description}
						</p>
					) : null}
					{details ? <ItemDetailsBlock details={details} place="page" /> : null}
				</section>
			) : null}
			<div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-[minmax(0,1fr)_22rem]">
				<HistoryTimeline
					events={events}
					more={query}
					quality={initial.item.quality}
					total={initial.stats.events}
				/>
				<div className="space-y-4">
					<PastOwners history={initial} />
					{itemId ? (
						<RecentMoves item={initial.item} serial={initial.serial} />
					) : null}
					<section className="rounded-3xl bg-card p-4 sm:p-6">
						<SerialLookupLazy example={initial.serial} />
					</section>
				</div>
			</div>
		</PageContainer>
	);
}
