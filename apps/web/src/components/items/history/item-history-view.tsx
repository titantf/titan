"use client";

import type { HistoryEvent, ItemHistory } from "@hype/contracts/item-history";

import { useCursorList } from "@/components/market/use-cursor-list";
import { BackLink } from "@/components/site/back-link";
import { PageContainer } from "@/components/site/page-header";
import { ITEMS_KEY } from "../query-keys";
import { HistoryTimeline } from "./history-timeline";
import { ItemPapers } from "./item-papers";
import { PastOwners } from "./past-owners";
import { RecentMoves } from "./recent-moves";
import { SerialLookup } from "./serial-lookup";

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
	return (
		<PageContainer className="space-y-4">
			<BackLink href="/drops">Recent drops</BackLink>
			<ItemPapers history={initial} />
			{initial.item.description ? (
				<p className="max-w-prose whitespace-pre-line px-1 text-muted-foreground text-sm">
					{initial.item.description.replaceAll("\n", "\n")}
				</p>
			) : null}
			<div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_22rem]">
				<HistoryTimeline
					events={events}
					more={query}
					quality={initial.item.quality}
					total={initial.stats.events}
				/>
				<div className="space-y-4">
					<PastOwners history={initial} />
					<RecentMoves item={initial.item} serial={initial.serial} />
					<section className="rounded-3xl bg-card p-4 sm:p-6">
						<SerialLookup example={initial.serial} />
					</section>
				</div>
			</div>
		</PageContainer>
	);
}
