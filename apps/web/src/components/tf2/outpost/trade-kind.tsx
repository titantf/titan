// Which kind of items a trade is for, now that the Outpost holds both boards
// (#1356): titan items (the site's own trade posts) or TF2 items (Steam
// trades). Every listing carries a badge and every item tile a small mark.

import { cn } from "@hype/ui/lib/utils";

export type TradeKind = "titan" | "tf2";

export const KIND_NAMES: Readonly<Record<TradeKind, string>> = {
	tf2: "TF2 items",
	titan: "Titan items",
};

const SHORT: Readonly<Record<TradeKind, string>> = {
	tf2: "TF2",
	titan: "Titan",
};

/** titan in the brand colour, TF2 in the amber of its Unique items. */
const TONE: Readonly<Record<TradeKind, string>> = {
	tf2: "bg-warning/15 text-warning",
	titan: "bg-brand/15 text-brand-text",
};

/** The badge on a listing: "titan items" or "TF2 items". */
export function KindBadge({
	className,
	kind,
}: {
	className?: string;
	kind: TradeKind;
}) {
	return (
		<span
			className={cn(
				"inline-flex h-6 shrink-0 items-center rounded-full px-2.5 font-semibold text-xs",
				TONE[kind],
				className
			)}
		>
			{KIND_NAMES[kind]}
		</span>
	);
}

/** The mark in an item tile's corner; screen readers get the listing's badge. */
export function KindMark({ kind }: { kind: TradeKind }) {
	return (
		<span
			aria-hidden
			className={cn(
				"pointer-events-none absolute bottom-0.5 left-0.5 rounded-sm bg-background/85 px-1 font-bold text-[9px] uppercase leading-[0.8125rem] tracking-wide",
				kind === "tf2" ? "text-warning" : "text-brand-text"
			)}
		>
			{SHORT[kind]}
		</span>
	);
}
