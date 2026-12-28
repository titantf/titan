"use client";

import type {
	LotteryParticipant,
	LotteryParticipants,
} from "@hype/contracts/lottery-participants";
import { Badge } from "@hype/ui/components/badge";
import { Skeleton } from "@hype/ui/components/skeleton";
import { cn } from "@hype/ui/lib/utils";
import { useQuery } from "@tanstack/react-query";
import { TrophyIcon } from "lucide-react";
import { useSearchParams } from "next/navigation";
import { useCallback, useRef } from "react";
import { Credits, Num } from "@/components/core/num";
import { QueryError } from "@/components/site/query-state";
import { useMe } from "@/hooks/use-me";
import { api } from "@/lib/api-client";
import { LOTTERY_KEY } from "@/lib/live/query-keys";
import { livePoll } from "@/lib/query-policy";
import { countLabel, padTicket } from "./format";
import { RoundPlayer } from "./round-player";

/** The address keeps the round whose players are open (`?players=<id>`). */
const PARAM = "players";

/** This page's address with `?players=` set to `id` (removed for null). */
function hrefWith(id: string | null): string {
	const url = new URL(window.location.href);
	if (id) {
		url.searchParams.set(PARAM, id);
	} else {
		url.searchParams.delete(PARAM);
	}
	return `${url.pathname}${url.search}${url.hash}`;
}

/**
 * Which round's players are open, kept in the address so Back closes them
 * and a shared link opens them.
 */
export function usePlayersParam() {
	const params = useSearchParams();
	const pushed = useRef<boolean>(false);
	const openId = params.get(PARAM);
	const open = useCallback((id: string) => {
		pushed.current = true;
		window.history.pushState(null, "", hrefWith(id));
	}, []);
	const close = useCallback(() => {
		if (pushed.current) {
			pushed.current = false;
			window.history.back();
			return;
		}
		window.history.replaceState(window.history.state, "", hrefWith(null));
	}, []);
	return { close, open, openId };
}

/** Polls with the lottery panel while the round is open (the live feed refreshes it too). */
export function useLotteryParticipants(lotteryId: string | null | undefined) {
	const { data: me } = useMe();
	return useQuery({
		enabled: Boolean(lotteryId),
		queryFn: () =>
			api.get<LotteryParticipants>(
				`/api/casino/lottery/${lotteryId}/participants`
			),
		// Under LOTTERY_KEY: a purchase or a draw refreshes the list as well.
		queryKey: [...LOTTERY_KEY, "participants", lotteryId, me?.user.id ?? null],
		refetchInterval: livePoll<LotteryParticipants>((d) =>
			d?.lottery.status === "open" ? 15_000 : false
		),
		staleTime: 10_000,
	});
}

/** A drawn round's result: winner, winning ticket and prize. */
function RoundResult({ data }: { data: LotteryParticipants }) {
	const { lottery, winner } = data;
	if (lottery.status !== "drawn") {
		return null;
	}
	return (
		<div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 rounded-md border border-amber-500/30 bg-amber-500/10 p-2.5 text-sm">
			<TrophyIcon
				aria-hidden="true"
				className="size-4 shrink-0 text-amber-600 dark:text-amber-400"
			/>
			{winner ? (
				<>
					<span className="text-muted-foreground">Won by</span>
					<RoundPlayer player={winner} />
					{lottery.winningTicket ? (
						<Badge className="tabular-nums" variant="outline">
							Ticket {padTicket(lottery.winningTicket)}
						</Badge>
					) : null}
				</>
			) : (
				<span className="text-muted-foreground">
					{lottery.rolledOver
						? "No tickets: the pot rolled over to the next round"
						: "No winner"}
				</span>
			)}
			<span className="inline-flex items-center gap-1 font-medium tabular-nums sm:ml-auto">
				{winner ? "Prize" : "Pot"}
				<Credits cents={lottery.pot} />
				<span className="font-normal text-muted-foreground text-xs">
					({countLabel(lottery.itemCount, "item", "items")})
				</span>
			</span>
		</div>
	);
}

function ParticipantRow({
	participant: p,
}: {
	participant: LotteryParticipant;
}) {
	return (
		<li
			className={cn(
				"grid grid-cols-[1.5rem_minmax(0,1fr)_auto] items-center gap-x-3 px-2 py-2",
				p.winner && "bg-amber-500/10",
				p.mine && !p.winner && "bg-primary/5"
			)}
		>
			<span className="text-right text-muted-foreground text-xs tabular-nums">
				{p.rank}
			</span>
			<span className="flex min-w-0 flex-wrap items-center gap-1.5">
				<RoundPlayer player={p.player} />
				{p.winner ? (
					<Badge className="gap-1" variant="secondary">
						<TrophyIcon aria-hidden="true" className="size-3" />
						Winner
					</Badge>
				) : null}
				{p.mine ? <Badge variant="outline">You</Badge> : null}
			</span>
			<span className="text-right text-sm tabular-nums leading-tight">
				<span className="block">
					<Num value={p.tickets} />{" "}
					<span className="text-muted-foreground text-xs">
						{p.tickets === 1 ? "ticket" : "tickets"}
					</span>
				</span>
				<span className="inline-flex items-center gap-1 text-muted-foreground text-xs">
					{p.items > 0 ? (
						<>
							<Credits cents={p.amount} /> in{" "}
							{countLabel(p.items, "item", "items")}
						</>
					) : (
						"no items"
					)}
				</span>
			</span>
		</li>
	);
}

/**
 * Everyone in a lottery round, the most put in first (item value, then
 * tickets); a drawn round leads with its winner and prize. Private players
 * show without name, picture or link.
 */
export function LotteryParticipantsList({
	className,
	lotteryId,
}: {
	className?: string;
	lotteryId: string;
}) {
	const query = useLotteryParticipants(lotteryId);
	const { data } = query;
	if (query.isPending) {
		return (
			<div className={cn("space-y-2", className)}>
				<Skeleton className="h-9" />
				<Skeleton className="h-9" />
				<Skeleton className="h-9" />
			</div>
		);
	}
	if (!data) {
		return (
			<QueryError
				error={query.error}
				onRetry={() => query.refetch()}
				title="Couldn't load the players"
			/>
		);
	}
	const hidden = data.total - data.items.length;
	return (
		<div className={cn("space-y-3", className)}>
			<RoundResult data={data} />
			{data.items.length === 0 ? (
				<p className="py-4 text-center text-muted-foreground text-sm">
					{data.lottery.status === "open"
						? "Nobody is in this round yet. Buy a ticket to be the first."
						: "Nobody played this round."}
				</p>
			) : (
				<>
					<p className="text-muted-foreground text-xs">
						{countLabel(data.total, "player", "players")} ·{" "}
						{countLabel(data.lottery.ticketCount, "ticket", "tickets")} · the
						most put in first
					</p>
					<ol className="divide-y rounded-md border">
						{data.items.map((p) => (
							<ParticipantRow key={p.rank} participant={p} />
						))}
					</ol>
					{hidden > 0 ? (
						<p className="text-center text-muted-foreground text-xs">
							and {countLabel(hidden, "more player", "more players")}
						</p>
					) : null}
				</>
			)}
		</div>
	);
}
