"use client";

import type { LiveScope } from "@hype/contracts/live";
import { cn } from "@hype/ui/lib/utils";

import { useLiveStatus } from "@/hooks/use-live-status";
import { liveCovers } from "@/lib/live/status-store";

type Shown = "live" | "connecting" | "polling";

const DOT: Record<Shown, string> = {
	connecting: "animate-pulse bg-amber-500",
	live: "bg-emerald-500",
	polling: "bg-muted-foreground",
};

/**
 * Whether a view updates live: "Live" while hints of `scope` arrive,
 * "Connecting" while the stream opens, and `pollingText` (what the view
 * does meanwhile, e.g. "Refreshed every 5 seconds") while it polls.
 */
export function LiveStatus({
	className,
	pollingText,
	scope = "public",
}: {
	className?: string;
	pollingText: string;
	scope?: LiveScope;
}) {
	const state = useLiveStatus();
	let shown: Shown = "polling";
	if (liveCovers(state, scope)) {
		shown = "live";
	} else if (state.status === "connecting") {
		shown = "connecting";
	}
	const text = {
		connecting: "Connecting",
		live: "Live",
		polling: pollingText,
	}[shown];
	return (
		<span
			className={cn("inline-flex items-center gap-1.5", className)}
			data-live-status={shown}
		>
			<span aria-hidden className={cn("size-2 rounded-full", DOT[shown])} />
			{text}
		</span>
	);
}
