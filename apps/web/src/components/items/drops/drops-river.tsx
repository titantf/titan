"use client";

import type { DropRow, DropsPage } from "@hype/contracts/item-history";
import {
	DROP_FEED_DAYS,
	NOTABLE_MIN_QUALITY,
} from "@hype/contracts/item-history-limits";
import { Button } from "@hype/ui/components/button";
import { ArrowUpIcon } from "lucide-react";
import {
	SAMPLE_HISTORY_ITEMS,
	SAMPLE_HISTORY_PLAYERS,
	sampleOf,
} from "@/components/items/history/history-sample";
import { LoadMore } from "@/components/market/use-cursor-list";
import { QueryError } from "@/components/site/query-state";
import { SkeletonOf } from "@/components/site/skullet";
import { countLabel } from "@/lib/format";

import { DropRowItem } from "./drop-row";
import type { DropFilters } from "./drop-text";
import { useDropsFeed } from "./use-drops-feed";

const SAMPLE_HOWS: readonly DropRow["how"][] = ["drop", "unbox", "craft"];

/** Layout only: a screen of drops, never shown. */
const SAMPLE_DROPS: DropRow[] = Array.from({ length: 6 }, (_, n) => ({
	activity: n % 2 === 0 ? "contract" : null,
	at: "2026-12-01T12:00:00.000Z",
	gift: null,
	how: sampleOf(SAMPLE_HOWS, n),
	id: `sample-${n}`,
	item: sampleOf(SAMPLE_HISTORY_ITEMS, n),
	player: sampleOf(SAMPLE_HISTORY_PLAYERS, n),
	quantity: 1,
	serial: 1000 + n,
	server: { id: "sample", map: "pl_upward", name: "Titan #1 Payload" },
	source: n % 3 === 1 ? sampleOf(SAMPLE_HISTORY_ITEMS, n + 1) : null,
}));

const NONE_ARRIVED: ReadonlySet<string> = new Set();

function DropList({
	arrivedIds,
	rows,
}: {
	/** Rows that arrived while the page was open (they animate in). */
	arrivedIds: ReadonlySet<string>;
	rows: readonly DropRow[];
}) {
	return (
		<ul className="space-y-1.5">
			{rows.map((row) => (
				<DropRowItem arrived={arrivedIds.has(row.id)} key={row.id} row={row} />
			))}
		</ul>
	);
}

/** What this filter lists, said when it lists nothing. */
function emptyText(filters: DropFilters): string {
	if (filters.quality) {
		return `No item of ${filters.quality} quality or better came this way in the last ${DROP_FEED_DAYS} days.`;
	}
	if (filters.how === "gift") {
		return `Gifts, giveaway prizes and staff grants of the last ${DROP_FEED_DAYS} days show here, whatever their quality.`;
	}
	return `This view lists ${NOTABLE_MIN_QUALITY} and better items, everything that comes out of a chest and every gift, from the last ${DROP_FEED_DAYS} days.`;
}

/** Why the list is empty for this filter, and the way to a wider one. */
function EmptyRiver({
	filters,
	onFilters,
}: {
	filters: DropFilters;
	onFilters: (next: DropFilters) => void;
}) {
	const narrowed = filters.how !== null || filters.quality !== null;
	// Gifts show whatever their quality: "every quality" would change nothing.
	const everyQuality =
		filters.quality === "Common" ||
		(filters.how === "gift" && filters.quality === null);
	return (
		<div className="space-y-3 rounded-3xl bg-card p-6 text-center">
			<p className="font-semibold">
				{narrowed ? "Nothing matches these filters" : "Nothing notable yet"}
			</p>
			<p className="mx-auto max-w-prose text-muted-foreground text-sm">
				{emptyText(filters)}
			</p>
			<div className="flex flex-wrap justify-center gap-2">
				{filters.how ? (
					<Button
						onClick={() => onFilters({ ...filters, how: null })}
						size="sm"
						variant="outline"
					>
						Show every kind
					</Button>
				) : null}
				{everyQuality ? null : (
					<Button
						onClick={() => onFilters({ ...filters, quality: "Common" })}
						size="sm"
						variant="outline"
					>
						Show every quality
					</Button>
				)}
			</div>
		</div>
	);
}

/**
 * The rows of one filter, newest first. Mounted with a `key` per filter, so
 * what arrived and what was shown start over when the filter changes.
 */
export function DropsRiver({
	filters,
	initial,
	onFilters,
}: {
	filters: DropFilters;
	/** The server's first page, when it rendered this very filter. */
	initial: DropsPage | undefined;
	onFilters: (next: DropFilters) => void;
}) {
	const feed = useDropsFeed(filters, initial);
	const { query } = feed;
	// Pending while a first page the server did not render loads.
	const loading: boolean = query.isPending;
	if (loading) {
		return (
			<SkeletonOf data={null} label="Loading the drops" sample={SAMPLE_DROPS}>
				{(rows) => <DropList arrivedIds={NONE_ARRIVED} rows={rows} />}
			</SkeletonOf>
		);
	}
	if (query.error && feed.rows.length === 0) {
		return (
			<QueryError
				className="bg-card"
				error={query.error}
				onRetry={() => query.refetch()}
				title="Could not load the drops"
			/>
		);
	}
	if (feed.rows.length === 0) {
		return <EmptyRiver filters={filters} onFilters={onFilters} />;
	}
	return (
		<div className="space-y-1.5">
			{feed.waiting > 0 ? (
				<Button
					className="w-full"
					onClick={feed.showArrived}
					variant="secondary"
				>
					<ArrowUpIcon data-icon="inline-start" />
					Show {countLabel(feed.waiting, "new item")}
				</Button>
			) : null}
			<DropList arrivedIds={feed.arrivedIds} rows={feed.rows} />
			{query.error && !query.isFetching ? (
				<QueryError
					className="bg-card"
					error={query.error}
					onRetry={() => query.fetchNextPage()}
					title="Could not load older drops"
				/>
			) : (
				<LoadMore noun="drops" query={query} />
			)}
			{feed.pollError ? (
				<p className="text-center text-muted-foreground text-xs" role="status">
					New drops are not arriving right now. The page keeps trying.
				</p>
			) : null}
		</div>
	);
}
