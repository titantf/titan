"use client";

import { cn } from "@hype/ui/lib/utils";
import { useQuery } from "@tanstack/react-query";
import type { Route } from "next";
import Link from "next/link";

import { CurrencyAmount } from "@/components/core/currency-amount";
import { QueryView } from "@/components/site/query-state";
import { api } from "@/lib/api-client";
import { TAP_TALL } from "@/lib/tap-area";

import { SAMPLE_PROFIT } from "./exchange-sample";
import {
	CURRENCY_LABELS,
	LEDGER_GROUP_LABELS,
	signTone,
} from "./ledger-format";
import { SignedAmount } from "./signed-amount";
import type { ProfitCurrency, ProfitReport } from "./types";

/** The two currencies a player can turn into each other and trade with. */
const SHOWN = ["credits", "gems"] as const;

function GroupBars({ line }: { line: ProfitCurrency }) {
	const largest = Math.max(...line.groups.map((g) => Math.abs(g.net)), 1);
	return (
		<ul className="space-y-1.5">
			{line.groups.map((g) => (
				<li
					className="grid grid-cols-[5.5rem_1fr_auto] items-center gap-2 text-xs"
					key={g.group}
				>
					<span className="truncate text-muted-foreground">
						{LEDGER_GROUP_LABELS[g.group]}
					</span>
					<span
						aria-hidden="true"
						className="h-1.5 overflow-hidden rounded-full bg-tint"
					>
						<span
							className={cn(
								"block h-full rounded-full",
								g.net < 0 ? "bg-destructive" : "bg-success"
							)}
							style={{
								width: `${Math.max(2, (Math.abs(g.net) / largest) * 100)}%`,
							}}
						/>
					</span>
					<span className={cn("font-medium tabular-nums", signTone(g.net))}>
						<SignedAmount currency={line.currency} delta={g.net} />
					</span>
				</li>
			))}
		</ul>
	);
}

function CurrencyProfit({ line }: { line: ProfitCurrency }) {
	const change = line.previousNet === null ? null : line.net - line.previousNet;
	const { trading } = line;
	const traded =
		trading.marketSales !== 0 ||
		trading.marketPurchases !== 0 ||
		trading.tradesPaid !== 0 ||
		trading.tradesReceived !== 0;
	return (
		<div className="min-w-0 space-y-3">
			<div>
				<p className="font-medium text-muted-foreground text-sm">
					Net {CURRENCY_LABELS[line.currency].toLowerCase()}, 7 days
				</p>
				<p
					className={cn(
						"truncate font-display font-extrabold text-[clamp(1.75rem,8vw,2.25rem)] uppercase tabular-nums leading-none",
						signTone(line.net),
						line.net === 0 && "text-foreground"
					)}
				>
					<SignedAmount currency={line.currency} delta={line.net} />
				</p>
				{change === null ? null : (
					<p className="mt-1 text-sm">
						<span className={cn("font-medium tabular-nums", signTone(change))}>
							<SignedAmount currency={line.currency} delta={change} />
						</span>{" "}
						<span className="text-muted-foreground">
							against the 7 days before
						</span>
					</p>
				)}
			</div>
			{line.groups.length > 0 ? (
				<GroupBars line={line} />
			) : (
				<p className="text-muted-foreground text-sm">
					No {CURRENCY_LABELS[line.currency].toLowerCase()} moved in these 7
					days.
				</p>
			)}
			{traded ? (
				<div className="rounded-lg bg-tint px-3 py-2 text-xs">
					<p className="flex items-baseline justify-between gap-2 text-sm">
						<span className="font-medium">Market and trades</span>
						<span
							className={cn("font-medium tabular-nums", signTone(trading.net))}
						>
							<SignedAmount currency={line.currency} delta={trading.net} />
						</span>
					</p>
					<p className="mt-0.5 text-muted-foreground tabular-nums">
						Sold{" "}
						<span className="whitespace-nowrap">
							<CurrencyAmount
								amount={trading.marketSales}
								currency={line.currency}
							/>
							,
						</span>{" "}
						bought{" "}
						<span className="whitespace-nowrap">
							<CurrencyAmount
								amount={trading.marketPurchases}
								currency={line.currency}
							/>
							,
						</span>{" "}
						received in trades{" "}
						<span className="whitespace-nowrap">
							<CurrencyAmount
								amount={trading.tradesReceived}
								currency={line.currency}
							/>
							,
						</span>{" "}
						paid in trades{" "}
						<span className="whitespace-nowrap">
							<CurrencyAmount
								amount={trading.tradesPaid}
								currency={line.currency}
							/>
							.
						</span>
					</p>
				</div>
			) : null}
		</div>
	);
}

/**
 * "Profit (7 days)": net credits and gems, the change against the 7 days
 * before, and where it came from. Only the signed-in player sees their own.
 */
export function ProfitPanel() {
	const { data, error, isPending, refetch } = useQuery({
		queryFn: () =>
			api.get<ProfitReport>("/api/commerce/profit", { range: "7d" }),
		queryKey: ["commerce", "profit", "7d"],
	});
	return (
		<section
			aria-labelledby="profit-heading"
			className="rounded-xl bg-card p-4 sm:p-5"
		>
			<div className="mb-4 flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
				<h2
					className="font-display font-extrabold text-xl uppercase"
					id="profit-heading"
				>
					Profit, last 7 days
				</h2>
				{data?.from ? (
					<Link
						className={`${TAP_TALL} text-muted-foreground text-sm underline-offset-4 hover:underline`}
						href={
							`/bank/history?from=${encodeURIComponent(data.from)}&to=${encodeURIComponent(data.to)}` as Route
						}
					>
						See these 7 days in your history
					</Link>
				) : null}
			</div>
			<QueryView
				data={data}
				empty={
					<p className="text-muted-foreground text-sm">
						Nothing came in or went out of your wallets in the last 7 days.
						Play, sell on the market or convert gems and the numbers show up
						here.
					</p>
				}
				error={error}
				errorTitle="Couldn't load your profit"
				isEmpty={(report) => report.entries === 0}
				label="Loading your profit"
				loading={isPending}
				onRetry={() => refetch()}
				sample={SAMPLE_PROFIT}
			>
				{(report) => (
					<div className="grid gap-6 md:grid-cols-2">
						{report.currencies
							.filter((c) => (SHOWN as readonly string[]).includes(c.currency))
							.map((line) => (
								<CurrencyProfit key={line.currency} line={line} />
							))}
					</div>
				)}
			</QueryView>
			<p className="mt-4 text-muted-foreground text-xs">
				Currency only: items you gave, received, bought or sold are not given a
				value here. Only you can see this. Updated once a minute.
			</p>
		</section>
	);
}
