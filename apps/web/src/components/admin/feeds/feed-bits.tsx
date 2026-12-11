import { cn } from "@hype/ui/lib/utils";
import type { LucideIcon } from "lucide-react";
import {
	AlertTriangleIcon,
	CheckCircle2Icon,
	PauseCircleIcon,
	XCircleIcon,
} from "lucide-react";
import type { ReactNode } from "react";

import type { FeedHealth } from "./feed-health";
import type { AdminFeed } from "./types";

const TONES: Record<
	FeedHealth["tone"],
	{ className: string; icon: LucideIcon }
> = {
	bad: { className: "bg-destructive/10 text-destructive", icon: XCircleIcon },
	off: { className: "bg-muted text-muted-foreground", icon: PauseCircleIcon },
	ok: { className: "bg-success/10 text-success", icon: CheckCircle2Icon },
	warn: { className: "bg-warning/10 text-warning", icon: AlertTriangleIcon },
};

/** A feed's health as a word with an icon; the colour only backs it up. */
export function HealthBadge({ health }: { health: FeedHealth }) {
	const tone = TONES[health.tone];
	const Icon = tone.icon;
	return (
		<span
			className={cn(
				"inline-flex h-6 items-center gap-1 whitespace-nowrap rounded-full pr-2.5 pl-1.5 font-semibold text-xs",
				tone.className
			)}
		>
			<Icon aria-hidden="true" className="size-3.5" />
			{health.label}
		</span>
	);
}

/** Posts made today against the daily cap, with what the cap left out. */
export function CapMeter({
	feed,
}: {
	feed: Pick<AdminFeed, "dailyCap" | "postsToday" | "skippedToday">;
}) {
	const full = feed.postsToday >= feed.dailyCap;
	const percent = Math.min(100, (feed.postsToday / feed.dailyCap) * 100);
	return (
		<div className="min-w-24">
			<p className="whitespace-nowrap text-sm tabular-nums">
				<span className="font-semibold">{feed.postsToday}</span>
				<span className="text-muted-foreground"> of {feed.dailyCap}</span>
				{full ? (
					<span className="ml-1.5 font-semibold text-warning text-xs">
						Cap reached
					</span>
				) : null}
			</p>
			<div
				aria-hidden="true"
				className="mt-1 h-1 overflow-hidden rounded-full bg-tint-strong"
			>
				<div
					className={cn(
						"h-full rounded-full",
						full ? "bg-warning" : "bg-foreground/60"
					)}
					style={{ width: `${percent}%` }}
				/>
			</div>
			{feed.skippedToday > 0 ? (
				<p className="mt-1 text-muted-foreground text-xs">
					{feed.skippedToday} skipped today
				</p>
			) : null}
		</div>
	);
}

/** One number of the summary strip, in the display face. */
export function StatTile({
	label,
	value,
	hint,
	alert = false,
}: {
	label: string;
	value: ReactNode;
	hint?: ReactNode;
	/** The number needs staff: drawn in the warning colour. */
	alert?: boolean;
}) {
	return (
		<div className="rounded-2xl bg-card px-3 py-3 sm:px-4">
			<div className="text-muted-foreground text-xs">{label}</div>
			<div
				className={cn(
					"mt-1 font-display font-extrabold text-3xl tabular-nums leading-none",
					alert && "text-warning"
				)}
			>
				{value}
			</div>
			{hint ? (
				// On a phone the three tiles sit side by side: numbers only.
				<div className="mt-1.5 hidden text-muted-foreground text-xs sm:block">
					{hint}
				</div>
			) : null}
		</div>
	);
}
