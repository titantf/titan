"use client";

import { Button } from "@hype/ui/components/button";
import { useQuery } from "@tanstack/react-query";
import Link from "next/link";

import { QueryView } from "@/components/site/query-state";
import { api } from "@/lib/api-client";

import { SAMPLE_RECENT_LEDGER } from "./exchange-sample";
import { GiftsPanel } from "./gifts-panel";
import { LedgerRows } from "./ledger-rows";
import { ProfitPanel } from "./profit-panel";
import type { CursorPage, LedgerItem } from "./types";
import { WalletStrip } from "./wallet-strip";

const RECENT = 8;

function RecentHistory() {
	const { data, error, isPending, refetch } = useQuery({
		queryFn: () =>
			api.get<CursorPage<LedgerItem>>("/api/commerce/ledger", {
				limit: RECENT,
			}),
		queryKey: ["commerce", "ledger", "recent"],
	});
	return (
		<section aria-labelledby="history-heading" className="space-y-2">
			<div className="flex flex-wrap items-center justify-between gap-2">
				<h2
					className="font-display text-xl font-extrabold uppercase"
					id="history-heading"
				>
					Latest activity
				</h2>
				<Button
					nativeButton={false}
					render={<Link href="/gems/history" />}
					size="sm"
					variant="secondary"
				>
					Full history
				</Button>
			</div>
			<QueryView
				data={data}
				empty={
					<p className="bg-card text-muted-foreground rounded-xl px-4 py-6 text-sm">
						Nothing has moved in your wallets yet. Rewards, purchases, market
						sales, trades and conversions are listed here as they happen.
					</p>
				}
				error={error}
				errorTitle="Couldn't load your history"
				isEmpty={(page) => page.items.length === 0}
				label="Loading your latest activity"
				loading={isPending}
				onRetry={() => refetch()}
				sample={SAMPLE_RECENT_LEDGER}
			>
				{(page) => <LedgerRows items={page.items} showBalance={false} />}
			</QueryView>
		</section>
	);
}

/**
 * The exchange dashboard: wallets first (the page's one big idea: what you
 * have and where it is heading), then profit, sends and gifts, and the
 * latest wallet activity.
 */
export function ExchangeDashboard() {
	return (
		<div className="space-y-5">
			<WalletStrip />
			<div className="grid items-start gap-5 xl:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
				<div className="space-y-5">
					<ProfitPanel />
					<GiftsPanel />
				</div>
				<RecentHistory />
			</div>
		</div>
	);
}
