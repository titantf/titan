"use client";

import type { CasinoItem } from "@hype/contracts/casino";
import { Button } from "@hype/ui/components/button";
import {
	Card,
	CardAction,
	CardContent,
	CardDescription,
	CardHeader,
	CardTitle,
} from "@hype/ui/components/card";
import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogFooter,
	DialogHeader,
	DialogTitle,
} from "@hype/ui/components/dialog";
import { Skeleton } from "@hype/ui/components/skeleton";
import { Spinner } from "@hype/ui/components/spinner";
import { cn } from "@hype/ui/lib/utils";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { useRef, useState } from "react";
import { Coin3D } from "@/components/core/coin/coin-3d";
import { creditsToastIcon } from "@/components/core/credits-toast";
import { RollingNumber } from "@/components/core/micro/rolling-number";
import { Num } from "@/components/core/num";
import { ViewerDate } from "@/components/core/viewer-date";
import { ItemTile } from "@/components/items/item-tile";
import { QueryError } from "@/components/site/query-state";
import { useInvalidateMe, useMe } from "@/hooks/use-me";
import { api } from "@/lib/api-client";
import { formatCredits, formatCreditsFull } from "@/lib/format";
import { LOTTERY_KEY } from "@/lib/live/query-keys";
import { livePoll } from "@/lib/query-policy";
import { TAP_TALL } from "@/lib/tap-area";
import { toast } from "@/lib/toast";
import { Countdown } from "./countdown";
import { countLabel, padTicket, ticketsMessage } from "./format";
import { AutoBuyDialog, useRandomTickets } from "./lottery-auto-buy";
import { CONTRIBUTION, itemsLine, picksAfterRefusal } from "./pick-limit";
import { QuickItemPick } from "./quick-stake-bar";
import { StakePicker, useInvalidateStakeItems } from "./stake-picker";
import { priceLine } from "./stake-price";
import type { BuyTicketsResult, LotteryView } from "./types";
import "@/arcade.css";

/** Tickets per grid page (2,000-number grid → 10 pages; ~50 rows on a phone). */
const PAGE = 200;

function ContributeDialog({
	lotteryId,
	maxItems,
	open,
	onOpenChange,
}: {
	lotteryId: string;
	/** Items one contribution can hold (the server's limit). */
	maxItems: number;
	open: boolean;
	onOpenChange: (open: boolean) => void;
}) {
	const queryClient = useQueryClient();
	const invalidateStakeItems = useInvalidateStakeItems();
	const [selected, setSelected] = useState<CasinoItem[]>([]);
	const contribute = useMutation({
		mutationFn: () =>
			api.post<{ items: number; pot: number; sum: number }>(
				`/api/casino/lottery/${lotteryId}/contribute`,
				{ itemIds: selected.map((item) => item.id) }
			),
		onError: (error) => {
			toast.error(error.message);
			setSelected((now) => picksAfterRefusal(now, error));
			queryClient.invalidateQueries({ queryKey: LOTTERY_KEY });
			invalidateStakeItems();
		},
		onSuccess: (res) => {
			toast.success("Thank you!", {
				description: `${countLabel(res.items, "item", "items")} (${formatCredits(res.sum, { unit: true })}) ${res.items === 1 ? "was" : "were"} contributed into this lottery.`,
				icon: creditsToastIcon,
			});
			setSelected([]);
			onOpenChange(false);
			queryClient.invalidateQueries({ queryKey: LOTTERY_KEY });
			invalidateStakeItems();
		},
	});
	const tooMany = selected.length > maxItems;
	return (
		<Dialog onOpenChange={onOpenChange} open={open}>
			<DialogContent className="sm:max-w-3xl">
				<DialogHeader>
					<DialogTitle>Contribute items</DialogTitle>
					<DialogDescription>
						Contributing items to this lottery does not increase your winning
						chances.
					</DialogDescription>
				</DialogHeader>
				{open ? (
					<StakePicker
						extra={<QuickItemPick maxItems={maxItems} onPick={setSelected} />}
						maxItems={maxItems}
						onChange={setSelected}
						picked={selected}
					/>
				) : null}
				<DialogFooter className="sm:items-center">
					<Button
						busy={contribute.isPending}
						disabled={selected.length === 0 || tooMany}
						onClick={() => contribute.mutate()}
					>
						{selected.length > 0
							? `Contribute ${countLabel(selected.length, "item", "items")}`
							: "Contribute"}
					</Button>
					{/* Last in the column so a phone shows it above the button. */}
					<p
						className="text-muted-foreground text-xs sm:order-first sm:mr-auto"
						role={tooMany ? "alert" : undefined}
					>
						{itemsLine(selected.length, maxItems, CONTRIBUTION)}
					</p>
				</DialogFooter>
			</DialogContent>
		</Dialog>
	);
}

export function LotteryGame({ initial }: { initial: LotteryView | null }) {
	const queryClient = useQueryClient();
	const invalidateMe = useInvalidateMe();
	const me = useMe();
	const [contributeOpen, setContributeOpen] = useState(false);
	const [autoOpen, setAutoOpen] = useState(false);
	const [page, setPage] = useState(0);
	const query = useQuery({
		initialData: initial ?? undefined,
		queryFn: () => api.get<LotteryView>("/api/casino/lottery"),
		queryKey: LOTTERY_KEY,
		refetchInterval: livePoll(5000),
		retry: false,
	});
	const view = query.data;
	const random = useRandomTickets(view?.lottery.id, () => setAutoOpen(false));
	// Tickets that were already mine when the page opened: only ones bought
	// after that are stamped.
	const mineAtOpen = useRef<Set<number> | null>(null);
	if (view && mineAtOpen.current === null) {
		mineAtOpen.current = new Set(
			view.grid.taken.filter((t) => t.mine).map((t) => t.ticket)
		);
	}
	const buy = useMutation({
		mutationFn: (input: { start: number; amount: number }) =>
			api.post<BuyTicketsResult>(
				`/api/casino/lottery/${view?.lottery.id}/tickets`,
				input
			),
		onError: (error) => {
			toast.error(error.message);
			// Without an answer the tickets can be bought all the same.
			queryClient.invalidateQueries({ queryKey: LOTTERY_KEY });
			invalidateMe();
		},
		onSuccess: (res, input) => {
			const { bought, text } = ticketsMessage(input, res);
			if (bought) {
				toast.success(text);
			} else {
				toast.error(text);
			}
			// Also after one ticket: a second press would buy the next number.
			setAutoOpen(false);
			queryClient.invalidateQueries({ queryKey: LOTTERY_KEY });
			invalidateMe();
		},
	});

	if (!view) {
		return query.error ? (
			<QueryError
				error={query.error}
				onRetry={() => query.refetch()}
				title="Couldn't load the lottery"
			/>
		) : (
			<Skeleton className="h-[32rem]" />
		);
	}
	const signedIn = Boolean(me.data);
	const luckycoins = me.data?.balances.luckycoins ?? view.luckycoins ?? 0;
	const taken = new Map(view.grid.taken.map((t) => [t.ticket, t.mine]));
	/** The one ticket being bought now; Auto buy shows it on its own button. */
	const buying =
		buy.isPending && buy.variables.amount === 1 ? buy.variables.start : null;
	const pages = Math.ceil((view.grid.end - view.grid.start + 1) / PAGE);
	const from = view.grid.start + page * PAGE;
	const to = Math.min(view.grid.end, from + PAGE - 1);

	return (
		<div className="space-y-4">
			<div className="grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,1fr)_20rem]">
				<Card>
					<CardHeader>
						<CardTitle>
							Lottery #<Num value={view.lottery.number} />
						</CardTitle>
						<CardDescription className="max-sm:col-span-full max-sm:row-start-2">
							<Num value={view.lottery.itemCount} />{" "}
							{view.lottery.itemCount === 1 ? "item" : "items"} · draws on{" "}
							<ViewerDate at={view.lottery.drawAt} format="time" /> (in{" "}
							<Countdown endedLabel="drawing…" to={view.lottery.drawAt} />)
						</CardDescription>
						<CardAction className="flex gap-2 max-sm:row-span-1">
							<Button
								disabled={!signedIn}
								onClick={() => setAutoOpen(true)}
								size="sm"
								variant="outline"
							>
								Auto buy
							</Button>
							<Button
								disabled={!signedIn}
								onClick={() => setContributeOpen(true)}
								size="sm"
							>
								Contribute
							</Button>
						</CardAction>
					</CardHeader>
					<CardContent className="space-y-4">
						<p className="flex items-center gap-3 font-mono font-semibold text-5xl tabular-nums">
							<Coin3D size={44} />
							<RollingNumber
								format={formatCredits}
								full={formatCreditsFull}
								value={view.lottery.pot}
							/>
							<span className="sr-only"> credits</span>
						</p>
						{view.items.length === 0 ? (
							<p className="text-muted-foreground text-sm">
								No items in the pot yet. Be the first to contribute some.
							</p>
						) : (
							<div className="flex flex-wrap gap-1.5">
								{view.items.map((item) => (
									<ItemTile
										extra={priceLine(item)}
										item={item}
										key={item.id}
										size={48}
									/>
								))}
							</div>
						)}
					</CardContent>
				</Card>
				<Card>
					<CardHeader>
						{signedIn ? (
							<CardTitle className="flex items-center gap-2 font-mono text-2xl tabular-nums">
								<Coin3D currency="luckycoins" size={30} />
								<RollingNumber value={luckycoins} />
							</CardTitle>
						) : (
							<CardTitle>Sign in to buy tickets</CardTitle>
						)}
						<CardDescription>
							{signedIn
								? "Lucky coins (1 per ticket)"
								: "One lucky coin buys one ticket."}
						</CardDescription>
					</CardHeader>
					<CardContent className="space-y-2 text-sm">
						{signedIn ? (
							<>
								<p>
									You have{" "}
									<span className="font-mono">{view.chance.toFixed(2)}%</span>{" "}
									chance of winning
								</p>
								<p className="text-muted-foreground">
									<Num value={view.myTickets} /> of{" "}
									<Num value={view.lottery.ticketCount} />{" "}
									{view.lottery.ticketCount === 1
										? "ticket is yours."
										: "tickets are yours."}
								</p>
							</>
						) : (
							<p className="text-muted-foreground">
								<Num value={view.lottery.ticketCount} />{" "}
								{view.lottery.ticketCount === 1 ? "ticket" : "tickets"} in the
								draw so far.
							</p>
						)}
						<p className="text-muted-foreground text-xs">
							Lucky coins reset to zero after every draw.
						</p>
						<div className="flex gap-3 pt-1 text-xs">
							<Link
								className={cn(TAP_TALL, "hover:underline")}
								href="/arcade/lottery/history"
							>
								History
							</Link>
							<Link
								className={cn(TAP_TALL, "hover:underline")}
								href={`/arcade/lottery/fair?hash=${view.lottery.serverSeedHash}`}
							>
								Provably fair
							</Link>
						</div>
					</CardContent>
				</Card>
			</div>

			<Card>
				<CardHeader>
					<CardTitle>Buy tickets</CardTitle>
					<CardDescription>
						Pick a ticket number to buy it. These are the numbers available now;
						later numbers open up once these are bought.
					</CardDescription>
				</CardHeader>
				<CardContent className="space-y-3">
					{pages > 1 ? (
						<div className="flex flex-wrap gap-1">
							{Array.from({ length: pages }, (_, i) => {
								const pStart = view.grid.start + i * PAGE;
								return (
									<Button
										className="font-mono"
										key={pStart}
										onClick={() => setPage(i)}
										size="sm"
										variant={i === page ? "default" : "outline"}
									>
										{padTicket(pStart)}
									</Button>
								);
							})}
						</div>
					) : null}
					<div className="grid grid-cols-[repeat(auto-fill,minmax(4.5rem,1fr))] gap-1">
						{Array.from({ length: to - from + 1 }, (_, i) => {
							const n = from + i;
							const owner = taken.get(n);
							const isTaken = owner !== undefined;
							return (
								<button
									aria-busy={n === buying}
									className={cn(
										"h-8 pointer-coarse:h-11 rounded border font-mono text-xs tabular-nums transition-colors",
										owner === true &&
											"border-success/50 bg-success/10 text-success",
										owner === true &&
											!mineAtOpen.current?.has(n) &&
											"ticket-stamp",
										owner === false &&
											"cursor-not-allowed text-muted-foreground/40",
										!isTaken && "hover:border-foreground hover:bg-accent"
									)}
									disabled={
										isTaken || !signedIn || luckycoins < 1 || buy.isPending
									}
									key={n}
									onClick={() => buy.mutate({ amount: 1, start: n })}
									type="button"
								>
									{n === buying ? <Spinner className="mx-auto" /> : null}
									{n === buying ? null : padTicket(n)}
								</button>
							);
						})}
					</div>
				</CardContent>
			</Card>

			<ContributeDialog
				lotteryId={view.lottery.id}
				maxItems={view.rules.maxItems}
				onOpenChange={setContributeOpen}
				open={contributeOpen}
			/>
			<AutoBuyDialog
				defaultStart={view.grid.start}
				luckycoins={luckycoins}
				maxBatch={view.rules.maxBatch}
				onBuy={(start, amount, done) =>
					buy.mutate({ amount, start }, { onSuccess: done })
				}
				onOpenChange={setAutoOpen}
				onRandom={(count) => random.mutate(count)}
				open={autoOpen}
				pending={buy.isPending || random.isPending}
			/>
		</div>
	);
}
