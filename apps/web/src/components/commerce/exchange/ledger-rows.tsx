"use client";

import { cn } from "@hype/ui/lib/utils";
import { TicketIcon } from "lucide-react";
import type { Route } from "next";
import Link from "next/link";

import { CurrencyIcon } from "@/components/core/currency-icon";
import { RelativeTime } from "@/components/site/relative-time";

import {
	CURRENCY_LABELS,
	formatAmount,
	formatSigned,
	LEDGER_GROUP_LABELS,
	signTone,
} from "./ledger-format";
import type { LedgerItem } from "./types";

function RowIcon({ currency }: { currency: LedgerItem["currency"] }) {
	if (currency === "tokens") {
		return <TicketIcon aria-hidden="true" className="size-4 shrink-0" />;
	}
	return <CurrencyIcon className="size-4" currency={currency} />;
}

/** Whose row it is (the whole economy's ledger): a link to their ledger. */
function RowPlayer({ player }: { player: NonNullable<LedgerItem["player"]> }) {
	return (
		<span className="flex min-w-0 items-center gap-1">
			<Link
				className="truncate font-medium text-foreground hover:underline"
				href={`/admin/commerce/ledger/${player.id}` as Route}
			>
				{player.name || "No name"}
			</Link>
			{player.country ? (
				<span className="truncate">{player.country}</span>
			) : null}
		</span>
	);
}

/**
 * Ledger rows: what happened in plain words (a link to where it came from
 * when that page exists), its group, when, the signed amount and the balance
 * after it. Rows of many players (the whole economy) also name the player.
 * Rows are told apart by space and a hover fill, not by rules.
 */
export function LedgerRows({
	items,
	showBalance = true,
}: {
	items: LedgerItem[];
	showBalance?: boolean;
}) {
	return (
		<ul className="rounded-xl bg-card p-1.5">
			{items.map((item) => (
				<li
					className="flex items-center gap-3 rounded-lg px-2.5 py-2 hover:bg-tint"
					key={item.id}
				>
					<div className="min-w-0 flex-1">
						<p className="truncate font-medium text-sm" title={item.text}>
							{item.href ? (
								<Link
									className="underline decoration-muted-foreground/40 underline-offset-4 hover:decoration-current"
									href={item.href as Route}
								>
									{item.text}
								</Link>
							) : (
								item.text
							)}
						</p>
						<p className="flex flex-wrap items-center gap-x-2 text-muted-foreground text-xs">
							{item.player ? <RowPlayer player={item.player} /> : null}
							<span className="rounded-md bg-tint px-1.5 py-0.5">
								{LEDGER_GROUP_LABELS[item.group]}
							</span>
							<RelativeTime date={item.createdAt} withTitle />
						</p>
					</div>
					<div className="shrink-0 text-right">
						<p
							className={cn(
								"flex items-center justify-end gap-1 font-medium text-sm tabular-nums",
								signTone(item.delta)
							)}
						>
							<RowIcon currency={item.currency} />
							<span>
								{formatSigned(item.currency, item.delta)}
								<span className="sr-only">
									{" "}
									{CURRENCY_LABELS[item.currency]}
								</span>
							</span>
						</p>
						{showBalance ? (
							<p className="text-muted-foreground text-xs tabular-nums">
								Balance {formatAmount(item.currency, item.balanceAfter)}
							</p>
						) : null}
					</div>
				</li>
			))}
		</ul>
	);
}
