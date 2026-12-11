"use client";

import { LockIcon } from "lucide-react";

import { CreditsIcon } from "@/components/core/currency-icon";
import { describeSide } from "@/components/market/offer-summary";
import { formatCredits } from "@/lib/format";
import type { TradeState } from "./trade-machine";
import { confirmOpensIn } from "./trade-machine";
import { estimateOffer } from "./trade-safety";
import type { LiveTradeSession } from "./types";
import { otherSeat } from "./types";

/**
 * The final review, in words: what leaves, what arrives, and what Confirm
 * does. It takes the inventory's place while the table above is locked and
 * lists every item by name.
 */
export function ReviewPanel({
	now,
	session,
	trade,
}: {
	now: number;
	session: LiveTradeSession;
	trade: TradeState;
}) {
	const { you } = session;
	const them = otherSeat(you);
	const partner = session.players[them].name;
	const give = trade.sides[you];
	const get = trade.sides[them];
	const wait = confirmOpensIn(trade, now);
	const rows = [
		{
			label: "You give",
			seat: you,
			text: describeSide(give),
			value: estimateOffer(give, session.items).total,
		},
		{
			label: "You get",
			seat: them,
			text: describeSide(get),
			value: estimateOffer(get, session.items).total,
		},
	];
	return (
		<section
			aria-labelledby="trade-review-title"
			className="bg-card overflow-hidden rounded-2xl border"
		>
			<div className="flex min-h-12 items-center gap-2 border-b px-3 py-2 sm:px-4">
				<LockIcon aria-hidden="true" className="text-muted-foreground size-4" />
				<h2 className="text-sm font-semibold" id="trade-review-title">
					Final review
				</h2>
				<span className="text-muted-foreground text-xs">
					{wait > 0 ? "Confirm unlocks in a moment" : "Confirm is unlocked"}
				</span>
			</div>
			<dl className="divide-y">
				{rows.map((row) => (
					<div
						className="flex items-baseline justify-between gap-4 px-3 py-3 sm:px-4"
						data-team={row.seat}
						key={row.label}
					>
						<div className="min-w-0">
							<dt className="trade-team-text text-xs font-semibold tracking-wide uppercase">
								{row.label}
							</dt>
							<dd className="font-medium">{row.text}</dd>
						</div>
						<dd className="shrink-0 text-right">
							<span className="font-display inline-flex items-center gap-1 text-2xl leading-none font-extrabold tabular-nums">
								<CreditsIcon className="size-6" />
								{formatCredits(row.value)}
							</span>
							<span className="text-muted-foreground block text-xs">
								estimate
							</span>
						</dd>
					</div>
				))}
			</dl>
			<ul className="text-muted-foreground list-disc space-y-1 border-t py-3 pr-4 pl-8 text-sm">
				<li>Read the two lists above. Every item is named with its quality.</li>
				<li>
					When you and {partner} both confirm, everything moves at once. It
					can't be undone.
				</li>
				<li>
					"Back to table" takes your Ready back. Any change by either of you
					ends this review.
				</li>
			</ul>
		</section>
	);
}
