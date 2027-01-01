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
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { PlusIcon } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { useMe } from "@/hooks/use-me";
import { api } from "@/lib/api-client";
import { GIVEAWAYS_ACTIVE_KEY } from "@/lib/live/query-keys";
import { livePoll } from "@/lib/query-policy";
import { useCursorList } from "./cursor-list";
import { GiveawayTable } from "./giveaway-table";
import {
	GIVEAWAYS_ENDED_KEY,
	refreshEndedGiveaways,
} from "./giveaways-refresh";
import { NewGiveawayDialog } from "./new-giveaway-dialog";
import { QueryState, SkeletonList } from "./query-state";
import type { GiveawayRow } from "./types";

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
