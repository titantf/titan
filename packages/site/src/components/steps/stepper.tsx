// The one timeline of everything with stages (#5177, #7003): campaigns,
// contracts and what locks them. A thin line, a round node for each stage. Its
// colour is `--kind`, or the brand's. An amount without stages is a bar.
import {
	countSegments,
	foldSegments,
	type Segment,
	segmentState,
	shareOf,
} from "@hype/contracts/steps";
import { cn } from "@hype/ui/lib/utils";
import { CheckIcon } from "lucide-react";
import { Fragment } from "react";

import { StepLine, StepNode } from "./step-node";

/** How many stages fit: with more, those around the current one are shown. */
const ROOM = { md: 5, sm: 10, xs: 10 } as const;

type Size = keyof typeof ROOM;

interface Look {
	className?: string;
	/** Read out for the bar. Without one, the words next to it say the same. */
	label?: string;
	/** Smaller, for a row, a small card or one task of several. */
	thin?: boolean;
}

/** An amount without stages. Full, it is green with a tick. */
function Bar({ share, thin }: { share: number; thin: boolean }) {
	const done = share >= 1;
	return (
		<span
			className={cn(
				"flex min-w-0 flex-1 items-center overflow-hidden rounded-full",
				done ? "justify-center bg-success text-background" : "bg-tint-strong",
				thin ? "h-1.5" : "h-3"
			)}
		>
			{done && !thin ? (
				<CheckIcon
					aria-hidden="true"
					className="size-2.5 shrink-0"
					strokeWidth={4}
				/>
			) : null}
			{done ? null : (
				<span
					className="block h-full rounded-full transition-[width] duration-500 ease-out motion-reduce:transition-none"
					style={{
						background: "var(--kind, var(--brand))",
						width: `${share * 100}%`,
					}}
				/>
			)}
		</span>
	);
}

function Nodes({
	lead,
	room,
	segments,
	size,
}: {
	lead?: number;
	room?: number;
	segments: readonly Segment[];
	size: Size;
}) {
	const { before, gap, shown } = foldSegments(segments, room ?? ROOM[size]);
	const last = shown.length - 1;
	return (
		<>
			{before ? <StepLine done fill={1} gap /> : null}
			{lead === undefined || before ? null : (
				<StepLine done={lead === 1} fill={lead} />
			)}
			{shown.map((segment, i) => (
				<Fragment key={segment.id}>
					<StepNode
						big={size !== "xs" && (segment.big || i === last)}
						mark={segment.mark}
						reached={segment.reached}
						share={segment.share}
						size={size}
						state={segmentState(segment)}
					/>
					{i < last ? (
						<StepLine
							done={segment.done}
							fill={segment.done ? 1 : (segment.share ?? 0)}
							gap={gap && i === last - 1}
						/>
					) : null}
				</Fragment>
			))}
		</>
	);
}

/** Several things to do: a stage for each. A single one is a bar. */
export function Stepper({
	className,
	label,
	lead,
	numbers = false,
	room,
	segments,
	thin = false,
}: Look & {
	/** The line starts before the first stage: how far that one is. */
	lead?: number;
	/** The large form, with the number of each stage in its circle. */
	numbers?: boolean;
	/** How many stages fit, where there is less room than usual. */
	room?: number;
	segments: readonly Segment[];
}) {
	const small = thin ? "xs" : "sm";
	const [only] = segments;
	const pieces =
		segments.length === 1 && only && lead === undefined ? (
			<Bar share={only.done ? 1 : (only.share ?? 0)} thin={thin} />
		) : (
			<Nodes
				lead={lead}
				room={room}
				segments={segments}
				size={numbers ? "md" : small}
			/>
		);
	return label ? (
		<span aria-label={label} className={cn("tl-row", className)} role="img">
			{pieces}
		</span>
	) : (
		<span aria-hidden="true" className={cn("tl-row", className)}>
			{pieces}
		</span>
	);
}

/** One count: a stage for each unit up to 10, one smooth bar over that. */
export function CountStepper({
	className,
	label,
	max,
	room,
	thin = false,
	value,
}: Look & { max: number; room?: number; value: number }) {
	const segments = countSegments(value, max);
	const pieces =
		segments && segments.length > 1 ? (
			<Nodes room={room} segments={segments} size={thin ? "xs" : "sm"} />
		) : (
			<Bar share={shareOf(value, max)} thin={thin} />
		);
	return label ? (
		<span
			aria-label={label}
			aria-valuemax={max}
			aria-valuemin={0}
			aria-valuenow={Math.max(0, Math.min(value, max))}
			className={cn("tl-row", className)}
			role="progressbar"
		>
			{pieces}
		</span>
	) : (
		<span aria-hidden="true" className={cn("tl-row", className)}>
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
