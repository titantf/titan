"use client";

import type { CrashView } from "@hype/contracts/crash";
import { crashText } from "@hype/contracts/crash-rules";
import { cn } from "@hype/ui/lib/utils";
import dynamic from "next/dynamic";

import { optionalPart } from "@/lib/optional-part";
import { useSecondsLeft, useTimeUp } from "../tables/use-round-clock";
import { boardingAt, type Flight, flightOf } from "./crash-state";

/** The plane and its curve load after the page: the number works without. */
const CrashFlight = dynamic(
	() => optionalPart(import("./crash-flight").then((m) => m.CrashFlight)),
	{ ssr: false }
);

/** Counts down to the takeoff; the first bet of a round starts it. */
function TakeoffClock({
	clockOffset,
	startsAt,
}: {
	clockOffset: number;
	startsAt: string | null;
}) {
	const left = useSecondsLeft(startsAt, clockOffset);
	return left === null
		? "The first bet starts the clock"
		: `Takes off in ${left} s`;
}

const TITLES: Record<Flight["phase"], string> = {
	crashed: "The last round crashed at",
	flying: "The round is running",
	parked: "Ready for takeoff",
};

/** The multiplier while the round runs, else the last crash and the clock. */
export function Climb({
	clockOffset,
	flying,
	ms,
	view,
}: {
	clockOffset: number;
	flying: boolean;
	ms: number;
	view: CrashView;
}) {
	const { startsAt } = view.round;
	const boarding = useTimeUp(boardingAt(startsAt), clockOffset);
	const { phase, shown } = flightOf({ boarding, flying, ms, view });
	return (
		<div className="relative h-60 overflow-hidden rounded-xl bg-linear-to-t from-brand/15 to-60% to-transparent bg-tint sm:h-72 lg:h-80">
			<CrashFlight
				boarding={boarding}
				clockOffset={clockOffset}
				flying={flying}
				ms={ms}
				view={view}
			/>
			{/* The curve never reaches this corner. */}
			<div className="pointer-events-none absolute top-4 left-4">
				<p className="flex items-center gap-1.5 text-muted-foreground text-xs">
					{flying ? (
						<span
							aria-hidden="true"
							className="size-1.5 rounded-full bg-brand"
						/>
					) : null}
					{TITLES[phase]}
				</p>
				<p
					aria-hidden={flying}
					className={cn(
						"mt-1 font-semibold text-4xl tabular-nums sm:text-5xl",
						phase === "crashed" && "text-destructive"
					)}
				>
					{crashText(shown)}
				</p>
				{flying ? null : (
					<p
						className="mt-1.5 text-muted-foreground text-xs"
						suppressHydrationWarning
					>
						<TakeoffClock clockOffset={clockOffset} startsAt={startsAt} />
					</p>
				)}
			</div>
		</div>
	);
}
