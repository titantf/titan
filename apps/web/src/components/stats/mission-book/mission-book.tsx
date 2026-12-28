"use client";

// The MvM Book of a player (#4074): every MvM mission with rewards, which ones
// they finished, the stars they have and the chests still to get. The numbers
// come from GET /api/social/profiles/:steamId/missions/book.
import type {
	MissionBook,
	MissionBookTotals,
} from "@hype/contracts/mission-book";
import { Button } from "@hype/ui/components/button";
import { Skeleton } from "@hype/ui/components/skeleton";
import { cn } from "@hype/ui/lib/utils";
import { useQuery } from "@tanstack/react-query";
import { BookOpenIcon, TimerIcon } from "lucide-react";
import type { Route } from "next";
import Link from "next/link";
import type { ReactNode } from "react";

import { BookTabTop, NoBook } from "@/components/inventory/book-top";
import {
	completionPercent,
	formatPercent,
	percentTone,
} from "@/components/inventory/constants";
import { PageHeader } from "@/components/site/page-header";
import { QueryError } from "@/components/site/query-state";
import { LoadingPart, SKULLET_BLOCK } from "@/components/site/skullet";
import { HiddenTab } from "@/components/social/hidden-tab";
import { collectionHref } from "@/config/collection-views";
import { ApiError, api } from "@/lib/api-client";
import { countLabel } from "@/lib/format";

import { MISSIONS_PATH } from "../mission-path";
import { BookBar } from "./book-bar";
import { BookMaps } from "./book-maps";
import { chestOf } from "./book-text";

const ABOUT = `Every MvM mission with chests. The first 2 stars on a mission pay a ${chestOf(2)} Chest, 3 a ${chestOf(3)}, 4 a ${chestOf(4)} and 5 an ${chestOf(5)}.`;

const PARTS: readonly { id: keyof MissionBookTotals; label: string }[] = [
	{ id: "missions", label: "Missions finished" },
	{ id: "fiveStars", label: "Missions with 5 stars" },
	{ id: "starChests", label: "Star chests" },
	{ id: "mapChests", label: "Map chests" },
];

/** How full the whole book is, all four parts together. */
const percentOf = (totals: MissionBookTotals): number | null => {
	const parts = PARTS.map(({ id }) => totals[id]);
	return completionPercent(
		parts.reduce((sum, { done }) => sum + done, 0),
		parts.reduce((sum, { of }) => sum + of, 0)
	);
};

/** What a player with nothing in it does first. */
function FirstMission() {
	return (
		<div className="flex flex-wrap items-center justify-between gap-3 rounded-lg bg-tint p-3">
			<p className="text-sm">
				Your book is empty. Finish an MvM mission on one of our servers and it
				shows here.
			</p>
			<Button
				nativeButton={false}
				render={<Link href="/servers" />}
				size="sm"
				variant="secondary"
			>
				Find a server
			</Button>
		</div>
	);
}

/** The whole book of one player, under the title. */
export function MissionBookParts({
	book,
	inProfile,
}: {
	book: MissionBook;
	/** On a profile's Collection tab. */
	inProfile: boolean;
}) {
	const { extraFinished, owner, totals } = book;
	const empty = totals.missions.done + extraFinished === 0;
	return (
		<div className="space-y-4">
			<div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-4">
				{PARTS.map(({ id, label }) => (
					<BookBar
						className="rounded-lg bg-tint p-3"
						count={totals[id]}
						key={id}
						label={label}
					/>
				))}
			</div>
			<p className="max-w-prose text-muted-foreground text-xs">
				Stars and chests come from ranked runs. An older or unranked run only
				shows that the mission was finished.
				{extraFinished > 0
					? ` ${countLabel(extraFinished, "more finished mission")} ${extraFinished === 1 ? "does" : "do"} not count: no server plays ${extraFinished === 1 ? "it" : "them"}, or ${extraFinished === 1 ? "it pays" : "they pay"} no chests.`
					: ""}
			</p>
			{empty && owner.isOwner ? <FirstMission /> : null}
			<BookMaps book={book} inProfile={inProfile} />
		</div>
	);
}

/** The MvM Book of the player with this SteamID64. */
export function MissionBookView({
	user,
	views = null,
}: {
	user: string;
	/**
	 * On a profile's Collection tab: the switch between its books. It stands in
	 * for the page's title and links.
	 */
	views?: ReactNode;
}) {
	const query = useQuery({
		queryFn: () =>
			api.get<MissionBook>(
				`/api/social/profiles/${encodeURIComponent(user)}/missions/book`
			),
		queryKey: ["stats", "mission-book", user],
	});
	const { data } = query;
	const error = query.error instanceof ApiError ? query.error : null;
	if (error?.status === 403 || error?.status === 404) {
		return views ? (
			<HiddenTab message={error.message} />
		) : (
			<NoBook message={error.message} status={error.status} />
		);
	}
	// A refresh that failed keeps the book on screen.
	if (query.error && !data) {
		return (
			<QueryError
				error={query.error}
				onRetry={() => query.refetch()}
				title="Couldn't load this MvM book"
			/>
		);
	}
	if (!data) {
		return (
			<div className="space-y-3">
				{views ?? <Skeleton className="h-8 w-72" />}
				<LoadingPart label="Loading the MvM book" loading>
					<div className="space-y-3">
						<div className="h-24 rounded-lg" {...SKULLET_BLOCK} />
						<div className="h-72 rounded-xl" {...SKULLET_BLOCK} />
						<div className="h-72 rounded-xl" {...SKULLET_BLOCK} />
					</div>
				</LoadingPart>
			</div>
		);
	}
	const percent = percentOf(data.totals);
	if (views) {
		return (
			<div className="space-y-3">
				<BookTabTop about={ABOUT} percent={percent}>
					{views}
				</BookTabTop>
				<MissionBookParts book={data} inProfile />
			</div>
		);
	}
	return (
		<>
			<PageHeader
				actions={
					<>
						<Button
							nativeButton={false}
							render={<Link href={collectionHref("book") as Route} />}
							size="sm"
							variant="outline"
						>
							<BookOpenIcon />
							Collection Book
						</Button>
						<Button
							nativeButton={false}
							render={<Link href={MISSIONS_PATH} />}
							size="sm"
							variant="outline"
						>
							<TimerIcon />
							MvM records
						</Button>
					</>
				}
				description={ABOUT}
				title={
					<>
						{data.owner.name}'s MvM Book{" "}
						<span className={cn("font-mono", percentTone(percent))}>
							({formatPercent(percent)})
						</span>
					</>
				}
			/>
			<MissionBookParts book={data} inProfile={false} />
		</>
	);
}
