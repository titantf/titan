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
import { useQuery } from "@tanstack/react-query";
import { PlusIcon } from "lucide-react";
import type { Route } from "next";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { CreditsIcon } from "@/components/core/currency-icon";
import { Credits, Num } from "@/components/core/num";
import { NewHere, useNewIds } from "@/components/site/section-visit";
import { useMe } from "@/hooks/use-me";
import { newFirst } from "@/hooks/use-news";
import { api } from "@/lib/api-client";
import { formatNumber } from "@/lib/format";
import { GIVEAWAYS_ACTIVE_KEY, GIVEAWAYS_KEY } from "@/lib/live/query-keys";
import { livePoll } from "@/lib/query-policy";
import { Countdown } from "./countdown";
import { useCursorList } from "./cursor-list";
import { ItemStrip } from "./item-tile";
import { NewGiveawayDialog } from "./new-giveaway-dialog";
import { QueryState, SkeletonList } from "./query-state";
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

function GiveawayTable({
	rows,
	ended,
}: {
	rows: GiveawayRow[];
	ended?: boolean;
}) {
	const router = useRouter();
	const newIds = useNewIds();
	return (
		<Table>
			<TableHeader>
				<TableRow>
					<TableHead className="pl-6">Host</TableHead>
					<TableHead>Title</TableHead>
					<TableHead>Items</TableHead>
					<TableHead className="text-right">Value</TableHead>
					<TableHead className="text-right">Entries</TableHead>
					<TableHead className="pr-6 text-right">
						{ended ? "Winner" : "Ends in"}
					</TableHead>
				</TableRow>
			</TableHeader>
			<TableBody>
				{newFirst(rows, (g) => newIds.has(g.id)).map((g) => (
					<TableRow
						className="cursor-pointer"
						key={g.id}
						onClick={() => router.push(`/arcade/giveaways/${g.id}` as Route)}
					>
						<TableCell className="pl-6">
							<UserChip user={g.host} />
						</TableCell>
						<TableCell className="max-w-64 truncate">
							<span className="text-muted-foreground">#{g.number}</span>{" "}
							{g.title}
							<NewHere className="ml-1.5" id={g.id} />
						</TableCell>
						<TableCell>
							<ItemStrip items={g.items} max={6} />
						</TableCell>
						<TableCell className="text-right font-mono tabular-nums">
							<span className="inline-flex items-center gap-1">
								<CreditsIcon className="size-3.5 scale-100" />
								<Credits cents={g.pot} />
							</span>
						</TableCell>
						<TableCell className="text-right font-mono tabular-nums">
							<Num value={g.entryCount} />
							{g.maxEntries > 0 ? ` / ${formatNumber(g.maxEntries)}` : ""}
						</TableCell>
						<TableCell className="pr-6 text-right">
							<Outcome ended={ended} row={g} />
						</TableCell>
					</TableRow>
				))}
			</TableBody>
		</Table>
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
		queryKey: [...GIVEAWAYS_KEY, "ended"],
	});
	const activeRows = active.data?.items ?? [];
	return (
		<div className="space-y-4">
			<Card>
				<CardHeader>
					<CardTitle>Active giveaways</CardTitle>
					<CardDescription>
						Ending soonest first. Click one to join.
					</CardDescription>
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
