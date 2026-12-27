// The picture of breeding (#2890): pet + partner = the young, side by side at
// every width. The page before paying and the egg that waits both use it.
import { cn } from "@hype/ui/lib/utils";
import type { ReactNode } from "react";

const PLACES = {
	first: { column: "col-start-1", label: "First pet" },
	partner: { column: "col-start-3", label: "Partner" },
	young: { column: "col-start-5", label: "Their young" },
} as const;

export type SumPlaceName = keyof typeof PLACES;

/** One place of the sum: a square picture and what stands under it. */
export function SumPlace({
	children,
	picture,
	place,
}: {
	children?: ReactNode;
	picture: ReactNode;
	place: SumPlaceName;
}) {
	const { column, label } = PLACES[place];
	return (
		<section
			aria-label={label}
			className={cn(
				"row-span-2 row-start-1 grid min-w-0 grid-rows-subgrid",
				column
			)}
		>
			{picture}
			<div className="min-w-0 space-y-1 text-center">{children}</div>
		</section>
	);
}

/** Drawn as a sign, read as a word. */
function Sign({
	className,
	sign,
	word,
}: {
	className: string;
	sign: string;
	word: string;
}) {
	return (
		<span
			className={cn(
				"row-start-1 self-center font-semibold text-2xl text-muted-foreground sm:text-4xl",
				className
			)}
		>
			<span aria-hidden="true">{sign}</span>
			<span className="sr-only">{word}</span>
		</span>
	);
}

/** The signs stand at the middle of the pictures, whatever is under those. */
export function PairSum({
	first,
	partner,
	young,
}: {
	first: ReactNode;
	partner: ReactNode;
	young: ReactNode;
}) {
	return (
		<div className="mx-auto grid max-w-2xl grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)_auto_minmax(0,1fr)] gap-x-1.5 gap-y-2 sm:gap-x-4">
			{first}
			<Sign className="col-start-2" sign="+" word="plus" />
			{partner}
			<Sign className="col-start-4" sign="=" word="equals" />
			{young}
		</div>
	);
}
