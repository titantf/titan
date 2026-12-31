// The parts that every trade card of the Outpost shares, a Titan post and a TF2
// trade alike (#5355): the bar with who and when, the two sides and the arrow.

import { cn } from "@hype/ui/lib/utils";
import { ArrowDownIcon, ArrowRightIcon } from "lucide-react";
import type { ReactNode } from "react";

/** The bar on top. Its own corners, not a cut on the card: a hat stands out above it. */
export const TRADE_BAR =
	"flex flex-wrap items-center gap-x-3 gap-y-2 rounded-t-xl bg-tint px-3 py-2 sm:px-4";

/** The two sides and the arrow: beside each other, or stacked on a phone. */
export const TRADE_HALVES = "flex flex-col items-stretch md:flex-row";

/**
 * The seam of the card: HAS, an arrow, WANTS. The arrow points right on wide
 * screens and down when the halves stack on a phone.
 */
export function Seam() {
	return (
		<div
			aria-hidden="true"
			className="z-10 -my-3 flex shrink-0 items-center justify-center md:-mx-3 md:my-0"
		>
			<span className="flex size-9 items-center justify-center rounded-full bg-brand text-brand-foreground">
				<ArrowRightIcon className="hidden size-5 md:block" />
				<ArrowDownIcon className="size-5 md:hidden" />
			</span>
		</div>
	);
}

const sideLabel =
	"font-display font-extrabold text-muted-foreground text-xs uppercase tracking-wide";

/** One half of a trade: a label and what is on that side. */
export function PostSide({
	label,
	tone,
	children,
	empty,
	top = false,
	total,
}: {
	label: "Has" | "Wants";
	tone: "has" | "wants";
	children: ReactNode;
	/** Shown when the side has nothing on it (the form's live preview). */
	empty?: string;
	/** The tiles start on one line, whatever stands under each of them. */
	top?: boolean;
	/** What the side comes to, under its items. */
	total?: ReactNode;
}) {
	return (
		<section
			aria-label={label}
			className={cn(
				"min-w-0 flex-1 space-y-2 rounded-lg p-3",
				tone === "has" ? "bg-tint md:pr-6" : "bg-brand/10 md:pl-6"
			)}
		>
			{/* The section carries the name for screen readers; this is its visible label. */}
			<p aria-hidden="true" className={sideLabel}>
				{label}
			</p>
			<div
				className={cn(
					"flex flex-wrap gap-1.5",
					top ? "items-start" : "items-center"
				)}
			>
				{children}
				{empty ? (
					<p className="py-2 text-muted-foreground text-sm">{empty}</p>
				) : null}
			</div>
			{total}
		</section>
	);
}
