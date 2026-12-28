"use client";

import {
	confirmOpensIn,
	type TradeState,
} from "@hype/contracts/live-trade-rules";
import { LockIcon } from "lucide-react";
import { Credits } from "@/components/core/num";
import { SideWords } from "@/components/market/side-words";
import { countLabel } from "@/lib/format";
import { estimateNote, estimateOffer } from "./trade-safety";
import { type LiveTradeSession, otherSeat } from "./types";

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
	const { listed } = estimateOffer(get, session.items);
	const wait = confirmOpensIn(trade, now);
	const rows = [
		{
			label: "You give",
			seat: you,
			side: give,
			value: estimateOffer(give, session.items),
		},
		{
			label: "You get",
			seat: them,
			side: get,
			value: estimateOffer(get, session.items),
		},
	];
	return (
		<section
			aria-labelledby="trade-review-title"
			className="overflow-hidden rounded-2xl bg-card"
		>
			<div className="flex min-h-12 items-center gap-2 border-b px-3 py-2 sm:px-4">
				<LockIcon aria-hidden="true" className="size-4 text-muted-foreground" />
				<h2 className="font-semibold text-sm" id="trade-review-title">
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
							<dt className="trade-team-text font-semibold text-xs uppercase tracking-wide">
								{row.label}
							</dt>
							<dd className="font-medium">
								<SideWords side={row.side} />
							</dd>
						</div>
						<dd className="shrink-0 text-right">
							<span className="inline-flex items-center gap-1 font-display font-extrabold text-2xl tabular-nums leading-none">
								<Credits cents={row.value.total} />
							</span>
							<span className="block max-w-44 text-balance text-muted-foreground text-xs">
								{estimateNote(row.value)}
							</span>
						</dd>
					</div>
				))}
			</dl>
			<ul className="list-disc space-y-1 border-t py-3 pr-4 pl-8 text-muted-foreground text-sm">
				<li>Read the two lists above. Every item is named with its quality.</li>
				{listed > 0 ? (
					<li>
						The estimate of what you get counts {countLabel(listed, "item")} at
						an asking price: what one seller wants for it, not what anybody
						paid.
					</li>
				) : null}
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
