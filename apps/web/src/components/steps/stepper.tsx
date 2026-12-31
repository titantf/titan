// The one progress bar of everything with requirements left (#5177): campaigns,
// contracts and what locks them. Its colour is `--kind`, or the brand's.
import { cn } from "@hype/ui/lib/utils";
import { CheckIcon } from "lucide-react";

import { countSegments, type Segment, shareOf } from "./stepper-model";

/** With more segments than this, a phone has no room for a tick in each. */
const TICKS_MAX = 12;

const COLOUR = "var(--kind, var(--brand))";

interface Look {
	className?: string;
	/** Read out for the bar. Without one, the words next to it say the same. */
	label?: string;
	/** A thin line, for a row, a small card or one task of several. */
	thin?: boolean;
}

/**
 * Done is green with a tick, what counts now has an edge and fills, the rest is
 * a tint. A bar of one piece (`alone`) has no edge and no colour but its fill:
 * with them it looks full at 0.
 */
function Piece({
	alone,
	done,
	share,
	thin,
	tick,
}: Pick<Segment, "done" | "share"> & {
	alone: boolean;
	thin: boolean;
	tick: boolean;
}) {
	const height = thin ? "h-1.5" : "h-3";
	if (done) {
		return (
			<span
				className={cn(
					"flex min-w-0 flex-1 items-center justify-center overflow-hidden rounded-full bg-success text-background",
					height
				)}
			>
				{tick && !thin ? (
					<CheckIcon
						aria-hidden="true"
						className="size-2.5 shrink-0"
						strokeWidth={4}
					/>
				) : null}
			</span>
		);
	}
	if (share === null) {
		return (
			<span
				className={cn(
					"block min-w-0 flex-1 rounded-full bg-tint-strong",
					height
				)}
			/>
		);
	}
	return (
		<span
			className={cn(
				"block min-w-0 flex-1 overflow-hidden rounded-full",
				alone && "bg-tint-strong",
				height
			)}
			style={
				alone
					? undefined
					: {
							background: `color-mix(in oklab, ${COLOUR} 22%, transparent)`,
							boxShadow: thin ? undefined : `inset 0 0 0 1.5px ${COLOUR}`,
						}
			}
		>
			<span
				className="block h-full rounded-full transition-[width] duration-500 ease-out motion-reduce:transition-none"
				style={{ background: COLOUR, width: `${share * 100}%` }}
			/>
		</span>
	);
}

function Pieces({
	segments,
	thin,
}: {
	segments: readonly Segment[];
	thin: boolean;
}) {
	return segments.map(({ done, id, share }) => (
		<Piece
			alone={segments.length === 1}
			done={done}
			key={id}
			share={share}
			thin={thin}
			tick={segments.length <= TICKS_MAX}
		/>
	));
}

const rowOf = (thin: boolean, className?: string) =>
	cn("flex min-w-0", thin ? "gap-0.5" : "gap-[3px]", className);

/** Several things to do: one segment for each. */
export function Stepper({
	className,
	label,
	segments,
	thin = false,
}: Look & { segments: readonly Segment[] }) {
	const pieces = <Pieces segments={segments} thin={thin} />;
	return label ? (
		<span aria-label={label} className={rowOf(thin, className)} role="img">
			{pieces}
		</span>
	) : (
		<span aria-hidden="true" className={rowOf(thin, className)}>
			{pieces}
		</span>
	);
}

/** One count: a segment for each unit up to 10, one smooth bar over that. */
export function CountStepper({
	className,
	label,
	max,
	thin = false,
	value,
}: Look & { max: number; value: number }) {
	const segments = countSegments(value, max);
	const share = shareOf(value, max);
	const pieces = segments ? (
		<Pieces segments={segments} thin={thin} />
	) : (
		<Piece alone done={share >= 1} share={share} thin={thin} tick />
	);
	return label ? (
		<span
			aria-label={label}
			aria-valuemax={max}
			aria-valuemin={0}
			aria-valuenow={Math.max(0, Math.min(value, max))}
			className={rowOf(thin, className)}
			role="progressbar"
		>
			{pieces}
		</span>
	) : (
		<span aria-hidden="true" className={rowOf(thin, className)}>
			{pieces}
		</span>
	);
}

/**
 * Several things to do, with "1 of 3 done" over the bar: beside it, the words
 * would end it before the bars under it (#5267).
 */
export function DoneStepper({
	className,
	segments,
}: {
	className?: string;
	segments: readonly Segment[];
}) {
	const done = segments.filter((s) => s.done).length;
	return (
		<div className={cn("min-w-0 space-y-1.5", className)}>
			<p className="font-semibold text-xs tabular-nums">
				{done}
				<span className="font-normal text-muted-foreground">
					{" "}
					of {segments.length} done
				</span>
			</p>
			<Stepper segments={segments} />
		</div>
	);
}
