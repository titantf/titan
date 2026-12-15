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
import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogFooter,
	DialogHeader,
	DialogTitle,
} from "@hype/ui/components/dialog";
import { Input } from "@hype/ui/components/input";
import { Label } from "@hype/ui/components/label";
import { Skeleton } from "@hype/ui/components/skeleton";
import { cn } from "@hype/ui/lib/utils";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { useRef, useState } from "react";
import { Coin3D } from "@/components/core/coin/coin-3d";
import { creditsToastIcon } from "@/components/core/credits-toast";
import { RollingNumber } from "@/components/core/micro/rolling-number";
import { Num } from "@/components/core/num";
import { QueryError } from "@/components/site/query-state";
import { useInvalidateMe, useMe } from "@/hooks/use-me";
import { api } from "@/lib/api-client";
import { formatCredits, formatCreditsFull, formatNumber } from "@/lib/format";
import { LOTTERY_KEY } from "@/lib/live/query-keys";
import { livePoll } from "@/lib/query-policy";
import { toast } from "@/lib/toast";
import { Countdown } from "./countdown";
import { formatDateTime, maxTicketPurchase, padTicket } from "./format";
import { ItemTile } from "./item-tile";
import { StakeItemPicker, useInvalidateStakeItems } from "./stake-item-picker";
import type { BuyTicketsResult, LotteryView } from "./types";

/** Tickets per grid page (2,000-number grid → 10 pages; ~50 rows on a phone). */
const PAGE = 200;

function ContributeDialog({
	lotteryId,
	open,
	onOpenChange,
}: {
	lotteryId: string;
	open: boolean;
	onOpenChange: (open: boolean) => void;
}) {
	const queryClient = useQueryClient();
	const invalidateStakeItems = useInvalidateStakeItems();
	const [selected, setSelected] = useState<string[]>([]);
	const contribute = useMutation({
		mutationFn: () =>
			api.post<{ items: number; pot: number; sum: number }>(
				`/api/casino/lottery/${lotteryId}/contribute`,
				{ itemIds: selected }
			),
		onError: (error) => toast.error(error.message),
		onSuccess: (res) => {
			toast.success("Thank you!", {
				description: `${res.items} items (${formatCredits(res.sum)}) were contributed into this lottery.`,
				icon: creditsToastIcon,
			});
			setSelected([]);
			onOpenChange(false);
			queryClient.invalidateQueries({ queryKey: LOTTERY_KEY });
			invalidateStakeItems();
		},
	});
	return (
		<Dialog onOpenChange={onOpenChange} open={open}>
			<DialogContent className="sm:max-w-2xl">
				<DialogHeader>
					<DialogTitle>Contribute items</DialogTitle>
					<DialogDescription>
						Contributing items to this lottery does not increase your winning
						chances.
					</DialogDescription>
				</DialogHeader>
				{open ? (
					<StakeItemPicker
						from="casino"
						onChange={setSelected}
						selected={selected}
					/>
				) : null}
				<DialogFooter>
					<Button
						disabled={selected.length === 0 || contribute.isPending}
						onClick={() => contribute.mutate()}
					>
						Contribute
					</Button>
				</DialogFooter>
			</DialogContent>
		</Dialog>
	);
}

function AutoBuyDialog({
	open,
	onOpenChange,
	defaultStart,
	luckycoins,
	maxBatch,
	onBuy,
	pending,
}: {
	open: boolean;
	onOpenChange: (open: boolean) => void;
	defaultStart: number;
	luckycoins: number;
	maxBatch: number;
	onBuy: (start: number, amount: number) => void;
	pending: boolean;
}) {
	const [amount, setAmount] = useState("");
	const [start, setStart] = useState("");
	const startValue = Number(start || defaultStart);
	const amountValue = Number(amount);
	const valid =
		Number.isInteger(amountValue) &&
		amountValue > 0 &&
		Number.isInteger(startValue) &&
		startValue > 0;
	return (
		<Dialog onOpenChange={onOpenChange} open={open}>
			<DialogContent>
				<DialogHeader>
					<DialogTitle>How many tickets to automatically buy?</DialogTitle>
					<DialogDescription>
						Buys consecutive ticket numbers from the starting number you choose.
						Numbers someone else already owns are skipped.
					</DialogDescription>
				</DialogHeader>
				<div className="grid gap-3 sm:grid-cols-2">
					<div className="space-y-1.5">
						<Label htmlFor="autobuy-amount">Number of tickets</Label>
						<Input
							id="autobuy-amount"
							inputMode="numeric"
							onChange={(e) => setAmount(e.target.value.replace(/\D/g, ""))}
							placeholder="100"
							value={amount}
						/>
					</div>
					<div className="space-y-1.5">
						<Label htmlFor="autobuy-start">Starting ticket number</Label>
						<Input
							id="autobuy-start"
							inputMode="numeric"
							onChange={(e) => setStart(e.target.value.replace(/\D/g, ""))}
							placeholder={String(defaultStart)}
							value={start}
						/>
					</div>
				</div>
				<DialogFooter>
					<Button
						onClick={() =>
							setAmount(String(maxTicketPurchase(luckycoins, maxBatch)))
						}
						type="button"
						variant="outline"
					>
						Maximum tickets
					</Button>
					<Button
						disabled={!valid || pending}
						onClick={() => onBuy(startValue, amountValue)}
					>
						Buy
					</Button>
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
		onError: (error) => toast.error(error.message),
		onSuccess: (res, input) => {
			if (input.amount === 1) {
				if (res.purchased.length === 1) {
					toast.success(`Ticket ${padTicket(input.start)} purchased.`);
				} else {
					toast.error(
						`Ticket ${padTicket(input.start)} was already purchased.`
					);
				}
			} else {
				toast.success(
					`${formatNumber(res.purchased.length)} lottery tickets purchased (${formatNumber(res.taken.length)} failed)`
				);
				setAutoOpen(false);
			}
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
	const pages = Math.ceil((view.grid.end - view.grid.start + 1) / PAGE);
	const from = view.grid.start + page * PAGE;
	const to = Math.min(view.grid.end, from + PAGE - 1);

	return (
		<div className="space-y-4">
			<div className="grid gap-4 lg:grid-cols-[1fr_20rem]">
				<Card>
					<CardHeader>
						<CardTitle>
							Lottery #<Num value={view.lottery.number} />
						</CardTitle>
						<CardDescription>
							<Num value={view.lottery.itemCount} /> items · draws on{" "}
							{formatDateTime(view.lottery.drawAt)} (in{" "}
							<Countdown endedLabel="drawing…" to={view.lottery.drawAt} />)
						</CardDescription>
						<CardAction className="flex gap-2">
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
								No items in the pot yet. Contribute some, or wait for coinflip
								house cuts to roll in.
							</p>
						) : (
							<div className="flex flex-wrap gap-1.5">
								{view.items.map((item) => (
									<ItemTile item={item} key={item.id} size="sm" />
								))}
							</div>
						)}
					</CardContent>
				</Card>
				<Card>
					<CardHeader>
						<CardTitle className="flex items-center gap-2 font-mono text-2xl tabular-nums">
							{signedIn ? (
								<>
									<Coin3D currency="luckycoins" size={30} />
									<RollingNumber value={luckycoins} />
								</>
							) : (
								"—"
							)}
						</CardTitle>
						<CardDescription>
							{signedIn
								? "Lucky coins (1 per ticket)"
								: "Sign in to buy tickets"}
						</CardDescription>
					</CardHeader>
					<CardContent className="space-y-2 text-sm">
						<p>
							You have{" "}
							<span className="font-mono">{view.chance.toFixed(2)}%</span>{" "}
							chance of winning
						</p>
						<p className="text-muted-foreground">
							<Num value={view.myTickets} /> of{" "}
							<Num value={view.lottery.ticketCount} /> tickets are yours.
						</p>
						<p className="text-muted-foreground text-xs">
							Lucky coins reset to zero after every draw.
						</p>
						<div className="flex gap-3 pt-1 text-xs">
							<Link className="hover:underline" href="/arcade/lottery/history">
								History
							</Link>
							<Link
								className="hover:underline"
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
						Click a ticket number to buy it. These are the numbers available
						now; later numbers open up once these are bought.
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
									className={cn(
										"h-8 rounded border font-mono text-xs tabular-nums transition-colors",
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
									{padTicket(n)}
								</button>
							);
						})}
					</div>
				</CardContent>
			</Card>

			<ContributeDialog
				lotteryId={view.lottery.id}
				onOpenChange={setContributeOpen}
				open={contributeOpen}
			/>
			<AutoBuyDialog
				defaultStart={view.grid.start}
				luckycoins={luckycoins}
				maxBatch={view.rules.maxBatch}
				onBuy={(start, amount) => buy.mutate({ amount, start })}
				onOpenChange={setAutoOpen}
				open={autoOpen}
				pending={buy.isPending}
			/>
		</div>
	);
}
