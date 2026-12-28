"use client";

import { useEffect, useMemo, useState } from "react";
import type {
	BattlepassLevel,
	CampaignSummary,
} from "@/components/progression/types";
import { headline, openingTier, tierState } from "./campaign-look";
import { CampaignShowcase } from "./campaign-showcase";
import { CampaignTrack } from "./campaign-track";
import { showTierUp } from "./tier-up";
import "@/battlepass.css";

/**
 * The playable part of a campaign pass: the showcase of the picked reward on
 * top (one fixed height, so picking another never moves the track), the
 * track of every tier and every reward under it. Opens on the player's next tier
 * (signed out, on the last tier; on an ended pass, on the tier they finished
 * on) and plays the tier-up toast once when the
 * player reached a new tier since this browser last saw the pass.
 */
export function CampaignPass({
	campaign,
	levels,
	maxLevel,
	reached,
	started = true,
}: {
	campaign: CampaignSummary;
	/** The tiers shown (a search can hide some). */
	levels: BattlepassLevel[];
	maxLevel: number;
	reached: number | null;
	/** False before the pass begins. */
	started?: boolean;
}) {
	const { ended } = campaign;
	const [selected, setSelected] = useState(() =>
		openingTier(levels, reached, maxLevel, ended)
	);
	const [picked, setPicked] = useState<string | null>(null);
	const [touched, setTouched] = useState(false);

	// A new search can hide the picked tier: fall back to the nearest shown.
	const level = useMemo(() => {
		const found = levels.find((l) => l.level === selected);
		if (found) {
			return found;
		}
		const fallback = openingTier(levels, reached, maxLevel, ended);
		return levels.find((l) => l.level === fallback) ?? null;
	}, [levels, selected, reached, maxLevel, ended]);

	useCampaignTierUp(campaign, levels, reached);

	if (!level) {
		return null;
	}
	const item =
		level.items.find((i) => i.key === picked) ?? headline(level.items);
	return (
		<div className="bpc-pass">
			{item ? (
				<CampaignShowcase
					item={item}
					level={level}
					onPick={(key) => {
						setPicked(key);
						setTouched(true);
					}}
					pops={touched}
					reached={reached}
					state={tierState(level.level, reached, ended, started)}
				/>
			) : null}
			<CampaignTrack
				ended={ended}
				levels={levels}
				maxLevel={maxLevel}
				onSelect={(next, key) => {
					setSelected(next);
					setPicked(key);
					setTouched(true);
				}}
				picked={item?.key ?? null}
				reached={reached}
				selected={level.level}
				started={started}
			/>
		</div>
	);
}

const KEY = "titan-campaign-tier";

/**
 * Shows the tier-up toast (with its chime) when the player's tier on this
 * pass went up since this browser last saw it. The first sighting only
 * remembers the tier, so opening the page never plays a sound for old news.
 */
function useCampaignTierUp(
	campaign: CampaignSummary,
	levels: readonly BattlepassLevel[],
	reached: number | null
) {
	// Only a new tier on a new pass should fire; the levels ride along.
	// biome-ignore lint/correctness/useExhaustiveDependencies: see above
	useEffect(() => {
		if (reached === null) {
			return;
		}
		const key = `${KEY}:${campaign.slug}`;
		let seen: number | null = null;
		try {
			const raw = localStorage.getItem(key);
			seen = raw === null ? null : Number(raw);
		} catch {
			seen = null;
		}
		if (seen !== null && Number.isFinite(seen) && reached > seen) {
			const top = headline(
				levels.find((l) => l.level === reached)?.items ?? []
			);
			showTierUp(
				reached,
				{ number: 0, startsAt: campaign.startsAt },
				top
					? {
							image: top.image,
							kind: "flair",
							name: top.name,
							quality: top.quality,
						}
					: null,
				campaign.name
			);
		}
		try {
			localStorage.setItem(key, String(reached));
		} catch {
			// Private mode: no toast memory, nothing else changes.
		}
	}, [campaign.slug, reached]);
}
