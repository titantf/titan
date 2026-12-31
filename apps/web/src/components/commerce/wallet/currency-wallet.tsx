"use client";

import { REWARD_TICKET_DEFAULTS } from "@hype/contracts/reward-ticket-limits";
import { cn } from "@hype/ui/lib/utils";
import { useQuery } from "@tanstack/react-query";
import type { Route } from "next";
import dynamic from "next/dynamic";
import { useId, useState } from "react";

import { CurrencyIcon } from "@/components/core/currency-icon";
import { usePlayerSettings } from "@/components/core/use-player-settings";
import { TitanMark } from "@/components/site/logo";
import { QueryView } from "@/components/site/query-state";
import { useMe } from "@/hooks/use-me";
import { api } from "@/lib/api-client";
import {
	formatCredits,
	formatCreditsFull,
	formatNumber,
	formatNumberFull,
} from "@/lib/format";
import { TAP_TALL } from "@/lib/tap-area";

import { SAMPLE_WALLETS } from "../exchange/exchange-sample";
import { formatSigned, WALLET_CURRENCIES } from "../exchange/ledger-format";
import type {
	WalletCurrency,
	WalletsOverview,
	WalletView,
} from "../exchange/types";
import { useExtraCards } from "./extra-cards";
import { LEATHERS, type PocketCard, PocketWallet } from "./pocket-wallet";
import { PocketWalletBlock } from "./pocket-wallet-block";
import { type CardAction, WalletCardBody } from "./wallet-card-body";
import "@/pocket-wallet.css";

const LeatherChoice = dynamic(
	() => import("./leather-choice").then((m) => m.LeatherChoice),
	{ ssr: false }
);

const history = (currency: WalletCurrency) =>
	`/bank/history?currency=${currency}` as Route;

/**
 * Each currency's card: its colour, its name, how its amounts are written
 * (the site's number rule, as in the balance chip) and where it is spent.
 */
const KINDS: Record<
	WalletCurrency,
	{
		actions: CardAction[];
		color: string;
		format: (n: number) => string;
		full: (n: number) => string;
		name: string;
		note?: string;
	}
> = {
	credits: {
		actions: [
			{ href: "/shop" as Route, label: "Shop" },
			{ href: history("credits"), label: "History" },
		],
		color: "#8a5d12",
		format: formatCredits,
		full: formatCreditsFull,
		name: "Credits",
	},
	gems: {
		actions: [
			{ href: "/bank" as Route, label: "Bank" },
			{ href: history("gems"), label: "History" },
		],
		color: "#1f4f9a",
		format: formatNumber,
		full: formatNumberFull,
		name: "Gems",
	},
	luckycoins: {
		actions: [
			{ href: "/arcade" as Route, label: "Arcade" },
			{ href: history("luckycoins"), label: "History" },
		],
		color: "#17663f",
		format: formatNumber,
		full: formatNumberFull,
		name: "Lucky coins",
		note: "Resets Saturday 16:00 UTC",
	},
	tickets: {
		actions: [
			{ href: "/inventory/tickets" as Route, label: "Redeem" },
			{ href: history("tickets"), label: "History" },
		],
		color: "#8a2a4f",
		format: formatNumber,
		full: formatNumberFull,
		name: "Reward tickets",
		note: `${REWARD_TICKET_DEFAULTS.redeemCost} tickets = ${REWARD_TICKET_DEFAULTS.redeemDays} days of Titan+`,
	},
};

const DAYS = 30;

const EMPTY: WalletsOverview = {
	days: DAYS,
	wallets: WALLET_CURRENCIES.map((currency) => ({
		balance: 0,
		change24h: 0,
		currency,
		series: [],
	})),
};

const sign = (n: number): -1 | 0 | 1 => {
	if (n === 0) {
		return 0;
	}
	return n > 0 ? 1 : -1;
};

function card(
	wallet: WalletView,
	days: number,
	onNavigate?: () => void
): PocketCard {
	const kind = KINDS[wallet.currency];
	const { balance, change24h } = wallet;
	const high = Math.max(balance, ...wallet.series);
	const full = kind.full(balance);
	return {
		body: (
			<WalletCardBody
				actions={kind.actions}
				figures={{
					balance: kind.format(balance),
					balanceFull: full,
					change: formatSigned(wallet.currency, change24h),
					changeSign: sign(change24h),
					days,
					high: kind.format(high),
					ratio: high > 0 ? balance / high : 0,
					series: wallet.series,
				}}
				note={kind.note}
				onNavigate={onNavigate}
			/>
		),
		color: kind.color,
		head: (
			<>
				<CurrencyIcon className="pw-icon" currency={wallet.currency} />
				<span className="pw-name">{kind.name}</span>
				<span className="pw-short" title={full}>
					{kind.format(balance)}
				</span>
			</>
		),
		id: wallet.currency,
		name: kind.name,
		summary: `${kind.name} card, ${full}`,
	};
}

/** Every wallet in the API's order, a missing one as zero. */
const ordered = (overview: WalletsOverview): WalletView[] =>
	WALLET_CURRENCIES.map(
		(currency) =>
			overview.wallets.find((wallet) => wallet.currency === currency) ?? {
				balance: 0,
				change24h: 0,
				currency,
				series: [],
			}
	);

/** The bottom of a popover or a phone's sheet may be out of view. */
function bringIntoView(node: HTMLElement | null) {
	node?.scrollIntoView({ block: "nearest" });
}

/** "Change the leather": its picker opens here, under the wallet (#1525). */
function ChangeLeather() {
	const [open, setOpen] = useState(false);
	const id = useId();
	return (
		<div className="mt-2 text-center text-muted-foreground text-xs">
			<button
				aria-controls={open ? id : undefined}
				aria-expanded={open}
				className={`${TAP_TALL} underline-offset-4 hover:text-foreground hover:underline`}
				onClick={() => setOpen((old) => !old)}
				type="button"
			>
				Change the leather
			</button>
			{open ? (
				<div
					className="flex min-h-11 items-center justify-center gap-3 pt-2"
					id={id}
					ref={bringIntoView}
				>
					<LeatherChoice />
				</div>
			) : null}
		</div>
	);
}

/**
 * The viewer's wallet as cards in leather (#968): credits, gems, lucky coins
 * and reward tickets from `GET /api/commerce/wallets`, then XP
 * (extra-cards.tsx). Daily tokens are retired (#1000). On the Gems overview,
 * the ledger and behind the balance chip. Signed out, every card reads 0;
 * nothing is ever made up. The leather is the player's
 * "Wallet leather" setting (onyx unless they pick another).
 */
export function CurrencyWallet({
	className,
	onNavigate,
}: {
	className?: string;
	/** Called when a link on a card is followed (closes a popover). */
	onNavigate?: () => void;
}) {
	const { data: me, isPending: mePending } = useMe();
	const signedIn = Boolean(me);
	const wallets = useQuery({
		enabled: signedIn,
		queryFn: () => api.get<WalletsOverview>("/api/commerce/wallets"),
		queryKey: ["commerce", "wallets"],
	});
	const settings = usePlayerSettings({ enabled: signedIn });
	const extra = useExtraCards(me, onNavigate);
	const pick = Number(settings.data?.values.walletLeather ?? 0);
	const leather = LEATHERS[pick] ?? "onyx";
	const data = signedIn ? wallets.data : EMPTY;
	return (
		<section aria-label="Wallet" className={cn("pw-frame", className)}>
			<QueryView
				data={mePending ? undefined : data}
				error={signedIn ? wallets.error : null}
				errorTitle="Couldn't load your wallet"
				label="Loading your wallet"
				loading={mePending || (signedIn && wallets.isPending)}
				onRetry={() => wallets.refetch()}
				sample={SAMPLE_WALLETS}
			>
				{(overview, isSample) =>
					isSample ? (
						<PocketWalletBlock
							count={WALLET_CURRENCIES.length + extra.length}
						/>
					) : (
						<PocketWallet
							cards={[
								...ordered(overview).map((wallet) =>
									card(wallet, overview.days, onNavigate)
								),
								...extra,
							]}
							label="Your wallet: drag a card up or press its name to pull it out"
							leather={leather}
							stamp={<TitanMark className="h-full" small />}
						/>
					)
				}
			</QueryView>
			{signedIn && wallets.data ? <ChangeLeather /> : null}
		</section>
	);
}
