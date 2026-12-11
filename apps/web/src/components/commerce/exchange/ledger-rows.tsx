"use client";

import { cn } from "@hype/ui/lib/utils";
import { TicketIcon } from "lucide-react";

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

/**
 * Wallet history rows: what happened in plain words, its group, when, the
 * signed amount and the balance after it. Rows are told apart by space and a
 * hover fill, not by rules.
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
							{item.text}
						</p>
						<p className="flex flex-wrap items-center gap-x-2 text-muted-foreground text-xs">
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
