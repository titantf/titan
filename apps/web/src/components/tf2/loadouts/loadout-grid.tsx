"use client";

// The wall every loadout list hangs on: the same grid for Browse, the
// viewer's own loadouts and the ones they saved, with its loading, failed
// and nothing-here states and "Load more" under it. While it loads, Skullet
// draws the wall's own cards unseen and shows their skeleton.

import { buttonVariants } from "@hype/ui/components/button";
import type { Route } from "next";
import Link from "next/link";
import type { ReactNode } from "react";

import { LoadMore } from "@/components/market/use-cursor-list";
import { QueryError } from "@/components/site/query-state";
import { SkeletonOf } from "@/components/site/skullet";

import type { LoadoutSummary } from "./loadout-queries";
import { sampleLoadouts } from "./loadout-sample";
import { BUILD_HREF } from "./loadout-views";

const GRID = "grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4";

/** Nothing to hang: one line and the way to the builder. */
export function NoLoadouts({ title }: { title: string }) {
	return (
		<div className="bg-card flex flex-col items-start gap-3 rounded-2xl p-5">
			<h2 className="font-display text-xl leading-none font-extrabold uppercase">
				{title}
			</h2>
			<Link
				className={buttonVariants()}
				href={BUILD_HREF as Route}
				prefetch={false}
			>
				Build one
			</Link>
		</div>
	);
}

/** What a list needs of its query (a TanStack infinite query has it all). */
export interface LoadoutListQuery {
	error: unknown;
	fetchNextPage: () => unknown;
	hasNextPage: boolean;
	isFetchingNextPage: boolean;
	isPending: boolean;
	refetch: () => unknown;
}

/** The cards on the wall; the sample wall too, so it measures the real card. */
export function LoadoutWall({
	card,
	count = 8,
	heading,
	query,
	rows,
}: {
	card: (row: LoadoutSummary) => ReactNode;
	/** Cards in the skeleton while the first page loads. */
	count?: number;
	/** A title over the cards, measured with them while they load. */
	heading?: ReactNode;
	/** Null while loading: draws the skeleton. */
	query: LoadoutListQuery | null;
	rows: readonly LoadoutSummary[] | null;
}) {
	return (
		<SkeletonOf
			data={rows}
			label="Loading loadouts"
			sample={sampleLoadouts(count)}
		>
			{(list, isSample) => (
				<div className="space-y-3">
					{heading}
					<ul className={GRID}>
						{list.map((row) => (
							<li className="min-w-0" key={row.id}>
								{card(row)}
							</li>
						))}
					</ul>
					{isSample || !query ? null : <LoadMore query={query} />}
				</div>
			)}
		</SkeletonOf>
	);
}

export function LoadoutGrid({
	card,
	empty,
	errorTitle,
	query,
	rows,
}: {
	card: (row: LoadoutSummary) => ReactNode;
	/** Shown when the list has nothing; null draws nothing at all. */
	empty: ReactNode;
	errorTitle: string;
	query: LoadoutListQuery;
	rows: readonly LoadoutSummary[];
}) {
	if (query.error) {
		return (
			<QueryError
				className="bg-tint rounded-2xl"
				error={query.error}
				onRetry={() => query.refetch()}
				title={errorTitle}
			/>
		);
	}
	if (!query.isPending && rows.length === 0) {
		return empty;
	}
	return (
		<LoadoutWall
			card={card}
			query={query}
			rows={query.isPending ? null : rows}
		/>
	);
}
