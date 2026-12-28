"use client";

import { Button } from "@hype/ui/components/button";
import {
	Card,
	CardAction,
	CardContent,
	CardDescription,
	CardHeader,
	CardTitle,
} from "@hype/ui/components/card";
import { Skeleton } from "@hype/ui/components/skeleton";
import {
	Table,
	TableBody,
	TableCell,
	TableHead,
	TableHeader,
	TableRow,
} from "@hype/ui/components/table";
import { cn } from "@hype/ui/lib/utils";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { PlusIcon } from "lucide-react";
import type { Route } from "next";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { Credits, Num } from "@/components/core/num";
import { pressRowLink } from "@/components/core/row-link";
import { ItemStrip } from "@/components/items/item-tile";
import { NewHere, useNewIds } from "@/components/site/section-visit";
import { CommentCount } from "@/components/social/comment-count";
import { useMe } from "@/hooks/use-me";
import { newFirst } from "@/hooks/use-news";
import { api } from "@/lib/api-client";
import { formatNumber } from "@/lib/format";
import { GIVEAWAYS_ACTIVE_KEY } from "@/lib/live/query-keys";
import { livePoll } from "@/lib/query-policy";
import { Countdown } from "./countdown";
import { useCursorList } from "./cursor-list";
import {
	GIVEAWAYS_ENDED_KEY,
	refreshEndedGiveaways,
} from "./giveaways-refresh";
import { JoinGiveawayButton } from "./join-giveaway-button";
import { NewGiveawayDialog } from "./new-giveaway-dialog";
import { QueryState, SkeletonList } from "./query-state";
import { priceLine } from "./stake-price";
import type { GiveawayRow } from "./types";
import { UserChip } from "./user-chip";

function Outcome({ ended, row }: { ended?: boolean; row: GiveawayRow }) {
	if (!ended) {
		return <Countdown to={row.endsAt} />;
	}
	if (row.returnedToHost) {
		return (
			<span className="text-muted-foreground text-xs">Returned to host</span>
		);
	}
	return <UserChip user={row.winner} />;
}

function GiveawayTitle({
	className,
	row,
}: {
	className?: string;
	row: GiveawayRow;
}) {
	return (
		<div className={cn("flex items-center gap-2", className)}>
			<span className="@max-5xl:line-clamp-2 min-w-0 @5xl:truncate">
				<Link
					className="hover:underline"
					data-row-link=""
					href={`/arcade/giveaways/${row.id}` as Route}
				>
					<span className="text-muted-foreground">#{row.number}</span>{" "}
					{row.title}
				</Link>
				<NewHere className="ml-1.5" id={row.id} />
			</span>
			<CommentCount value={row.commentCount} />
		</div>
	);
}

/** What a number in a phone's row is; in a wide list the column head says it. */
function PhoneLabel({ children }: { children: string }) {
	return (
		<span className="@5xl:hidden font-sans text-muted-foreground">
			{children}{" "}
		</span>
	);
}

/**
 * A table where it has the room. In a narrower list (phones and tablets) each
 * giveaway is a block: title, host and Join, then all its items, then the
 * numbers, so nothing is off the side.
 */
function GiveawayTable({
	rows,
	ended,
}: {
	rows: GiveawayRow[];
	ended?: boolean;
}) {
	const newIds = useNewIds();
	return (
		<div className="@container">
			<Table className="@max-5xl:block">
				<TableHeader className="@max-5xl:hidden">
					<TableRow>
						<TableHead className="pl-6">Host</TableHead>
						<TableHead>Title</TableHead>
						<TableHead>Items</TableHead>
						<TableHead className="text-right">Value</TableHead>
						<TableHead className="text-right">Entries</TableHead>
						<TableHead className="pr-6 text-right">
							{ended ? "Winner" : "Ends in"}
						</TableHead>
						{ended ? null : (
							<TableHead className="pr-6">
								<span className="sr-only">Join</span>
							</TableHead>
						)}
					</TableRow>
				</TableHeader>
				<TableBody className="@max-5xl:block">
					{newFirst(rows, (g) => newIds.has(g.id)).map((g) => (
						<TableRow
							className="@max-5xl:flex cursor-pointer @max-5xl:flex-wrap @max-5xl:items-center @max-5xl:gap-x-3 @max-5xl:gap-y-2.5 @max-5xl:px-4 @max-5xl:py-3.5"
							key={g.id}
							onClick={pressRowLink}
						>
							<TableCell className="@max-5xl:min-w-0 @max-5xl:flex-1 @max-5xl:p-0 pl-6">
								<GiveawayTitle
									className="mb-2 @5xl:hidden whitespace-normal"
									row={g}
								/>
								<UserChip user={g.host} />
							</TableCell>
							<TableCell className="@max-5xl:hidden max-w-64">
								<GiveawayTitle row={g} />
							</TableCell>
							<TableCell className="@max-5xl:order-2 @max-5xl:basis-full @max-5xl:p-0">
								<ItemStrip extraOf={priceLine} items={g.items} max={6} />
							</TableCell>
							<TableCell className="@max-5xl:order-3 @max-5xl:p-0 text-right font-mono tabular-nums">
								<span className="inline-flex items-center gap-1">
									<Credits cents={g.pot} />
								</span>
							</TableCell>
							<TableCell className="@max-5xl:order-3 @max-5xl:p-0 text-right font-mono tabular-nums">
								<PhoneLabel>Entries</PhoneLabel>
								<Num value={g.entryCount} />
								{g.maxEntries > 0 ? ` / ${formatNumber(g.maxEntries)}` : ""}
							</TableCell>
							<TableCell
								className={cn(
									"@max-5xl:order-3 @max-5xl:flex @max-5xl:min-w-0 @max-5xl:items-center @max-5xl:gap-2.5 @max-5xl:p-0 pr-6 text-right",
									ended ? "@max-5xl:basis-full" : "@max-5xl:gap-1"
								)}
							>
								<PhoneLabel>{ended ? "Winner" : "Ends in"}</PhoneLabel>
								<Outcome ended={ended} row={g} />
							</TableCell>
							{ended ? null : (
								<TableCell
									className="@max-5xl:order-1 @max-5xl:p-0 pr-6 text-right"
									onClick={(event) => event.stopPropagation()}
								>
									<JoinGiveawayButton giveaway={g} size="sm" />
								</TableCell>
							)}
						</TableRow>
					))}
				</TableBody>
			</Table>
		</div>
	);
}

export function GiveawaysLobby({ initial }: { initial: GiveawayRow[] | null }) {
	const me = useMe();
	const [open, setOpen] = useState(false);
	const active = useQuery({
		initialData: initial ? { items: initial } : undefined,
		queryFn: () => api.get<{ items: GiveawayRow[] }>("/api/casino/giveaways"),
		queryKey: GIVEAWAYS_ACTIVE_KEY,
		refetchInterval: livePoll(3000),
		retry: false,
	});
	const { items: endedRows, query: ended } = useCursorList<GiveawayRow>({
		path: "/api/casino/giveaways/ended",
		queryKey: GIVEAWAYS_ENDED_KEY,
	});
	const queryClient = useQueryClient();
	const lastActive = useRef<GiveawayRow[]>(undefined);
	const openNow = active.data?.items;
	useEffect(() => {
		refreshEndedGiveaways(queryClient, lastActive.current, openNow);
		lastActive.current = openNow;
	}, [openNow, queryClient]);
	const activeRows = openNow ?? [];
	return (
		<div className="space-y-4">
			<Card>
				<CardHeader>
					<CardTitle>Active giveaways</CardTitle>
					<CardDescription>Ending soonest first.</CardDescription>
					<CardAction>
						<Button disabled={!me.data} onClick={() => setOpen(true)} size="sm">
							<PlusIcon />
							New giveaway
						</Button>
					</CardAction>
				</CardHeader>
				<CardContent className="px-0">
					<QueryState
						empty={
							<p className="px-6 py-8 text-center text-muted-foreground text-sm">
								No active giveaways. Be the first to share some items!
							</p>
						}
						error={activeRows.length === 0 ? active.error : null}
						errorTitle="Couldn't load the active giveaways"
						isEmpty={activeRows.length === 0}
						loading={active.isPending}
						onRetry={() => active.refetch()}
						skeleton={
							<div className="space-y-2 px-6">
								<SkeletonList className="h-10" count={2} />
							</div>
						}
					>
						<GiveawayTable rows={activeRows} />
					</QueryState>
				</CardContent>
			</Card>
			<Card>
				<CardHeader>
					<CardTitle>Ended</CardTitle>
				</CardHeader>
				<CardContent className="space-y-3 px-0">
					<QueryState
						empty={
							<p className="px-6 py-6 text-center text-muted-foreground text-sm">
								No ended giveaways yet.
							</p>
						}
						error={endedRows.length === 0 ? ended.error : null}
						errorTitle="Couldn't load the ended giveaways"
						isEmpty={endedRows.length === 0}
						loading={ended.isPending}
						onRetry={() => ended.refetch()}
						skeleton={
							<div className="px-6">
								<Skeleton className="h-24" />
							</div>
						}
					>
						<GiveawayTable ended rows={endedRows} />
					</QueryState>
					{ended.hasNextPage || ended.isFetchNextPageError ? (
						<div className="px-6">
							<Button
								className="w-full"
								disabled={ended.isFetchingNextPage}
								onClick={() => ended.fetchNextPage()}
								variant="outline"
							>
								{ended.isFetchNextPageError
									? "Couldn't load more — retry"
									: "Load more"}
							</Button>
						</div>
					) : null}
				</CardContent>
			</Card>
			<NewGiveawayDialog onOpenChange={setOpen} open={open} />
		</div>
	);
}
