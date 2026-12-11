import { cn } from "@hype/ui/lib/utils";
import { TimerIcon } from "lucide-react";
import type { CSSProperties } from "react";

import { formatDateTime } from "@/lib/format";
import { clockText, timeLeftWords } from "./auction-clock";
import type { AuctionPhase } from "./auction-rules";
import { closingShare } from "./auction-rules";

/** "Ended Dec 3, 2026, 8:14 PM" in the viewer's time zone. */
export function EndTime({
	endsAt,
	prefix,
	className,
}: {
	endsAt: string;
	prefix: string;
	className?: string;
}) {
	return (
		<span className={className}>
			{prefix}{" "}
			{/* The server and the browser may sit in different time zones. */}
			<time dateTime={endsAt} suppressHydrationWarning>
				{formatDateTime(endsAt)}
			</time>
		</span>
	);
}

/**
 * The big clock of the auction page. Screen readers get the time in words
 * and are not told every second: `role="timer"` is silent by default.
 */
export function Countdown({
	left,
	phase,
	endsAt,
}: {
	/** Milliseconds left. */
	left: number;
	phase: AuctionPhase;
	endsAt: string;
}) {
	return (
		<div>
			<p className="text-muted-foreground text-xs">
				{phase === "ended" ? "Auction" : "Time left"}
			</p>
			<p
				aria-label={timeLeftWords(left)}
				className={cn(
					"font-display text-4xl leading-none font-extrabold tabular-nums sm:text-5xl",
					phase === "closing" && "text-warning",
					phase === "ended" && "text-muted-foreground"
				)}
				role="timer"
			>
				{phase === "ended" ? "Ended" : clockText(left)}
			</p>
			<EndTime
				className="text-muted-foreground mt-1.5 block text-xs"
				endsAt={endsAt}
				prefix={phase === "ended" ? "On" : "Ends"}
			/>
		</div>
	);
}

/**
 * The last 5 minutes, across the foot of the hero: what a bid does to the
 * clock now, and a bar that drains with it. A late bid fills the bar again.
 */
export function ClosingStrip({
	left,
	extensions,
}: {
	left: number;
	/** Times a late bid has moved the end so far. */
	extensions: number;
}) {
	return (
		<div className="bg-warning/10 relative px-4 py-2.5 sm:px-6">
			<p className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-sm">
				<TimerIcon aria-hidden="true" className="text-warning size-4" />
				<span className="font-semibold">Final 5 minutes.</span>
				<span className="text-muted-foreground">
					Every new bid sets the clock back to 5:00.
				</span>
				{extensions > 0 ? (
					<span className="text-muted-foreground sm:ml-auto">
						Extended {extensions} {extensions === 1 ? "time" : "times"} so far
					</span>
				) : null}
			</p>
			<span
				aria-hidden="true"
				className="auction-fuse bg-warning absolute inset-x-0 bottom-0 z-10 h-1"
				style={{ "--share": closingShare(left) } as CSSProperties}
			/>
		</div>
	);
}
