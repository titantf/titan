"use client";

import { CLIMB_BOARD_SIZE } from "@hype/contracts/climb";
import { Skeleton } from "@hype/ui/components/skeleton";
import { Tabs, TabsList, TabsTrigger } from "@hype/ui/components/tabs";

import { ResetClock } from "@/components/core/reset-clock";
import { QueryError } from "@/components/site/query-state";
import { useStoredValue } from "@/hooks/use-stored-value";

import { BoardTable } from "./board-table";
import { useClimbBoard } from "./use-climb-board";

const TAB_KEY = "titan-arcade:climb:board";

/**
 * The Climb leaderboard: each player's best floor on today's daily tower
 * and of all time, the top 25 and the signed-in player's own row. Floors
 * are the server's replays of the runs, never a count a browser sent.
 */
export function ClimbBoardSection({
	headingLevel = 2,
}: {
	/** The heading's level where the section sits. */
	headingLevel?: 2 | 3;
}) {
	const { data, error, isError, isPending, refetch } = useClimbBoard();
	const [stored, setStored] = useStoredValue(TAB_KEY);
	const tab = stored === "allTime" ? "allTime" : "today";
	const Heading = headingLevel === 2 ? "h2" : "h3";
	const title = tab === "today" ? `Daily #${data?.day ?? ""}` : "All time";

	return (
		<section aria-labelledby="climb-board-title" className="space-y-3">
			<div className="flex flex-wrap items-end justify-between gap-3">
				<div className="space-y-1">
					<Heading
						className="font-display font-extrabold text-2xl uppercase leading-none"
						id="climb-board-title"
					>
						Climb leaderboard
					</Heading>
					<p className="text-muted-foreground text-sm">
						Top {CLIMB_BOARD_SIZE} by best floor, each run checked by the
						server's replay. A new daily tower every day at <ResetClock />.
					</p>
				</div>
				<Tabs
					onValueChange={(value) => {
						setStored(value === "allTime" ? "allTime" : "today");
					}}
					value={tab}
				>
					<TabsList aria-label="Climb leaderboard">
						<TabsTrigger value="today">Today</TabsTrigger>
						<TabsTrigger value="allTime">All time</TabsTrigger>
					</TabsList>
				</Tabs>
			</div>
			{isPending ? (
				<div aria-busy className="space-y-2" role="status">
					<span className="sr-only">Loading the leaderboard</span>
					{[0, 1, 2, 3, 4].map((i) => (
						<Skeleton className="h-9 w-full" key={i} />
					))}
				</div>
			) : null}
			{isError && !data ? (
				<QueryError
					className="rounded-xl bg-tint"
					error={error}
					onRetry={refetch}
					title="Couldn't load the leaderboard"
				/>
			) : null}
			{data ? (
				<BoardTable
					board={tab === "today" ? data.today : data.allTime}
					caption={`Climb leaderboard, ${title}`}
					empty={
						tab === "today"
							? "Nobody has climbed today's tower yet. Be the first."
							: "Nobody has saved a climb yet. Be the first."
					}
				/>
			) : null}
		</section>
	);
}
