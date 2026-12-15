"use client";

import { plainText } from "@hype/contracts/colour-codes";
import { qualityColor } from "@hype/contracts/items";
import { cn } from "@hype/ui/lib/utils";
import { CheckIcon, ChevronsRightIcon, LockIcon } from "lucide-react";
import type { CSSProperties } from "react";
import { brandCardStill } from "@/components/items/brand-cards/spec";
import { itemFrame } from "@/components/items/item-image";
import { ColouredText } from "@/components/name-tags/coloured-text";
import type {
	BattlepassLevel,
	RewardItem,
} from "@/components/progression/types";
import type { TierState } from "./campaign-look";

const NO_DESCRIPTION = "No description.";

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
	className,
}: {
	level: BattlepassLevel;
	item: RewardItem;
	state: TierState;
	reached: number | null;
	onPick: (key: string) => void;
	className?: string;
}) {
	const rim = qualityColor(item.quality);
	const description =
		item.description && item.description !== NO_DESCRIPTION
			? item.description
			: null;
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
				{/* biome-ignore lint/performance/noImgElement: item renders come from the item CDN at arbitrary sizes. */}
				<img
					alt={plainText(item.name)}
					className="bpc-stage-art"
					decoding="async"
					draggable={false}
					height={224}
					key={item.key}
					src={brandCardStill(item.image, item.name) ?? item.image}
					width={224}
				/>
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
				<h2 className="bpc-name">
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
					<ul className="bpc-also-list">
						{level.items.map((other) => (
							<li key={other.key}>
								<button
									aria-label={`${other.quality} ${plainText(other.name)}`}
									aria-pressed={other.key === item.key}
									className="bpc-also-btn item-frame"
									onClick={() => onPick(other.key)}
									title={plainText(other.name)}
									type="button"
									{...itemFrame(other.quality)}
								>
									{/* biome-ignore lint/performance/noImgElement: item renders come from the item CDN at arbitrary sizes. */}
									<img
										alt=""
										decoding="async"
										draggable={false}
										height={48}
										loading="lazy"
										src={brandCardStill(other.image, other.name) ?? other.image}
										width={48}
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
