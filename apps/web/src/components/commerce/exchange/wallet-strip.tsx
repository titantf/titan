"use client";

import { cn } from "@hype/ui/lib/utils";
import { useQuery } from "@tanstack/react-query";
import {
	ArrowDownRightIcon,
	ArrowUpRightIcon,
	MinusIcon,
	TicketIcon,
} from "lucide-react";

import { CurrencyIcon } from "@/components/core/currency-icon";
import { QueryView } from "@/components/site/query-state";
import { api } from "@/lib/api-client";

import { SAMPLE_WALLETS } from "./exchange-sample";
import {
	CURRENCY_LABELS,
	formatAmount,
	formatSigned,
	signTone,
} from "./ledger-format";
import { Sparkline } from "./sparkline";
import type { WalletCurrency, WalletsOverview, WalletView } from "./types";

const NOTES: Partial<Record<WalletCurrency, string>> = {
	luckycoins: "Reset every Saturday at 16:00 UTC",
	tokens: "Collect 7 for bonus loot",
};

function WalletIcon({ currency }: { currency: WalletCurrency }) {
	if (currency === "tokens") {
		return <TicketIcon aria-hidden="true" className="size-4" />;
	}
	return <CurrencyIcon className="size-4" currency={currency} />;
}

function Change({ wallet }: { wallet: WalletView }) {
	const { change24h, currency } = wallet;
	if (change24h === 0) {
		return (
			<p className="text-muted-foreground flex items-center gap-1 text-sm">
				<MinusIcon aria-hidden="true" className="size-3.5" />
				No change in 24 hours
			</p>
		);
	}
	const Icon = change24h > 0 ? ArrowUpRightIcon : ArrowDownRightIcon;
	return (
		<p className="flex flex-wrap items-center gap-x-1 text-sm">
			<span
				className={cn(
					"inline-flex items-center gap-0.5 font-medium tabular-nums",
					signTone(change24h)
				)}
			>
				<Icon aria-hidden="true" className="size-3.5" />
				{formatSigned(currency, change24h)}
			</span>
			<span className="text-muted-foreground">in 24 hours</span>
		</p>
	);
}

function WalletTile({ wallet, days }: { wallet: WalletView; days: number }) {
	const { currency, series } = wallet;
	const low = Math.min(...series);
	const high = Math.max(...series);
	const start = series[0] ?? wallet.balance;
	return (
		<li className="bg-card flex min-w-0 flex-col gap-2 rounded-xl p-4">
			<div className="text-muted-foreground flex items-center gap-1.5 text-sm font-medium">
				<WalletIcon currency={currency} />
				{CURRENCY_LABELS[currency]}
			</div>
			<p
				className="font-display truncate text-[clamp(1.5rem,7vw,2rem)] leading-none font-extrabold uppercase tabular-nums"
				title={formatAmount(currency, wallet.balance)}
			>
				{formatAmount(currency, wallet.balance)}
			</p>
			<Change wallet={wallet} />
			<Sparkline className="mt-1" series={series} />
			<p className="sr-only">
				Over {days} days the balance was between {formatAmount(currency, low)}{" "}
				and {formatAmount(currency, high)}.
			</p>
			<div className="text-muted-foreground flex justify-between gap-2 text-xs tabular-nums">
				<span>
					{days} days ago {formatAmount(currency, start)}
				</span>
				<span>Today</span>
			</div>
			{NOTES[currency] ? (
				<p className="text-muted-foreground text-xs">{NOTES[currency]}</p>
			) : null}
		</li>
	);
}

/** The wallets of the exchange dashboard: balance, 24 hour change, 30 day line. */
export function WalletStrip() {
	const { data, error, isPending, refetch } = useQuery({
		queryFn: () => api.get<WalletsOverview>("/api/commerce/wallets"),
		queryKey: ["commerce", "wallets"],
	});
	return (
		<section aria-labelledby="wallets-heading">
			<h2 className="sr-only" id="wallets-heading">
				Wallets
			</h2>
			<QueryView
				data={data}
				error={error}
				errorTitle="Couldn't load your wallets"
				label="Loading your wallets"
				loading={isPending}
				onRetry={() => refetch()}
				sample={SAMPLE_WALLETS}
			>
				{(overview) => (
					<ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
						{overview.wallets.map((wallet) => (
							<WalletTile
								days={overview.days}
								key={wallet.currency}
								wallet={wallet}
							/>
						))}
					</ul>
				)}
			</QueryView>
		</section>
	);
}
