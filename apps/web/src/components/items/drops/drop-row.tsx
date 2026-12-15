"use client";

import { plainText } from "@hype/contracts/colour-codes";
import type { DropRow } from "@hype/contracts/item-history";
import { formatSerial } from "@hype/contracts/item-history-limits";
import { cn } from "@hype/ui/lib/utils";
import Link from "next/link";

import { Num } from "@/components/core/num";
import { ItemImg, itemFrame } from "@/components/items/item-image";
import { fromBasic } from "@/components/items/preview/preview-from";
import { ColouredText } from "@/components/name-tags/coloured-text";
import { RelativeTime } from "@/components/site/relative-time";
import { useFeatureSwitches } from "@/hooks/use-feature-switches";

import {
	HistoryPlayerChip,
	QualityChip,
	qualityVar,
	Sentence,
} from "../history/history-parts";
import { itemHref } from "../history/item-href";
import { dropParts } from "./drop-text";

/**
 * "#12,045" linking to the copy's history; nothing for a row of several
 * copies. While the API holds item history off (/item/<serial> is a 404) the
 * number is plain text.
 */
export function SerialLink({
	serial,
	className,
}: {
	serial: number | null;
	className?: string;
}) {
	const { items: historyOn } = useFeatureSwitches();
	if (serial === null) {
		return null;
	}
	if (!historyOn) {
		return (
			<span
				className={cn(
					"font-semibold text-muted-foreground tabular-nums",
					className
				)}
			>
				{formatSerial(serial)}
			</span>
		);
	}
	return (
		<Link
			aria-label={`History of item ${formatSerial(serial)}`}
			className={cn(
				"font-semibold text-brand-text tabular-nums hover:underline",
				className
			)}
			href={itemHref(serial)}
			prefetch={false}
		>
			{formatSerial(serial)}
		</Link>
	);
}

/** Who received it and how: "Dana unboxed from Supply Chest on Dodgeball #1". */
export function DropStory({ row }: { row: DropRow }) {
	return (
		<>
			<HistoryPlayerChip player={row.player} />{" "}
			<Sentence parts={dropParts(row)} />
		</>
	);
}

/** One row of the river, on a wash of the item's quality colour. */
export function DropRowItem({
	row,
	arrived = false,
}: {
	row: DropRow;
	/** It arrived while the page was open: it slides in (not under reduced motion). */
	arrived?: boolean;
}) {
	const { item } = row;
	return (
		<li
			className={cn(
				"grid grid-cols-[auto_minmax(0,1fr)] items-center gap-x-3 gap-y-1 rounded-2xl bg-[linear-gradient(90deg,color-mix(in_srgb,var(--q)_16%,transparent),transparent_55%)] bg-card p-2.5 sm:grid-cols-[auto_minmax(0,1fr)_auto] sm:pr-4",
				arrived &&
					"motion-safe:fade-in motion-safe:slide-in-from-top-2 motion-safe:animate-in motion-safe:duration-300"
			)}
			style={qualityVar(item.quality)}
		>
			<div
				className="item-frame row-span-2 flex size-14 shrink-0 items-center justify-center self-start p-1.5 sm:row-span-1 sm:self-center"
				{...itemFrame(item.quality)}
			>
				<ItemImg
					alt={plainText(item.name)}
					image={item.image}
					preview={fromBasic(item)}
					quality={item.quality}
					size={56}
				/>
			</div>
			<div className="min-w-0 flex-1 space-y-0.5">
				<p className="flex flex-wrap items-center gap-x-2 gap-y-1">
					<span className="min-w-0 font-semibold leading-tight">
						<ColouredText text={item.name} />
						{row.quantity > 1 ? (
							<span className="text-muted-foreground tabular-nums">
								{" "}
								× <Num value={row.quantity} />
							</span>
						) : null}
					</span>
					<QualityChip quality={item.quality} />
				</p>
				<p className="text-muted-foreground text-sm leading-relaxed">
					<DropStory row={row} />
				</p>
			</div>
			{/* Under the story on a phone, a column of its own from 640 px. */}
			<div className="col-start-2 flex items-baseline gap-2 text-xs sm:col-start-3 sm:flex-col sm:items-end sm:gap-0.5">
				<SerialLink className="text-sm" serial={row.serial} />
				<RelativeTime
					className="text-muted-foreground"
					date={row.at}
					withTitle
				/>
			</div>
		</li>
	);
}
