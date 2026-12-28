"use client";

import { plainText } from "@hype/contracts/colour-codes";
import { qualityColor } from "@hype/contracts/items";
import { cn } from "@hype/ui/lib/utils";
import {
	CalendarXIcon,
	CheckIcon,
	ChevronsRightIcon,
	LockIcon,
} from "lucide-react";
import type { CSSProperties } from "react";
import { ItemPicture } from "@/components/items/item-picture";
import { ItemTile } from "@/components/items/item-tile";
import { ColouredText } from "@/components/name-tags/coloured-text";
import type {
	BattlepassLevel,
	RewardItem,
} from "@/components/progression/types";
import { longestWord } from "@/lib/longest-word";
import type { TierState } from "./campaign-look";
import "@/battlepass.css";

const NO_DESCRIPTION = "No description.";

/** Names with more letters than this get the smaller size (`.bpc-name[data-long]`). */
const LONG_NAME = 32;

/**
 * The selected tier, large: the reward's render on a lit stage in its
 * rarity's colour, its name, rarity and tier, where it stands for the player
 * and the other rewards of the tier to switch between. Styles: `.bpc-show`
 * in battlepass-campaign.css.
 */
export function CampaignShowcase({
	level,
	item,
	state,
	reached,
	onPick,
	pops,
	className,
}: {
	level: BattlepassLevel;
	item: RewardItem;
	state: TierState;
	reached: number | null;
	onPick: (key: string) => void;
	/**
	 * The picture pops in, once the player picked something. On the page's first
	 * draw it just stands there: from nothing, the largest picture of the page
	 * counted as seen only seconds later on a slow phone (#1459).
	 */
	pops: boolean;
	className?: string;
}) {
	const rim = qualityColor(item.quality);
	const description =
		item.description && item.description !== NO_DESCRIPTION
			? item.description
			: null;
	const name = plainText(item.name);
	return (
		<section
			aria-label={`Tier ${level.level} rewards`}
			aria-live="polite"
			className={cn("bpc-show", className)}
			data-state={state}
			role="status"
			style={{ "--bpc-rim": rim } as CSSProperties}
		>
			<div className="bpc-stage">
				<span aria-hidden="true" className="bpc-stage-slab" />
				<span aria-hidden="true" className="bpc-stage-floor" />
				{/* The words beside it say the rest: no card on the stage. */}
				<span
					className="bpc-stage-art"
					data-pop={pops ? "" : undefined}
					key={item.key}
				>
					<ItemPicture item={item} preview={false} priority size={224} />
				</span>
				<span className="bpc-stage-tier">
					<span>Tier</span>
					<strong>{level.level}</strong>
				</span>
			</div>

			<div className="bpc-info">
				<p className="bpc-quality">
					<span aria-hidden="true" className="bpc-quality-dot" />
					{item.quality}
				</p>
				<h2
					className="bpc-name"
					data-long={name.length > LONG_NAME ? "" : undefined}
					style={{ "--bpc-longest": longestWord(name) } as CSSProperties}
				>
					<ColouredText text={item.name} />
				</h2>
				{/* Always there, clamped to 3 lines: the showcase keeps one height. */}
				<p className="bpc-desc">{description}</p>
				<StateLine level={level.level} reached={reached} state={state} />

				{/* Always there, one row that scrolls: no jump between tiers. */}
				<div className="bpc-also">
					<p className="bpc-also-label">
						{level.items.length}{" "}
						{level.items.length === 1 ? "reward" : "rewards"} in tier{" "}
						{level.level}
					</p>
					<ul className="bpc-also-list scroll-fade-x">
						{level.items.map((other) => (
							<li key={other.key}>
								<button
									aria-label={`${other.quality} ${plainText(other.name)}`}
									aria-pressed={other.key === item.key}
									className="bpc-also-btn"
									onClick={() => onPick(other.key)}
									type="button"
								>
									<ItemTile
										className="cursor-[inherit]"
										item={other}
										size={60}
										tooltip={false}
									/>
								</button>
							</li>
						))}
					</ul>
				</div>
			</div>
		</section>
	);
}

function StateLine({
	state,
	level,
	reached,
}: {
	state: TierState;
	level: number;
	reached: number | null;
}) {
	if (state === "earned") {
		return (
			<p className="bpc-state" data-state="earned">
				<CheckIcon aria-hidden="true" strokeWidth={3} />
				Earned. Paid out when you reached tier {level}.
			</p>
		);
	}
	if (state === "next") {
		return (
			<p className="bpc-state" data-state="next">
				<ChevronsRightIcon aria-hidden="true" />
				Your next tier.
			</p>
		);
	}
	if (state === "missed") {
		return (
			<p className="bpc-state" data-state="missed">
				<CalendarXIcon aria-hidden="true" />
				Not reached. This pass has ended.
			</p>
		);
	}
	if (state === "waiting") {
		return (
			<p className="bpc-state" data-state="waiting">
				<LockIcon aria-hidden="true" />
				Locked until the pass starts.
			</p>
		);
	}
	if (state === "ahead" && reached !== null) {
		const left = level - reached;
		return (
			<p className="bpc-state" data-state="ahead">
				<LockIcon aria-hidden="true" />
				{left} {left === 1 ? "tier" : "tiers"} past yours.
			</p>
		);
	}
	return null;
}
