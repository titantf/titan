"use client";

import { shownName } from "@hype/contracts/colour-codes";
import type {
	HistoryItem,
	RecentHistory,
	RecentMove,
} from "@hype/contracts/item-history";
import { formatSerial } from "@hype/contracts/item-history-limits";
import { useQuery } from "@tanstack/react-query";
import Link from "next/link";
import { ColouredText } from "@/components/name-tags/coloured-text";

import { QueryError, QueryView } from "@/components/site/query-state";
import { RelativeTime } from "@/components/site/relative-time";
import { api } from "@/lib/api-client";
import { countLabel } from "@/lib/format";
import { ITEMS_KEY } from "../query-keys";
import { eventParts } from "./event-text";
import { Sentence } from "./history-parts";
import {
	SAMPLE_HISTORY_ITEMS,
	SAMPLE_HISTORY_PLAYERS,
	sampleOf,
} from "./history-sample";
import { itemHref } from "./item-href";

const SAMPLE_EVENTS: readonly RecentMove["event"][] = ["sold", "traded", "won"];

/** Layout only: a week of moves, never shown. */
const SAMPLE_RECENT: RecentHistory = {
	droppedThisWeek: 12,
	item: sampleOf(SAMPLE_HISTORY_ITEMS, 0),
	items: Array.from(
		{ length: 6 },
		(_, n): RecentMove => ({
			at: "2026-12-01T12:00:00.000Z",
			event: sampleOf(SAMPLE_EVENTS, n),
			from: sampleOf(SAMPLE_HISTORY_PLAYERS, n),
			id: `sample-${n}`,
			price: n % 3 === 0 ? 125_000 : null,
			serial: 1000 + n,
			to: sampleOf(SAMPLE_HISTORY_PLAYERS, n + 1),
			via: n % 3 === 0 ? "listing" : null,
		})
	),
	movedThisWeek: 7,
};

function Moves({ recent, serial }: { recent: RecentHistory; serial: number }) {
	return (
		<>
			<p className="pb-2 text-muted-foreground text-sm">
				{countLabel(recent.movedThisWeek, "copy", "copies")} changed hands and{" "}
				{countLabel(recent.droppedThisWeek, "copy", "copies")}{" "}
				{recent.droppedThisWeek === 1 ? "was" : "were"} found in the last 7
				days.
			</p>
			<ul className="space-y-1">
				{recent.items.map((move) => (
					<li className="rounded-2xl bg-tint px-3 py-2 text-sm" key={move.id}>
						<p className="leading-relaxed">
							{move.serial === serial ? (
								<span className="font-semibold tabular-nums">This copy</span>
							) : (
								<Link
									className="font-semibold text-brand-text tabular-nums hover:underline"
									href={itemHref(move.serial)}
								>
									{formatSerial(move.serial)}
								</Link>
							)}
							{": "}
							<Sentence parts={eventParts(move)} />
						</p>
						<p className="text-muted-foreground text-xs">
							<RelativeTime date={move.at} withTitle />
						</p>
					</li>
				))}
			</ul>
		</>
	);
}

/**
 * Latest sales, trades and wins of any copy of the same store item. The
 * read is the same for every viewer, so private players are always masked
 * here, also for the player themself.
 */
export function RecentMoves({
	item,
	serial,
}: {
	item: HistoryItem;
	/** The copy the page is about (its own rows are not links). */
	serial: number;
}) {
	const query = useQuery({
		queryFn: () =>
			api.get<RecentHistory>(`/api/items/${item.id}/recent-history`),
		queryKey: [...ITEMS_KEY, "recent", item.id],
		staleTime: 30_000,
	});
	return (
		<section
			aria-labelledby="recent-moves-title"
			className="rounded-3xl bg-card p-4 sm:p-6"
		>
			<h2
				className="pb-2 font-display font-extrabold text-2xl uppercase leading-none"
				id="recent-moves-title"
			>
				Other copies
			</h2>
			{query.error ? (
				<QueryError
					className="bg-tint"
					error={query.error}
					onRetry={() => query.refetch()}
					title="Could not load the other copies"
				/>
			) : (
				<QueryView
					data={query.data}
					empty={
						<p className="text-muted-foreground text-sm">
							No copy of <ColouredText text={shownName(item)} /> has changed
							hands yet. Sales, trades and wins of any copy show up here.
						</p>
					}
					isEmpty={(recent) => recent.items.length === 0}
					label="Loading the other copies"
					loading={query.isPending}
					sample={SAMPLE_RECENT}
				>
					{(recent) => <Moves recent={recent} serial={serial} />}
				</QueryView>
			)}
		</section>
	);
}
