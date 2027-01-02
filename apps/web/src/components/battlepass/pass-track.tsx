"use client";

import { cn } from "@hype/ui/lib/utils";
import { LockIcon } from "lucide-react";
import { type CSSProperties, useEffect, useRef, useState } from "react";
import { seasonAt, seasonColor } from "@/components/seasons/season-look";
import { StepRail } from "@/components/steps/step-node";
import { prefersReducedMotion } from "@/lib/a11y";
import {
	isMilestone,
	PASS_TIERS,
	rewardState,
	rippleDelays,
	tierLabel,
	tierProgress,
	tierStep,
	unlocksOnPurchase,
	xpWords,
} from "./pass-look";
import { PassRewardTile } from "./pass-reward";
import type { PassData } from "./types";
import "@/battlepass.css";

const reducedMotion = () =>
	typeof window !== "undefined" &&
	(prefersReducedMotion() ||
		document.documentElement.hasAttribute("data-quiet"));

/**
 * The 50-tier track, a strip of ticket stubs. On a wide screen it scrolls
 * sideways: Free stubs on top, Premium below, the timeline between them,
 * filled up to the XP earned. On a phone each tier is a row (tier, free,
 * premium) in a list that scrolls in its own box, the current tier pinned.
 * Either way it opens on the current tier. Milestones (every tenth tier) are
 * wider; tier 50 holds the season badge.
 *
 * When premium arrives live, the reached premium stubs unlock in a ripple
 * along the track. Styles: `.bp-track` in battlepass.css.
 */
export function PassTrack({
	pass,
	className,
}: {
	pass: PassData;
	className?: string;
}) {
	const scroller = useRef<HTMLElement>(null);
	const look = { ...pass.season, status: "active" as const };

	// Premium bought while watching: the reached premium stubs ripple open.
	const before = useRef(pass);
	const [ripple, setRipple] = useState<Map<number, number> | null>(null);
	const timers = useRef<ReturnType<typeof setTimeout>[]>([]);
	useEffect(() => () => timers.current.forEach(clearTimeout), []);
	useEffect(() => {
		const prev = before.current;
		before.current = pass;
		if (pass.premium && !prev.premium) {
			const tiers = unlocksOnPurchase({ ...pass, premium: false });
			const delays = rippleDelays(tiers.length);
			setRipple(new Map(tiers.map((t, i) => [t, delays[i] ?? 0])));
			timers.current.push(
				setTimeout(() => setRipple(null), (delays.at(-1) ?? 0) + 900)
			);
		}
	}, [pass]);

	// Open on the current tier; follow it when it moves.
	const shownTier = useRef<number | null>(null);
	useEffect(() => {
		const box = scroller.current;
		if (!box) {
			return;
		}
		const first = shownTier.current === null;
		shownTier.current = pass.tier;
		const el = box.querySelector<HTMLElement>(
			`[data-tier="${Math.max(1, pass.tier)}"]`
		);
		if (!el) {
			return;
		}
		// Measured from the row before, so a pinned (sticky) row does not lie
		// about where it sits.
		const prev = el.previousElementSibling as HTMLElement | null;
		const left = prev ? prev.offsetLeft + prev.offsetWidth : 0;
		const top = prev ? prev.offsetTop + prev.offsetHeight : 0;
		box.scrollTo({
			behavior: first || reducedMotion() ? "instant" : "smooth",
			left: left + el.offsetWidth / 2 - box.clientWidth / 2,
			top: top - box.clientHeight / 3,
		});
	}, [pass.tier]);

	return (
		<div
			className={cn("bp-track", className)}
			data-premium={pass.premium ? "" : undefined}
			style={
				{
					"--season-at": `${seasonAt(look)}%`,
					"--season-color": seasonColor(look),
				} as CSSProperties
			}
		>
			<div aria-hidden="true" className="bp-lanes">
				<span className="bp-lane-label" data-lane="tier">
					Tier
				</span>
				<span className="bp-lane-label" data-lane="free">
					Free
				</span>
				<span className="bp-lane-label" data-lane="premium">
					{pass.premium ? null : <LockIcon strokeWidth={2.5} />}
					Premium
				</span>
			</div>
			<section
				aria-label={`Season ${pass.season.number} pass, ${pass.tiers.length} tiers`}
				// Sideways only: on a phone the list runs down and the current
				// tier is pinned at its top or bottom edge, where a fade would cover it.
				className="bp-scroll scroll-fade-x"
				ref={scroller}
				// biome-ignore lint/a11y/noNoninteractiveTabindex: a scroll box must take focus to scroll with the keyboard.
				tabIndex={0}
			>
				<ol className="bp-tiers">
					{pass.tiers.map((row) => {
						const step = tierStep(
							row.tier,
							pass.tier,
							PASS_TIERS,
							tierProgress(pass) / 100
						);
						const current = step.state === "current";
						const reached = row.tier <= pass.tier;
						const milestone = isMilestone(row.tier);
						const delay = ripple?.get(row.tier);
						const size = milestone ? "lg" : "md";
						return (
							<li
								className="bp-tier"
								data-current={current ? "" : undefined}
								data-final={row.tier === 50 ? "" : undefined}
								data-milestone={milestone ? "" : undefined}
								data-reached={reached ? "" : undefined}
								data-tier={row.tier}
								key={row.tier}
							>
								<span className="sr-only">{tierLabel(pass, row)}</span>
								<span aria-hidden="true" className="bp-here">
									<span className="bp-here-tier">Tier {row.tier}</span>
									{current ? (
										<span className="bp-here-xp">
											{xpWords(pass.xpIntoTier, pass.xpPerTier)}
										</span>
									) : null}
								</span>
								<span aria-hidden="true" className="bp-cell" data-lane="free">
									<PassRewardTile
										reward={row.free}
										season={pass.season}
										size={size}
										state={rewardState(pass, row, "free")}
									/>
								</span>
								<StepRail
									after={step.after}
									before={step.before}
									big={milestone}
									className="bp-rail"
									down="phone"
									mark={row.tier}
									reached={step.reached}
									share={step.share}
									state={step.state}
								/>
								<span
									aria-hidden="true"
									className="bp-cell"
									data-lane="premium"
								>
									<PassRewardTile
										delayMs={delay ?? 0}
										reward={row.premium}
										season={pass.season}
										size={size}
										state={rewardState(pass, row, "premium")}
										unlocking={delay !== undefined}
									/>
								</span>
							</li>
						);
					})}
				</ol>
			</section>
		</div>
	);
}
