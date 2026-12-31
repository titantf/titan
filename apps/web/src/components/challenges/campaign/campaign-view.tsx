"use client";

import { Empty, EmptyHeader, EmptyTitle } from "@hype/ui/components/empty";
import type { Route } from "next";
import { type ReactNode, useRef } from "react";

import { ListSearch } from "@/components/site/list-search";
import { NoMatches } from "@/components/site/list-search-states";
import { TAP_TALL } from "@/lib/tap-area";

import type { BoardCampaign } from "./campaign-leaderboard";
import { CampaignList, CampaignStrip } from "./campaign-list";
import {
	type Campaign,
	type CampaignGroup,
	laneOf,
	type ShowChoice,
} from "./campaign-model";
import { CampaignSlot } from "./campaign-slot";
import { CampaignSwitch } from "./campaign-switch";
import { type Asked, useCampaignScroll } from "./use-campaign-scroll";
import { useScrolledPast } from "./use-scrolled-past";

const EMPTY: Record<ShowChoice, string> = {
	all: "There are no campaigns to show right now",
	completed: "You have not finished a campaign yet",
	expired: "None of the campaigns you played have ended",
	live: "No campaigns are in progress right now",
};

/**
 * The Campaign tab's two columns: the campaign list on the left, pinned to the
 * end of the page, and on the right every listed campaign, one under the other
 * in the same order (titan#1860): its head, every step with its reward, and
 * the bonus (titan#1329). The list marks the one in view. A phone has a snap
 * strip instead, and once that has scrolled away a bar that opens the list
 * (titan#4589).
 */
export function CampaignView({
	asked,
	campaigns,
	groups,
	filtered,
	flat,
	newIds,
	show,
	query,
	words,
	nowMs,
	onLeaderboard,
	faq,
}: {
	/** The campaign that the address names. */
	asked: Asked;
	/** The campaigns of `groups`, in order. */
	campaigns: readonly Campaign[];
	groups: readonly CampaignGroup[];
	/** A search or a filter is on, so an empty list is their doing. */
	filtered: boolean;
	/** One list in the player's order instead of groups. */
	flat: boolean;
	/** Campaigns that came since the player's last visit (#1559). */
	newIds: ReadonlySet<string>;
	show: ShowChoice;
	query: string;
	words: readonly string[];
	nowMs: number;
	/** Opens the leaderboard of a whole campaign. */
	onLeaderboard: (campaign: BoardCampaign) => void;
	/** The questions, under the campaigns. */
	faq: ReactNode;
}) {
	const { drawn, pick, stack, viewed } = useCampaignScroll(campaigns, asked);
	const questions = useRef<HTMLHeadingElement>(null);
	const strip = useRef<HTMLDivElement>(null);
	const past = useScrolledPast(strip);
	const list = {
		flat,
		groups,
		newIds,
		nowMs,
		onSelect: pick,
		selected: viewed,
		show,
		words,
	};
	/** Past every campaign at once, with no step in the history. */
	const toQuestions = () => {
		questions.current?.scrollIntoView({ behavior: "instant" });
		questions.current?.focus({ preventScroll: true });
	};
	const nothing = filtered ? (
		<NoMatches
			clearHref={"/contracts/campaign" as Route}
			query={query}
			what="campaigns"
		/>
	) : (
		<Empty className="rounded-2xl bg-card py-10">
			<EmptyHeader>
				<EmptyTitle>{EMPTY[show]}</EmptyTitle>
			</EmptyHeader>
		</Empty>
	);
	return (
		<div>
			<CampaignSwitch
				campaign={campaigns.find((c) => c.set.id === viewed) ?? null}
				list={list}
				nothing={nothing}
				shown={past}
			/>
			<div className="space-y-4 md:grid md:grid-cols-[240px_minmax(0,1fr)] md:items-start md:gap-4 md:space-y-0 lg:grid-cols-[300px_minmax(0,1fr)] lg:gap-6">
				<aside className="space-y-4 md:sticky md:top-[calc(1rem+env(safe-area-inset-top))] md:flex md:max-h-[calc(100dvh-2rem-env(safe-area-inset-top))] md:flex-col">
					<ListSearch
						label="Search campaigns"
						placeholder="Steps, maps or rewards"
					/>
					<div
						className="hidden min-h-0 overflow-y-auto md:block md:pr-1"
						data-campaign-list
					>
						<CampaignList {...list} />
					</div>
					<div className="md:hidden" ref={strip}>
						<CampaignStrip {...list} />
					</div>
					{/* With no campaign in between, the questions are in view already. */}
					{campaigns.length > 0 ? (
						<button
							className={`${TAP_TALL} shrink-0 self-start text-muted-foreground text-sm underline-offset-4 hover:text-foreground hover:underline md:px-2`}
							onClick={toQuestions}
							type="button"
						>
							Questions about campaigns
						</button>
					) : null}
				</aside>
				<div className="min-w-0 space-y-8">
					<div className="space-y-4 lg:space-y-6" ref={stack}>
						{campaigns.map((campaign) => (
							<CampaignSlot
								campaign={campaign}
								drawn={drawn.has(campaign.set.id)}
								key={campaign.set.id}
								lane={laneOf(campaign.set, show)}
								nowMs={nowMs}
								onLeaderboard={onLeaderboard}
							/>
						))}
					</div>
					{campaigns.length === 0 ? nothing : null}
					<section aria-labelledby="campaign-faq" className="space-y-3">
						<h2
							className="scroll-mt-4 font-display font-semibold text-lg outline-none max-md:scroll-mt-[calc(4.5rem+env(safe-area-inset-top))]"
							id="campaign-faq"
							ref={questions}
							tabIndex={-1}
						>
							Questions
						</h2>
						{faq}
					</section>
				</div>
			</div>
		</div>
	);
}
