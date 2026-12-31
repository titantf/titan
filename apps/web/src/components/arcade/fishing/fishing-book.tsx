"use client";

/** The catch book: everything in the pond, and the heaviest you landed. */
import type { FishingRecord } from "@hype/contracts/fishing";
import { bitesAt } from "@hype/contracts/fishing-catches";
import { formatGrams } from "@hype/contracts/fishing-rules";
import type { CSSProperties } from "react";
import { useServerNow } from "@/hooks/use-server-now";
import { useShownZone } from "@/hooks/use-viewer-zone";
import { formatNumber } from "@/lib/format";
import { CatchArt } from "./fishing-art";
import { type BookRow, bookRows, hoursText } from "./fishing-text";

function Page({ now, row, zone }: { now: number; row: BookRow; zone: string }) {
	const { hours, id, name, rarity, record } = row;
	const bites = bitesAt(row, new Date(now).getUTCHours());
	return (
		<li
			className="op-page"
			data-found={record ? "" : undefined}
			data-rarity={rarity}
		>
			<span className="op-item-art">
				<CatchArt of={id} />
			</span>
			<div className="op-item-words">
				<p className="op-item-name">{name}</p>
				<p className="op-soft">
					<span className="op-rarity">{rarity}</span>{" "}
					{hoursText(row, now, zone)}
					{hours && bites ? <span className="op-bites">Bites now</span> : null}
				</p>
			</div>
			<p className="op-best tabular-nums">
				{record ? (
					<>
						<b>{formatGrams(record.best)}</b>
						<span>{formatNumber(record.count)} landed</span>
					</>
				) : (
					<span>Not yet</span>
				)}
			</p>
		</li>
	);
}

export function FishingBook({ book }: { book: readonly FishingRecord[] }) {
	const now = useServerNow(60_000);
	const zone = useShownZone();
	const rows = bookRows(book);
	const found = book.length;
	return (
		<div className="op-book">
			<div className="op-book-head">
				<p className="font-display font-extrabold uppercase">
					{found} of {rows.length} found
				</p>
				<span
					aria-hidden="true"
					className="op-meter"
					style={{ "--at": found / rows.length } as CSSProperties}
				/>
				<p className="op-soft">
					{found === rows.length
						? "Your book is full. The Old Angler title is yours."
						: "Find them all for the Old Angler title. Times are in your own time zone."}
				</p>
			</div>
			<ul>
				{rows.map((row) => (
					<Page key={row.id} now={now} row={row} zone={zone} />
				))}
			</ul>
		</div>
	);
}
