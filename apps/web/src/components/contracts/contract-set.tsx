"use client";

import { cn } from "@hype/ui/lib/utils";
import { ClockIcon } from "lucide-react";
import { type CSSProperties, useEffect, useState } from "react";
import { ConfettiBurst } from "@/components/core/micro/confetti-burst";
import { playSfx } from "@/lib/sfx";

import { ContractCard, RewardChips } from "./contract-card";
import { ContractCountdown } from "./contract-countdown";
import { allComplete, completedCount } from "./contract-math";
import type { ContractCardData, ContractSetData } from "./types";
import "@/contracts.css";

/** The last pip lands after the stamp hits; contracts.css uses the same. */
const PIP_DELAY_MS = 420;
const BONUS_DELAY_MS = 900;

interface Track {
	done: number;
	/** The newest pip landed while the page was open. */
	landed: number | null;
	/** The bonus filled while the page was open. */
	liveBonus: boolean;
	n: number;
}

/**
 * The bonus track: one pip per contract, linked by a rail that fills as they
 * land, then the bonus plate, which fills when the last one lands.
 */
/** How far along the rail the done pips reach, 0 .. 1 (one pip: all or none). */
function railShare(done: number, total: number): number {
	if (total > 1) {
		return Math.max(0, done - 1) / (total - 1);
	}
	return done > 0 ? 1 : 0;
}

function BonusTrack({ set }: { set: ContractSetData }) {
	const total = set.contracts.length;
	const done = completedCount(set.contracts);
	const full = allComplete(set.contracts) || set.bonus.claimed;

	const [track, setTrack] = useState<Track>({
		done,
		landed: null,
		liveBonus: false,
		n: 0,
	});
	if (track.done !== done) {
		const grew = done > track.done;
		setTrack({
			done,
			landed: grew ? done - 1 : null,
			liveBonus: grew && done === total,
			n: grew ? track.n + 1 : track.n,
		});
	}

	// biome-ignore lint/correctness/useExhaustiveDependencies: once per landing
	useEffect(() => {
		if (track.n === 0 || track.landed === null) {
			return;
		}
		const timers = [setTimeout(() => playSfx("tick"), PIP_DELAY_MS)];
		if (track.liveBonus) {
			timers.push(setTimeout(() => playSfx("coin"), BONUS_DELAY_MS));
		}
		return () => {
			for (const t of timers) {
				clearTimeout(t);
			}
		};
	}, [track.n]);

	const railTo = railShare(done, total);
	return (
		<div
			className="ct-track"
			data-full={full ? "" : undefined}
			data-live={track.liveBonus ? "" : undefined}
		>
			<div className="ct-track-pips">
				<ol
					aria-hidden="true"
					className="ct-pips"
					style={{ "--ct-rail": railTo } as CSSProperties}
				>
					{set.contracts.map((c, i) => (
						<li
							className="ct-pip"
							data-done={i < done ? "" : undefined}
							data-landed={track.landed === i ? "" : undefined}
							key={track.landed === i ? `${c.id}-${track.n}` : c.id}
						/>
					))}
				</ol>
				<p className="ct-track-count">
					<span className="tabular-nums">
						{done} of {total}
					</span>{" "}
					complete
				</p>
			</div>
			<div className="ct-bonus">
				<span aria-hidden="true" className="ct-bonus-fill" />
				{track.liveBonus ? (
					<ConfettiBurst
						className="ct-bonus-burst"
						count={18}
						key={track.n}
						spread={90}
					/>
				) : null}
				<p className="ct-bonus-label">
					{full ? "Bonus paid" : `Finish all ${total} for a bonus`}
				</p>
				<RewardChips paid={full} reward={set.bonus.reward} />
			</div>
			<span aria-live="polite" className="sr-only" role="status">
				{track.liveBonus ? "All contracts complete. Bonus paid." : ""}
			</span>
		</div>
	);
}

/**
 * A daily or weekly set: the heading and countdown, the bonus track, then the
 * cards (3 across for dailies, 3 + 2 for weeklies, one column on a phone).
 * `onReroll` may return a promise; the card shows it is busy until it settles.
 */
export function ContractSet({
	set,
	onReroll,
	className,
}: {
	set: ContractSetData;
	onReroll?: (contract: ContractCardData) => unknown;
	className?: string;
}) {
	const [rerolling, setRerolling] = useState<string | null>(null);
	const daily = set.kind === "daily";
	const canReroll = Boolean(onReroll) && set.rerollsLeft > 0;

	const reroll = async (c: ContractCardData) => {
		if (!onReroll || rerolling) {
			return;
		}
		setRerolling(c.id);
		try {
			await onReroll(c);
		} finally {
			setRerolling(null);
		}
	};

	return (
		<section
			aria-labelledby={`ct-${set.kind}-title`}
			className={cn("ct-set", className)}
			data-kind={set.kind}
		>
			<header className="ct-set-head">
				<div className="min-w-0">
					<h2 className="ct-set-title" id={`ct-${set.kind}-title`}>
						{daily ? "Daily contracts" : "Weekly contracts"}
					</h2>
					<p className="ct-set-sub">
						<ClockIcon aria-hidden="true" />
						<ContractCountdown resetsAt={set.resetsAt} />
						{daily ? (
							<span className="ct-set-rerolls">
								{set.rerollsLeft > 0 ? "1 free reroll left" : "Reroll used"}
							</span>
						) : null}
					</p>
				</div>
				<BonusTrack set={set} />
			</header>
			<ul className="ct-grid" data-count={set.contracts.length}>
				{set.contracts.map((c, i) => (
					// Keyed by slot, not id: a rerolled contract flips in the same card.
					// biome-ignore lint/suspicious/noArrayIndexKey: slots are fixed
					<li key={i}>
						<ContractCard
							contract={c}
							onReroll={canReroll ? reroll : undefined}
							rerolling={rerolling === c.id}
						/>
					</li>
				))}
			</ul>
		</section>
	);
}
