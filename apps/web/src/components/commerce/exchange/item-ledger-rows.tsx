"use client";

import { formatSerial } from "@hype/contracts/item-history-limits";
import type { ItemLedgerRow } from "@hype/contracts/item-ledger";
import { cn } from "@hype/ui/lib/utils";
import Link from "next/link";

import { eventParts } from "@/components/items/history/event-text";
import {
	HistoryItemName,
	Sentence,
} from "@/components/items/history/history-parts";
import {
	SAMPLE_HISTORY_ITEMS,
	SAMPLE_HISTORY_PLAYERS,
	sampleOf,
} from "@/components/items/history/history-sample";
import { itemHref } from "@/components/items/history/item-href";
import { RelativeTime } from "@/components/site/relative-time";
import { useFeatureSwitches } from "@/hooks/use-feature-switches";

import { LEDGER_GROUP_LABELS, signTone } from "./ledger-format";

const SAMPLE_EVENTS: readonly ItemLedgerRow["event"][] = [
	"traded",
	"sold",
	"created",
	"listed",
];

/** Layout only: a screen of item rows, never shown. */
export const ITEM_LEDGER_SAMPLE: ItemLedgerRow[] = Array.from(
	{ length: 10 },
	(_, n): ItemLedgerRow => ({
		actor: null,
		at: "2026-12-01T12:00:00.000Z",
		direction: n % 2 === 0 ? "in" : "out",
		event: sampleOf(SAMPLE_EVENTS, n),
		from: sampleOf(SAMPLE_HISTORY_PLAYERS, n),
		group: "trades",
		id: `sample-${n}`,
		item: sampleOf(SAMPLE_HISTORY_ITEMS, n),
		origin: null,
		price: null,
		quantity: 1,
		recorded: true,
		seq: n,
		serial: 1000 + n,
		source: null,
		staff: null,
		to: sampleOf(SAMPLE_HISTORY_PLAYERS, n + 1),
		tradeId: null,
		via: null,
	})
);

/** "+1" when a copy came in, "−1" when one left; nothing when it stayed. */
function Direction({ row }: { row: ItemLedgerRow }) {
	if (row.direction === "none") {
		return null;
	}
	const delta = (row.direction === "in" ? 1 : -1) * row.quantity;
	return (
		<p
			className={cn(
				"shrink-0 font-medium text-sm tabular-nums",
				signTone(delta)
			)}
		>
			{delta > 0 ? "+" : "−"}
			{Math.abs(delta)}
			<span className="sr-only">
				{delta > 0 ? " copy received" : " copy given away"}
			</span>
		</p>
	);
}

/**
 * Item rows of a ledger: the item and its serial (a link to the copy's
 * history while item history is public), what happened in the history's own
 * words, its group, when, and whether a copy came in or left.
 */
export function ItemLedgerRows({ items }: { items: ItemLedgerRow[] }) {
	const { items: historyOn } = useFeatureSwitches();
	return (
		<ul className="rounded-xl bg-card p-1.5">
			{items.map((row) => (
				<li
					className="flex items-center gap-3 rounded-lg px-2.5 py-2 hover:bg-tint"
					key={row.id}
				>
					<div className="min-w-0 flex-1 space-y-0.5">
						<p className="flex min-w-0 flex-wrap items-center gap-x-2 text-sm">
							<HistoryItemName item={row.item} />
							{historyOn ? (
								<Link
									className="font-semibold text-brand-text text-xs tabular-nums hover:underline"
									href={itemHref(row.serial)}
									prefetch={false}
								>
									{formatSerial(row.serial)}
								</Link>
							) : (
								<span className="text-muted-foreground text-xs tabular-nums">
									{formatSerial(row.serial)}
								</span>
							)}
						</p>
						<p className="text-sm leading-relaxed">
							<Sentence parts={eventParts(row)} />
						</p>
						<p className="flex flex-wrap items-center gap-x-2 text-muted-foreground text-xs">
							<span className="rounded-md bg-tint px-1.5 py-0.5">
								{LEDGER_GROUP_LABELS[row.group]}
							</span>
							<RelativeTime date={row.at} withTitle />
						</p>
					</div>
					<Direction row={row} />
				</li>
			))}
		</ul>
	);
}
