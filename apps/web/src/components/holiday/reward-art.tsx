"use client";

import { cn } from "@hype/ui/lib/utils";
import type { ReactNode } from "react";
import { ColouredText } from "@/components/name-tags/coloured-text";
import {
	ChristmasSeasonBadgeArt,
	FrostNameArt,
	GingerbreadBannerArt,
	HolidayCrateArt,
	SnowfallEffectArt,
} from "./reward-art-scenes";
import {
	CandyCaneFrameArt,
	FairyLightsFrameArt,
	SantaHatArt,
	SnowyNameplateArt,
} from "./reward-art-worn";
import "@/seasons.css";
import "@/xmas-season.css";

/*
 * The Christmas Season's rewards, drawn: preview art for Engineering to
 * attach to catalog items (battle pass, crates, community goals). Our own
 * SVG and CSS. Styles: `.xmas-reward*` in xmas-season.css. The ids are
 * suggestions; the content list is in Shared/hype-christmas-season.md.
 */

export type HolidayRewardId =
	| "flair-santa-hat"
	| "frame-candy-cane"
	| "frame-fairy-lights"
	| "nameplate-snowy"
	| "effect-snowfall"
	| "banner-gingerbread"
	| "namestyle-frost"
	| "crate-holiday"
	| "badge-christmas-season";

/** What the reward is in the catalog (a suggestion for Engineering). */
export type HolidayRewardKind =
	| "flair"
	| "avatarFrame"
	| "nameplate"
	| "profileEffect"
	| "banner"
	| "nameStyle"
	| "crate"
	| "badge";

export interface HolidayReward {
	Art: (props: { className?: string }) => ReactNode;
	/** One line for the tile and the catalog. */
	blurb: string;
	id: HolidayRewardId;
	kind: HolidayRewardKind;
	name: string;
}

/** Every reward, by suggested catalog id. */
export const HOLIDAY_REWARD_ART: Record<HolidayRewardId, HolidayReward> = {
	"flair-santa-hat": {
		Art: SantaHatArt,
		blurb: "Sits on your avatar at a jaunty angle.",
		id: "flair-santa-hat",
		kind: "flair",
		name: "Santa Hat",
	},
	"frame-candy-cane": {
		Art: CandyCaneFrameArt,
		blurb: "A peppermint ring with a bow on the bottom.",
		id: "frame-candy-cane",
		kind: "avatarFrame",
		name: "Candy Cane Frame",
	},
	"frame-fairy-lights": {
		Art: FairyLightsFrameArt,
		blurb: "Warm bulbs round your avatar that slowly breathe.",
		id: "frame-fairy-lights",
		kind: "avatarFrame",
		name: "Fairy Lights Frame",
	},
	"nameplate-snowy": {
		Art: SnowyNameplateArt,
		blurb: "Pine plate, fresh snow, icicles underneath.",
		id: "nameplate-snowy",
		kind: "nameplate",
		name: "Snowy Nameplate",
	},
	"effect-snowfall": {
		Art: SnowfallEffectArt,
		blurb: "Snow drifts down over your profile.",
		id: "effect-snowfall",
		kind: "profileEffect",
		name: "Snowfall",
	},
	"banner-gingerbread": {
		Art: GingerbreadBannerArt,
		blurb: "Iced biscuit banner. Someone already had a bite.",
		id: "banner-gingerbread",
		kind: "banner",
		name: "Gingerbread Banner",
	},
	"namestyle-frost": {
		Art: FrostNameArt,
		blurb: "Your name in ice, icicles and all.",
		id: "namestyle-frost",
		kind: "nameStyle",
		name: "Frost",
	},
	"crate-holiday": {
		Art: HolidayCrateArt,
		blurb: "Gift wrapped. Definitely not coal.",
		id: "crate-holiday",
		kind: "crate",
		name: "Holiday Crate",
	},
	"badge-christmas-season": {
		Art: ChristmasSeasonBadgeArt,
		blurb: "Tier 50 of the pass, or the community at 100%.",
		id: "badge-christmas-season",
		kind: "badge",
		name: "Christmas Season 2026",
	},
};

export const HOLIDAY_REWARDS: HolidayReward[] =
	Object.values(HOLIDAY_REWARD_ART);

const KIND_LABEL: Record<HolidayRewardKind, string> = {
	avatarFrame: "Avatar frame",
	badge: "Badge",
	banner: "Profile banner",
	crate: "Crate",
	flair: "Flair",
	nameStyle: "Name style",
	nameplate: "Nameplate",
	profileEffect: "Profile effect",
};

/** A preview tile: the art on a winter night, its name and kind below. */
export function HolidayRewardTile({
	reward,
	className,
}: {
	reward: HolidayReward;
	className?: string;
}) {
	const { Art } = reward;
	return (
		<figure className={cn("xmas-reward", className)} data-reward={reward.id}>
			<div className="xmas-reward-stage">
				<Art className="xmas-reward-art" />
			</div>
			<figcaption className="xmas-reward-caption">
				<span className="xmas-reward-kind">{KIND_LABEL[reward.kind]}</span>
				<span className="xmas-reward-name">
					<ColouredText text={reward.name} />
				</span>
				<span className="xmas-reward-blurb">{reward.blurb}</span>
			</figcaption>
		</figure>
	);
}

/** Every reward as a grid of tiles. */
export function HolidayRewardGrid({ className }: { className?: string }) {
	return (
		<div className={cn("xmas-reward-grid", className)}>
			{HOLIDAY_REWARDS.map((r) => (
				<HolidayRewardTile key={r.id} reward={r} />
			))}
		</div>
	);
}
