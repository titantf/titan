"use client";

import { plainText } from "@hype/contracts/colour-codes";
import { type CSSProperties, useEffect } from "react";
import { ConfettiBurst } from "@/components/core/micro/confetti-burst";
import { seasonAt, seasonColor } from "@/components/seasons/season-look";
import { playSfx } from "@/lib/sfx";
import { toast } from "@/lib/toast";
import { isMilestone } from "./pass-look";
import { RewardArt } from "./pass-reward";
import type { PassData, PassReward } from "./types";

/**
 * The tier-up toast's body: a ticket stub with the new tier punched through
 * it in the season's colour, and the reward it paid when there is one. A
 * milestone gets confetti. Styles: `.bp-tierup` in battlepass.css.
 */
export function TierUpCard({
	tier,
	season,
	reward,
	passName,
}: {
	tier: number;
	season: Pick<PassData["season"], "number" | "startsAt">;
	/** The reward this tier paid (premium first if owned), if any. */
	reward?: PassReward | null;
	/** The pass's own name, for a pass that is not a numbered season. */
	passName?: string;
}) {
	return (
		<div
			className="bp-tierup"
			data-milestone={isMilestone(tier) ? "" : undefined}
			style={
				{
					"--season-at": `${seasonAt(season)}%`,
					"--season-color": seasonColor(season),
				} as CSSProperties
			}
		>
			<span className="bp-tierup-ticket">
				{isMilestone(tier) ? <ConfettiBurst count={18} spread={70} /> : null}
				<span className="bp-tierup-stub season-paint">
					<span className="bp-tierup-kicker">Tier</span>
					<span className="bp-tierup-num">{tier}</span>
				</span>
			</span>
			<div className="bp-tierup-body">
				<p className="bp-tierup-title">Tier {tier} reached</p>
				<p className="bp-tierup-sub">
					{reward
						? `You got ${plainText(reward.name)}`
						: (passName ?? `Season ${season.number} pass`)}
				</p>
			</div>
			{reward ? (
				<span aria-hidden="true" className="bp-tierup-art">
					<RewardArt reward={reward} season={season} size="sm" />
				</span>
			) : null}
		</div>
	);
}

/** Shows the tier-up toast and plays its chime. For live tier-ups only. */
export function showTierUp(
	tier: number,
	season: Pick<PassData["season"], "number" | "startsAt">,
	reward?: PassReward | null,
	passName?: string
) {
	playSfx("revealHigh");
	toast.custom(
		() => (
			<TierUpCard
				passName={passName}
				reward={reward}
				season={season}
				tier={tier}
			/>
		),
		{
			duration: 5000,
		}
	);
}

const KEY = "titan-pass-tier";

/** The reward a tier paid, premium first when owned. */
function paidAt(pass: PassData, tier: number): PassReward | null {
	const row = pass.tiers.find((r) => r.tier === tier);
	if (!row) {
		return null;
	}
	return (pass.premium ? row.premium : null) ?? row.free;
}

/**
 * Watches the pass tier and shows the tier-up toast (with its chime) when it
 * went up since this browser last saw it: one toast per climb, the newest
 * tier. The first sighting of a season only remembers it, so opening the page
 * never plays a sound for old news.
 */
export function useTierUpToast(pass: PassData | null) {
	const season = pass?.season.number ?? null;
	const tier = pass?.tier ?? null;
	// Only a new tier or season should fire; the rest of `pass` rides along.
	// biome-ignore lint/correctness/useExhaustiveDependencies: see above
	useEffect(() => {
		if (!pass || season === null || tier === null) {
			return;
		}
		let seen: { season: number; tier: number } | null = null;
		try {
			seen = JSON.parse(localStorage.getItem(KEY) ?? "null");
		} catch {
			seen = null;
		}
		if (seen && seen.season === season && tier > seen.tier) {
			showTierUp(tier, pass.season, paidAt(pass, tier));
		}
		try {
			localStorage.setItem(KEY, JSON.stringify({ season, tier }));
		} catch {
			// Private mode: no toast memory, nothing else changes.
		}
	}, [season, tier]);
}
