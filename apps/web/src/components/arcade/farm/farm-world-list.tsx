"use client";

/**
 * The farms of the farm world (/arcade/farm/world), in the order the server
 * keeps them: whose it is, what grows there and the way in. The server
 * renders the first page; the next ones load as the end of the list nears
 * the screen.
 */
import type { FarmWorldEntry, FarmWorldPage } from "@hype/contracts/farm-world";
import { buttonVariants } from "@hype/ui/components/button";
import {
	Empty,
	EmptyDescription,
	EmptyHeader,
	EmptyTitle,
} from "@hype/ui/components/empty";
import { useInfiniteQuery } from "@tanstack/react-query";
import Link from "next/link";

import {
	InfiniteEnd,
	nextPageParam,
	uniqueItems,
} from "@/components/site/infinite-list";
import { PlayerCell } from "@/components/stats/player-cell";
import { api } from "@/lib/api-client";
import { seenAt } from "@/lib/page-answer";
import { listHref } from "@/lib/search-query";

import { FruitArt } from "./farm-art-items";
import { farmFacts } from "./farm-rows";
import { FARM_WORLD_KEY } from "./use-farm";

const PATH = "/arcade/farm/world";

/** On a phone the crops get a line of their own: ten fit in it (#4837). */
function FarmRow({ farm }: { farm: FarmWorldEntry }) {
	const { crops, player } = farm;
	return (
		<li className="flex items-center gap-x-3 gap-y-2 px-3 py-2.5 max-md:flex-wrap">
			<div className="min-w-0 flex-1 space-y-1">
				<PlayerCell player={player} />
				<p className="text-muted-foreground text-xs tabular-nums">
					{farmFacts(farm)}
				</p>
			</div>
			{crops.length > 0 ? (
				<div
					aria-hidden="true"
					className="flex flex-wrap gap-1 max-md:order-last max-md:w-full"
				>
					{crops.map((crop) => (
						<span
							className="flex rounded-md bg-foreground/10 p-0.5"
							key={crop.bed}
						>
							<FruitArt className="size-5 object-contain" id={crop.id} />
						</span>
					))}
				</div>
			) : null}
			<Link
				aria-label={`Visit ${player.name}'s farm`}
				className={buttonVariants({
					className: "max-md:min-h-11 max-md:px-4",
					size: "lg",
					variant: "outline",
				})}
				href={`/arcade/farm/world/${player.steamId}`}
				prefetch={false}
			>
				Visit
			</Link>
		</li>
	);
}

function NoFarms({ q }: { q: string }) {
	return (
		<Empty className="border border-dashed">
			<EmptyHeader>
				<EmptyTitle>{q ? "No farms found" : "No farms yet"}</EmptyTitle>
				<EmptyDescription>
					{q
						? "Try the start of the player's name. A farm is listed after its first harvest."
						: "A farm is listed after its first harvest."}
				</EmptyDescription>
			</EmptyHeader>
		</Empty>
	);
}

export function FarmWorldList({
	cursor,
	first,
	q,
}: {
	/** Where the list starts, "" for the first farm. */
	cursor: string;
	first: FarmWorldPage;
	q: string;
}) {
	const list = useInfiniteQuery({
		getNextPageParam: (last: FarmWorldPage) => nextPageParam(last),
		initialData: {
			pageParams: [cursor as string | number],
			pages: [first],
		},
		initialDataUpdatedAt: seenAt(first),
		initialPageParam: cursor as string | number,
		queryFn: ({ pageParam }) =>
			api.get<FarmWorldPage>("/api/farm/world", {
				cursor: pageParam || undefined,
				q: q || undefined,
			}),
		queryKey: [...FARM_WORLD_KEY, { cursor, q }],
	});
	const { pages } = list.data;
	const farms = uniqueItems(pages, (farm) => farm.player.steamId);
	const next = pages.at(-1)?.nextCursor;
	// A page can be empty and still go on: every farm on it was hidden.
	if (farms.length === 0 && !next) {
		return <NoFarms q={q} />;
	}
	return (
		<>
			{farms.length > 0 ? (
				<ul className="divide-y rounded-lg bg-tint">
					{farms.map((farm) => (
						<FarmRow farm={farm} key={farm.player.steamId} />
					))}
				</ul>
			) : null}
			<InfiniteEnd
				count={farms.length}
				nextHref={next ? listHref(PATH, { cursor: next, q }) : undefined}
				noun="farms"
				query={list}
				skeletonClassName="h-16 rounded-lg"
			/>
		</>
	);
}
