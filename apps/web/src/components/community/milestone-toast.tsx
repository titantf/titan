"use client";

import { useEffect, useRef } from "react";
import { ConfettiBurst } from "@/components/core/micro/confetti-burst";
import { playSfx } from "@/lib/sfx";
import { toast } from "@/lib/toast";

import { freshlyReached } from "./logic";
import { MilestoneToken } from "./milestone-token";
import type { CommunityMilestone } from "./types";

function line(m: CommunityMilestone): string {
	if (m.kind === "boost") {
		return `${m.reward}. It is live now.`;
	}
	if (m.paidToYou) {
		return `${m.reward}. Paid to you.`;
	}
	return `${m.reward} for everyone who qualifies.`;
}

/** The toast's card: the token stamping down with a burst behind it. */
export function MilestoneToastCard({
	milestone,
	scope,
}: {
	milestone: CommunityMilestone;
	/** "Weekly goal", "Season goal". */
	scope: string;
}) {
	return (
		<div className="cg-toast flex w-[var(--width,356px)] items-center gap-4 rounded-2xl border bg-popover p-4 text-popover-foreground shadow-lg">
			<span className="relative inline-flex">
				<ConfettiBurst count={18} spread={70} />
				<MilestoneToken milestone={milestone} stamp state="reached" />
			</span>
			<div className="min-w-0">
				<p className="font-semibold text-muted-foreground text-xs uppercase tracking-wider">
					{scope}
				</p>
				<p className="font-bold">
					{milestone.stretch ? "Stretch milestone" : "Milestone"} reached:{" "}
					{milestone.percent}%
				</p>
				<p className="text-muted-foreground text-sm">{line(milestone)}</p>
			</div>
		</div>
	);
}

/** At most this many toasts at once; the rest show on the meter. */
const MAX_TOASTS = 2;

/**
 * A pop when a milestone is reached while the page is open: a toast with the
 * stamped token and a bright chime. Only live: the first render (page load)
 * just remembers what is already reached.
 */
export function useMilestoneToast(
	milestones: CommunityMilestone[],
	scope: string
) {
	const seen = useRef<Set<number> | null>(null);
	useEffect(() => {
		const before = seen.current;
		seen.current = new Set(
			milestones.filter((m) => m.reached).map((m) => m.percent)
		);
		if (!before) {
			return;
		}
		const fresh = freshlyReached(before, milestones).reverse();
		if (fresh.length === 0) {
			return;
		}
		playSfx("revealHigh");
		for (const m of fresh.slice(0, MAX_TOASTS)) {
			toast.custom(() => <MilestoneToastCard milestone={m} scope={scope} />, {
				duration: 6000,
			});
		}
	}, [milestones, scope]);
}
