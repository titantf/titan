"use client";

import type {
	AroundYou,
	OverallRow,
	PlaytimePeriod,
	PlaytimeRow,
} from "@hype/contracts/stats";
import type { BoardScopeQuery } from "@hype/contracts/stats-regions";
import { Button } from "@hype/ui/components/button";
import { useQuery } from "@tanstack/react-query";
import type { ReactNode } from "react";

import { useMe } from "@/hooks/use-me";
import { api, type Query } from "@/lib/api-client";
import { retryLostConnection } from "@/lib/query-policy";

import { OverallAroundTable } from "./leaderboard-tables";
import { PlaytimeTable } from "./time-and-wealth-tables";

/**
 * The signed-in viewer's window of a board (GET .../around): nothing while
 * signed out or loading, and nothing when they are not on the board.
 */
function useAround<Row>(
	path: string,
	query: Query,
	initial?: AroundYou<Row> | null
) {
	const me = useMe();
	const signedIn = Boolean(me.data);
	const around = useQuery({
		enabled: signedIn,
		initialData: initial ?? undefined,
		queryFn: () => api.get<AroundYou<Row>>(path, query),
		queryKey: ["stats", "around", path, query],
		retry: retryLostConnection,
		staleTime: 60_000,
	});
	return { around, signedIn };
}

function AroundSection({ children }: { children: ReactNode }) {
	return (
		<section aria-labelledby="around-you" className="mb-6 min-w-0">
			<h2
				className="mb-2 font-display font-extrabold text-xl uppercase"
				id="around-you"
			>
				Around you
			</h2>
			{children}
		</section>
	);
}

function AroundError({ retry }: { retry: () => void }) {
	return (
		<div
			className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-tint px-4 py-3 text-sm"
			role="alert"
		>
			<p>The players around you could not be loaded.</p>
			<Button onClick={retry} size="sm" variant="secondary">
				Try again
			</Button>
		</div>
	);
}

/** "Around you" under the overall board, in the board's scope. */
export function OverallAroundYou({
	query,
	where,
}: {
	/** The board's scope (`{}` on the Global board). */
	query: BoardScopeQuery;
	/** " in Southeast Asia" / "" (Global). */
	where: string;
}) {
	const { around, signedIn } = useAround<OverallRow>(
		"/api/stats/leaderboards/overall/around",
		{ ...query }
	);
	if (!signedIn) {
		return null;
	}
	if (around.isLoadingError) {
		return (
			<AroundSection>
				<AroundError retry={() => around.refetch()} />
			</AroundSection>
		);
	}
	const items = around.data?.items ?? [];
	if (items.length === 0) {
		return null;
	}
	return (
		<AroundSection>
			<OverallAroundTable rows={items} where={where} />
		</AroundSection>
	);
}

/** "Around you" on the Time played board, for the open period. */
export function PlaytimeAroundYou({
	initial,
	period,
}: {
	/** The window as the page's server read it, so the board does not jump down. */
	initial?: AroundYou<PlaytimeRow> | null;
	period: PlaytimePeriod;
}) {
	const { around, signedIn } = useAround<PlaytimeRow>(
		"/api/stats/leaderboards/playtime/around",
		{ period },
		initial
	);
	if (!signedIn) {
		return null;
	}
	if (around.isLoadingError) {
		return (
			<AroundSection>
				<AroundError retry={() => around.refetch()} />
			</AroundSection>
		);
	}
	const items = around.data?.items ?? [];
	if (items.length === 0) {
		return null;
	}
	return (
		<AroundSection>
			<PlaytimeTable
				caption="Players around you on the Time played board"
				empty=""
				name="playtime-around"
				rows={items}
			/>
		</AroundSection>
	);
}
