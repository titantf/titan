"use client";

import { levelsAt, tierSegments } from "@hype/contracts/steps";
import { cn } from "@hype/ui/lib/utils";
import { type ReactNode, useEffect, useRef, useState } from "react";

import { RollingNumber } from "@/components/core/micro/rolling-number";
import { CountStepper, Stepper } from "@/components/steps/stepper";
import { Timeline } from "@/components/steps/timeline";
import {
	freshlyReached,
	nextMilestone,
	shownPercent,
	sortMilestones,
} from "./logic";
import { MilestoneToken } from "./milestone-token";
import type { CommunityMilestone } from "./types";
import "@/community.css";

/** What sets a milestone apart: a server boost, a stretch, or nothing. */
function tagOf(m: CommunityMilestone): string | null {
	if (m.kind === "boost") {
		return "Server boost";
	}
	return m.stretch ? "Stretch" : null;
}

function stateWord(
	m: CommunityMilestone,
	next: CommunityMilestone | null,
	boostLive: string | null | undefined
): string {
	if (m.kind === "boost" && m.reached && boostLive) {
		return boostLive;
	}
	if (m.reached) {
		return m.paidToYou ? "Paid to you" : "Reached";
	}
	return next?.percent === m.percent ? "Next up" : "Ahead";
}

/**
 * Live: milestones that flip to reached after the first render are read out.
 * The first render only remembers.
 */
function useReachedNews(milestones: CommunityMilestone[]): string {
	const before = useRef<Set<number> | null>(null);
	const [said, setSaid] = useState("");
	useEffect(() => {
		const prev = before.current;
		before.current = new Set(
			milestones.filter((m) => m.reached).map((m) => m.percent)
		);
		const now = prev ? freshlyReached(prev, milestones) : [];
		if (now.length > 0) {
			setSaid(
				now
					.map((m) => `Milestone reached: ${m.percent}%, ${m.reward}.`)
					.join(" ")
			);
		}
	}, [milestones]);
	return said;
}

/** The milestones as stages: with their rewards, or only the nodes (`sm`). */
function Milestones({
	boostLive,
	label,
	percent,
	size,
	sorted,
}: {
	boostLive: string | null | undefined;
	label: string;
	percent: number;
	size: "lg" | "sm";
	sorted: CommunityMilestone[];
}) {
	const next = nextMilestone(sorted);
	const last = sorted.findLast((m) => m.reached)?.percent ?? 0;
	// The server says what is reached: the line never runs ahead of it.
	const { lead, levels } = levelsAt(
		sorted.map((m) => m.percent),
		next ? Math.max(last, Math.min(percent, next.percent - 0.01)) : last
	);
	if (size === "sm") {
		const reached = levels.filter(({ state }) => state !== "next").length;
		return (
			<Stepper
				label={`${label}, ${reached} of ${levels.length} milestones reached`}
				lead={lead}
				segments={tierSegments(
					reached,
					levels.length,
					levels[reached - 1]?.share ?? null
				)}
			/>
		);
	}
	return (
		<Timeline
			className="[--tl-min:7rem]"
			label={label}
			lead={lead}
			noun="Milestone"
			stops={sorted.flatMap((m, i) => {
				const level = levels[i];
				const tag = tagOf(m);
				return level
					? [
							{
								...level,
								art: <MilestoneToken kind={m.kind} />,
								big: true,
								id: String(m.percent),
								over: (
									<>
										{tag ? (
											<span className="block text-muted-foreground">{tag}</span>
										) : null}
										<b className="block font-display font-extrabold text-base tabular-nums">
											{m.percent}%
										</b>
									</>
								),
								under: (
									<>
										<span className="block font-semibold text-sm leading-tight">
											{m.reward}
										</span>
										<span
											className={cn(
												"mt-0.5 block",
												m.reached
													? "font-semibold text-(--cg-ok)"
													: "text-muted-foreground"
											)}
										>
											{stateWord(m, next, boostLive)}
										</span>
									</>
								),
							},
						]
					: [];
			})}
		/>
	);
}

/**
 * A community goal: the big percent over a timeline of its milestones (#7003),
 * each with its percent above and its reward below. Past 100% the line to a
 * stretch milestone runs hot. Without milestones it is one plain bar.
 * `size="sm"` has no percent and no words, for the track gauges and the home
 * widget. Styles: `.cg-meter` in community.css.
 */
export function GoalMeter({
	percent,
	milestones,
	label = "Community goal",
	size = "lg",
	caption,
	boostLive,
	className,
}: {
	/** Unclamped: 162 is fine. */
	percent: number;
	milestones: CommunityMilestone[];
	label?: string;
	size?: "lg" | "sm";
	/** Shown across from the big percent. */
	caption?: ReactNode;
	/** The server boost's live line ("Live, 31h left") while it runs. */
	boostLive?: string | null;
	className?: string;
}) {
	const shown = shownPercent(percent);
	const said = useReachedNews(milestones);
	return (
		<div
			className={cn("cg-meter", className)}
			data-over={percent > 100 ? "" : undefined}
		>
			{size === "sm" ? null : (
				<div className="cg-readout">
					<p className="cg-percent">
						<RollingNumber value={shown} />
						<span className="cg-percent-sign">%</span>
					</p>
					{caption ? <div className="cg-caption">{caption}</div> : null}
				</div>
			)}
			{milestones.length > 0 ? (
				<Milestones
					boostLive={boostLive}
					label={`${label}, ${shown}%`}
					percent={percent}
					size={size}
					sorted={sortMilestones(milestones)}
				/>
			) : (
				<CountStepper label={label} max={100} value={shown} />
			)}
			<span aria-live="polite" className="sr-only" role="status">
				{said}
			</span>
		</div>
	);
}
