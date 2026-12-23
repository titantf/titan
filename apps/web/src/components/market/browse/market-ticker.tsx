"use client";

import { plainText } from "@hype/contracts/colour-codes";
import { ColouredText } from "@/components/name-tags/coloured-text";
import "./market.css";

import type { PulseSale } from "@hype/contracts/market-browse";
import { Button } from "@hype/ui/components/button";
import { PauseIcon, PlayIcon } from "lucide-react";
import Link from "next/link";
import { type CSSProperties, useState } from "react";
import { CreditsIcon } from "@/components/core/currency-icon";
import { Credits } from "@/components/core/num";
import { ItemImg, itemFrame } from "@/components/items/item-image";
import { RelativeTime } from "@/components/site/relative-time";

import { itemHref } from "./market-card";

/** Seconds one sale takes to cross: the tape's speed does not depend on its length. */
const SECONDS_PER_SALE = 4.5;
/** Entries in one pass of the loop, so a pass is wider than the page. */
const MIN_ENTRIES_PER_PASS = 12;

function TapeEntries({
	sales,
	copy = false,
}: {
	sales: PulseSale[];
	/** The second pass of the loop: hidden from assistive tech and the keyboard. */
	copy?: boolean;
}) {
	return (
		<ul
			aria-hidden={copy || undefined}
			className={
				copy
					? "market-tape-copy flex shrink-0 items-center"
					: "flex shrink-0 items-center"
			}
		>
			{sales.map((sale) => (
				<li className="shrink-0 pr-2" key={sale.id}>
					<Link
						className="flex h-8 items-center gap-2 rounded-full pr-3 pl-1 text-sm outline-none transition-colors hover:bg-tint-strong focus-visible:ring-2 focus-visible:ring-ring"
						href={itemHref(sale.item.id)}
						prefetch={false}
						tabIndex={copy ? -1 : undefined}
					>
						<span
							aria-hidden="true"
							className="item-frame flex size-6 shrink-0 items-center justify-center"
							{...itemFrame(sale.item.quality)}
						>
							<ItemImg
								alt={plainText(sale.item.name)}
								effect={{ fn: sale.item.effect, type: sale.item.type }}
								image={sale.item.image}
								preview={false}
								quality={sale.item.quality}
								size={24}
							/>
						</span>
						<span className="max-w-40 truncate">
							<ColouredText text={sale.item.name} />
						</span>
						<span className="inline-flex items-center gap-1 font-semibold tabular-nums">
							<CreditsIcon className="size-3.5" />
							<Credits cents={sale.price} />
						</span>
						<RelativeTime
							className="text-muted-foreground text-xs"
							date={sale.soldAt}
							prefix={sale.approximate ? "about" : undefined}
						/>
					</Link>
				</li>
			))}
		</ul>
	);
}

/**
 * The tape: the newest sales of the market moving along the top of the page.
 * Real sales from GET /api/market/pulse: item, price paid and when, nobody's
 * name. It pauses under the pointer, on keyboard focus and with the button;
 * under reduced motion it stands still and scrolls by hand (market.css),
 * with the scroll fade at its edges; while it moves it has no fade.
 * Nothing is rendered while there is no sale to show.
 */
export function MarketTicker({ sales }: { sales: PulseSale[] }) {
	const [paused, setPaused] = useState(false);
	if (sales.length === 0) {
		return null;
	}
	// A quiet market has few sales: one pass repeats them until it is wider
	// than the page, so the loop never shows a gap. Only the first list is
	// read out and reachable by keyboard.
	const repeats = Math.ceil(MIN_ENTRIES_PER_PASS / sales.length);
	const passes = Array.from({ length: repeats * 2 }, (_, i) => `pass-${i}`);
	const style = {
		"--tape-seconds": `${sales.length * repeats * SECONDS_PER_SALE}s`,
	} as CSSProperties;
	return (
		<section
			aria-label="Recent sales"
			className="market-tape mb-4 flex h-10 items-center gap-1 rounded-full bg-card pr-1 pl-4"
			data-paused={paused}
		>
			<p className="shrink-0 pr-2 font-display font-extrabold text-xs uppercase tracking-wide">
				Sold
			</p>
			<div className="market-tape-view scroll-fade-x motion-safe:scroll-fade-none min-w-0 flex-1 overflow-hidden">
				<div className="market-tape-row flex" style={style}>
					{passes.map((key, i) => (
						<TapeEntries copy={i > 0} key={key} sales={sales} />
					))}
				</div>
			</div>
			<Button
				aria-label={paused ? "Play the sales tape" : "Pause the sales tape"}
				aria-pressed={paused}
				className="shrink-0 rounded-full motion-reduce:hidden"
				onClick={() => setPaused((p) => !p)}
				size="icon-sm"
				title={paused ? "Play" : "Pause"}
				variant="ghost"
			>
				{paused ? <PlayIcon /> : <PauseIcon />}
			</Button>
		</section>
	);
}
