import { cn } from "@hype/ui/lib/utils";
import { ArrowRightIcon } from "lucide-react";
import type { Route } from "next";
import Link from "next/link";
import type { ReactNode } from "react";

import { SectionTitle } from "@/components/supply/section-title";
import { TAP_TALL } from "@/lib/tap-area";

/**
 * A sideways row on phones and wherever the shelf is narrow, such as a tablet
 * with the sidebar open (#1632); once four columns fit its tiles join the
 * grid. The shelf's section is the container that is measured. `relative`
 * keeps the hidden price words inside the row: without it they widen the page.
 * The room on top is for a tile's focus ring, which the row would cut off.
 */
export const SWIPE_ROW =
	"page-bleed relative -mt-1 flex snap-x snap-mandatory scroll-px-[calc(1rem+var(--page-side,0rem))] gap-2.5 overflow-x-auto pt-1 pb-2 @2xl:contents";

/**
 * A small tile: one width where the row swipes, a column where it is a grid.
 * Wider with very large text, or its price is cut.
 */
export const SHELF_TILE =
	"@2xl:w-auto w-39 shrink-0 snap-start max-[19rem]:w-[70vw]";

/** Four small tiles in one row, six on a wide shelf (`onFourOrSix`). */
export const FOUR_OR_SIX = "@2xl:grid-cols-4 @4xl:grid-cols-6";

/** Hides the tiles that would start a second row of `FOUR_OR_SIX`. */
export function onFourOrSix(index: number): string {
	if (index < 4) {
		return "";
	}
	return index < 6 ? "@2xl:hidden @4xl:flex" : "@2xl:hidden";
}

/** A tile's place in a numbered row, counted from 1. */
export function ShelfRank({ rank }: { rank: number }) {
	return (
		<span className="w-5 shrink-0 text-center font-display font-extrabold text-muted-foreground text-xl tabular-nums">
			{rank}
		</span>
	);
}

/**
 * One row of tiles with its title and the way to all of them: the shop's front
 * page and the map list are made of these.
 */
export function Shelf({
	id,
	title,
	lead,
	link,
	columns,
	children,
}: {
	/** Of the title. */
	id: string;
	title: string;
	lead?: string;
	link?: { href: Route; label?: string };
	/** The columns once the tiles are a grid, e.g. `FOUR_OR_SIX`. */
	columns: string;
	children: ReactNode;
}) {
	return (
		<section aria-labelledby={id} className="@container space-y-3">
			<div className="flex items-end justify-between gap-3 max-[19rem]:flex-wrap">
				<SectionTitle id={id} lead={lead} title={title} />
				{link ? (
					<Link
						aria-describedby={id}
						className={cn(
							"inline-flex shrink-0 items-center gap-1 font-medium text-brand-text text-sm hover:underline max-md:min-h-11",
							// Its tall tap area must not lift the words over the title.
							"max-md:-mb-2.5",
							// Over the room on top of the row, which covered 4px of it.
							"pointer-coarse:z-1",
							TAP_TALL
						)}
						href={link.href}
					>
						{link.label ?? "See all"}
						<ArrowRightIcon aria-hidden className="size-3.5" />
					</Link>
				) : null}
			</div>
			<div className={cn("@2xl:grid @2xl:gap-3", columns)}>
				<div className={SWIPE_ROW}>{children}</div>
			</div>
		</section>
	);
}
