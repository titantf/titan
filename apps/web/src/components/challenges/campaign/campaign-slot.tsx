"use client";

import { memo, useRef } from "react";

import { CampaignBar } from "./campaign-bar";
import { reservedHeight } from "./campaign-follow";
import { CampaignHeader } from "./campaign-header";
import type { BoardCampaign } from "./campaign-leaderboard";
import type { Campaign, Show } from "./campaign-model";
import { CampaignSteps } from "./campaign-steps";
import { useScrolledPast } from "./use-scrolled-past";

/** A campaign's head, its steps, and the bar that stays while they scroll. */
function CampaignBody({
	campaign,
	lane,
	nowMs,
	onLeaderboard,
}: {
	campaign: Campaign;
	lane: Show;
	nowMs: number;
	onLeaderboard: (campaign: BoardCampaign) => void;
}) {
	const head = useRef<HTMLDivElement>(null);
	const past = useScrolledPast(head);
	return (
		<>
			<CampaignBar campaign={campaign} lane={lane} nowMs={nowMs} shown={past} />
			<div className="@container space-y-6">
				<div ref={head}>
					<CampaignHeader
						campaign={campaign}
						nowMs={nowMs}
						onLeaderboard={() => onLeaderboard(campaign.set)}
					/>
				</div>
				<CampaignSteps campaign={campaign} nowMs={nowMs} />
			</div>
		</>
	);
}

/**
 * One campaign of the scroll (titan#1860). Until it comes near the screen it
 * is its name in a card of about the right height. The scroll margins keep
 * the campaign and its buttons clear of the notch and of the bar, which on a
 * phone is always there (titan#4589).
 */
function Slot({
	campaign,
	drawn,
	...body
}: {
	campaign: Campaign;
	drawn: boolean;
	lane: Show;
	nowMs: number;
	onLeaderboard: (campaign: BoardCampaign) => void;
}) {
	const { id, name } = campaign.set;
	return (
		<section
			aria-label={name}
			className="relative scroll-mt-[calc(1rem+env(safe-area-inset-top))] rounded-2xl bg-card p-4 max-md:scroll-mt-[calc(4.5rem+env(safe-area-inset-top))] lg:p-6 [&_button]:scroll-mt-[calc(env(safe-area-inset-top)+0.25rem)] max-md:[&_button]:scroll-mt-[calc(4rem+env(safe-area-inset-top))]"
			data-blank={drawn ? undefined : ""}
			data-campaign={id}
			style={drawn ? undefined : { minHeight: reservedHeight(campaign) }}
		>
			{drawn ? (
				<CampaignBody campaign={campaign} {...body} />
			) : (
				<h2 className="font-display font-semibold text-[22px] leading-tight">
					{name}
				</h2>
			)}
		</section>
	);
}

/** Drawn again only for its own changes: a scroll goes past many of them. */
export const CampaignSlot = memo(Slot);
