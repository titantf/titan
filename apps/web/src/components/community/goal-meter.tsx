"use client";

import { cn } from "@hype/ui/lib/utils";
import {
	type CSSProperties,
	type ReactNode,
	useEffect,
	useRef,
	useState,
} from "react";

import { RollingNumber } from "@/components/core/micro/rolling-number";
import { prefersReducedMotion } from "@/lib/a11y";
import {
	clampPercent,
	freshlyReached,
	meterMax,
	meterPosition,
	nextMilestone,
	passTime,
	shownPercent,
	sortMilestones,
} from "./logic";
import { MilestoneToken, tokenState } from "./milestone-token";
import type { CommunityMilestone } from "./types";
import "@/seasons.css";
import "@/community.css";

/** How long the fill takes to pour in (keep in step with `.cg-fill`). */
const FILL_MS = 1800;

function motionAllowed(): boolean {
	if (typeof window === "undefined") {
		return false;
	}
	if (document.documentElement.hasAttribute("data-quiet")) {
		return false;
	}
	return !prefersReducedMotion();
}

/** True once the element has been on screen (at once without motion). */
function useSeen<T extends Element>() {
	const ref = useRef<T | null>(null);
	const [seen, setSeen] = useState(false);
	const [intro, setIntro] = useState(false);
	useEffect(() => {
		const el = ref.current;
		if (
			!(el && motionAllowed()) ||
			typeof IntersectionObserver === "undefined"
		) {
			setSeen(true);
			return;
		}
		let timer: ReturnType<typeof setTimeout> | undefined;
		const io = new IntersectionObserver(
			(entries) => {
				if (entries.some((e) => e.isIntersecting)) {
					io.disconnect();
					setSeen(true);
					setIntro(true);
					timer = setTimeout(() => setIntro(false), FILL_MS + 900);
				}
			},
			{ threshold: 0.35 }
		);
		io.observe(el);
		return () => {
			io.disconnect();
			if (timer) {
				clearTimeout(timer);
			}
		};
	}, []);
	return { intro, ref, seen };
}

function valueText(
	percent: number,
	milestones: CommunityMilestone[],
	next: CommunityMilestone | null
): string {
	const reached = sortMilestones(milestones).filter((m) => m.reached);
	const parts = [`${shownPercent(percent)}% of the goal.`];
	if (reached.length > 0) {
		parts.push(
			`Reached: ${reached.map((m) => `${m.percent}%, ${m.reward}`).join("; ")}.`
		);
	}
	parts.push(
		next ? `Next: ${next.percent}%, ${next.reward}.` : "All milestones reached."
	);
	return parts.join(" ");
}

/** The tag after a milestone's percent: a server boost, a stretch, or none. */
function LegendTag({ m }: { m: CommunityMilestone }) {
	if (m.kind === "boost") {
		return <span className="cg-legend-tag">Server boost</span>;
	}
	if (m.stretch) {
		return (
			<span className="cg-legend-tag" data-stretch="">
				Stretch
			</span>
		);
	}
	return null;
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
	if (next?.percent === m.percent) {
		return "Next up";
	}
	return m.stretch ? "Stretch" : "Ahead";
}

/**
 * Live: milestones that flip to reached after the first render stamp down
 * and are read out. The first render only remembers.
 */
function useFreshMilestones(milestones: CommunityMilestone[]) {
	const before = useRef<Set<number> | null>(null);
	const [fresh, setFresh] = useState<ReadonlySet<number>>(new Set());
	const [said, setSaid] = useState("");
	useEffect(() => {
		const prev = before.current;
		before.current = new Set(
			milestones.filter((m) => m.reached).map((m) => m.percent)
		);
		if (!prev) {
			return;
		}
		const now = freshlyReached(prev, milestones);
		if (now.length === 0) {
			return;
		}
		setFresh(new Set(now.map((m) => m.percent)));
		setSaid(
			now.map((m) => `Milestone reached: ${m.percent}%, ${m.reward}.`).join(" ")
		);
		const t = setTimeout(() => setFresh(new Set()), FILL_MS + 600);
		return () => clearTimeout(t);
	}, [milestones]);
	return { fresh, said };
}

/** The stamped tokens above the gauge, slammed down as the fill passes. */
function MeterRail({
	sorted,
	next,
	end,
	at,
	fresh,
	intro,
}: {
	sorted: CommunityMilestone[];
	next: CommunityMilestone | null;
	end: number;
	at: number;
	fresh: ReadonlySet<number>;
	intro: boolean;
}) {
	return (
		<div aria-hidden="true" className="cg-rail">
			{sorted.map((m) => {
				const pos = meterPosition(m.percent, end);
				const state = tokenState(m, next);
				const live = fresh.has(m.percent);
				return (
					<span
						className="cg-pin"
						data-state={state}
						key={m.percent}
						style={{ left: `${pos}%` }}
					>
						<span className="cg-slot" />
						<MilestoneToken
							delay={live ? 500 : passTime(at > 0 ? pos / at : 1, FILL_MS) - 60}
							milestone={m}
							stamp={live || intro}
							state={state}
						/>
					</span>
				);
			})}
		</div>
	);
}

/** The gauge itself: the track, the overdrive zone, the fill and the notches. */
function MeterHousing({
	percent,
	sorted,
	next,
	end,
	overAt,
	label,
	size,
	paint,
}: {
	percent: number;
	sorted: CommunityMilestone[];
	next: CommunityMilestone | null;
	end: number;
	overAt: number | null;
	label: string;
	size: "lg" | "md" | "sm";
	paint: "weekly" | "season";
}) {
	return (
		<div
			aria-label={label}
			aria-valuemax={end}
			aria-valuemin={0}
			aria-valuenow={Math.round(clampPercent(percent, end))}
			aria-valuetext={valueText(percent, sorted, next)}
			className="cg-housing"
			role="progressbar"
		>
			<div className="cg-track">
				{overAt === null ? null : (
					<span className="cg-over-zone">
						{size === "sm" ? null : (
							<span className="cg-over-label">Overdrive</span>
						)}
					</span>
				)}
				<span className={cn("cg-fill", paint === "season" && "season-paint")}>
					{overAt === null ? null : <span className="cg-fill-hot" />}
				</span>
				<span className="cg-edge" />
				{sorted.map((m) => (
					<span
						className="cg-notch"
						data-reached={m.reached ? "" : undefined}
						key={m.percent}
						style={{ left: `${meterPosition(m.percent, end)}%` }}
					/>
				))}
			</div>
		</div>
	);
}

/** The percent under each milestone. */
function MeterScale({
	sorted,
	end,
}: {
	sorted: CommunityMilestone[];
	end: number;
}) {
	return (
		<div aria-hidden="true" className="cg-scale">
			{sorted.map((m) => (
				<span
					data-reached={m.reached ? "" : undefined}
					key={m.percent}
					style={{ left: `${meterPosition(m.percent, end)}%` }}
				>
					{m.percent}%
				</span>
			))}
		</div>
	);
}

/** Every milestone as a line: its token, percent, reward and state. */
function MeterLegend({
	sorted,
	next,
	boostLive,
}: {
	sorted: CommunityMilestone[];
	next: CommunityMilestone | null;
	boostLive: string | null | undefined;
}) {
	return (
		<ul className="cg-legend">
			{sorted.map((m) => {
				const state = tokenState(m, next);
				return (
					<li
						className="cg-legend-item"
						data-boost={m.kind === "boost" ? "" : undefined}
						data-live={
							m.kind === "boost" && m.reached && boostLive ? "" : undefined
						}
						data-state={state}
						key={m.percent}
					>
						<MilestoneToken
							className="cg-token-mini"
							milestone={m}
							state={state}
						/>
						<span className="min-w-0">
							<span className="cg-legend-top">
								<b>{m.percent}%</b>
								<LegendTag m={m} />
							</span>
							<span className="cg-legend-reward">{m.reward}</span>
							<span className="cg-legend-state">
								{stateWord(m, next, boostLive)}
							</span>
						</span>
					</li>
				);
			})}
		</ul>
	);
}

/**
 * The hero piece: a big, chunky gauge in a bezel, like a stadium fundraising
 * thermometer laid on its side. Milestones sit on it as stamped tokens; past
 * 100% the track turns into a hazard-striped overdrive section behind a
 * chequered finish line. The fill pours in from empty the first time the
 * meter is on screen and the reached tokens slam down as it passes them.
 *
 * `max` is the meter's end (defaults to the highest stretch milestone, or
 * 100). `size="sm"` is a slim meter with notches only, for track gauges and
 * the home widget. Styles: `.cg-meter` in community.css.
 */
export function GoalMeter({
	percent,
	milestones,
	max,
	label = "Community goal",
	size = "lg",
	paint = "weekly",
	caption,
	legend = size !== "sm",
	boostLive,
	className,
}: {
	/** Unclamped: 162 is fine, the meter clamps it. */
	percent: number;
	milestones: CommunityMilestone[];
	max?: number;
	label?: string;
	size?: "lg" | "md" | "sm";
	paint?: "weekly" | "season";
	/** Shown across from the big percent (lg and md). */
	caption?: ReactNode;
	legend?: boolean;
	/** The server boost's live line ("Live, 31h left") while it runs. */
	boostLive?: string | null;
	className?: string;
}) {
	const end = max ?? meterMax(milestones);
	const sorted = sortMilestones(milestones);
	const next = nextMilestone(sorted);
	const at = meterPosition(percent, end);
	const overAt = end > 100 ? meterPosition(100, end) : null;
	const { intro, ref, seen } = useSeen<HTMLDivElement>();
	const { fresh, said } = useFreshMilestones(milestones);

	const tokens = size !== "sm" && sorted.length > 0;
	const shown = shownPercent(percent);

	return (
		<div
			className={cn("cg-meter", className)}
			data-full={at >= 100 ? "" : undefined}
			data-over={percent > 100 ? "" : undefined}
			data-paint={paint}
			data-seen={seen ? "" : undefined}
			data-size={size}
			data-tokens={tokens ? "" : undefined}
			ref={ref}
			style={
				{
					"--cg-at": `${seen ? at : 0}%`,
					"--cg-over-at": overAt === null ? "100%" : `${overAt}%`,
					"--cg-ticks": Math.max(1, Math.round(end / 5)),
				} as CSSProperties
			}
		>
			{size === "sm" ? null : (
				<div className="cg-readout">
					<p className="cg-percent">
						<RollingNumber value={seen ? shown : 0} />
						<span className="cg-percent-sign">%</span>
					</p>
					{caption ? <div className="cg-caption">{caption}</div> : null}
				</div>
			)}

			{tokens ? (
				<MeterRail
					at={at}
					end={end}
					fresh={fresh}
					intro={intro}
					next={next}
					sorted={sorted}
				/>
			) : null}

			<MeterHousing
				end={end}
				label={label}
				next={next}
				overAt={overAt}
				paint={paint}
				percent={percent}
				size={size}
				sorted={sorted}
			/>

			{tokens ? <MeterScale end={end} sorted={sorted} /> : null}

			{legend && sorted.length > 0 ? (
				<MeterLegend boostLive={boostLive} next={next} sorted={sorted} />
			) : null}

			<span aria-live="polite" className="sr-only" role="status">
				{said}
			</span>
		</div>
	);
}
