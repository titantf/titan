import { plainPlayerName } from "@hype/contracts/colour-codes";
import {
	type CommunityReward,
	communityRewardText,
} from "@hype/contracts/community-rewards";
import { fullNumber } from "@hype/contracts/number-format";
import { cn } from "@hype/ui/lib/utils";
import { CheckIcon, UsersIcon } from "lucide-react";
import { useId } from "react";

import { Num } from "@/components/core/num";
import { PlayerPicture } from "@/components/player/player-picture";
import { PlayerLink } from "@/components/social/profile-hover";

import { CommunityRewardTiles, type RewardArt } from "./community-reward-tiles";
import { weekResult } from "./past-weeks-model";
import type { CommunityWeekPaid, RecentCommunityWeek } from "./types";

/** The goal's own reward, the same for everyone who helped. */
const GOAL_CHEST: CommunityReward = {
	chests: [{ count: 1, tier: "legendary" }],
	gems: 0,
};

function Result({ week }: { week: RecentCommunityWeek }) {
	const { reached, text } = weekResult(week);
	return (
		<p
			className={cn(
				"inline-flex shrink-0 items-center gap-1 font-semibold text-xs tabular-nums",
				reached
					? "text-emerald-700 dark:text-emerald-400"
					: "text-muted-foreground"
			)}
		>
			{reached ? <CheckIcon aria-hidden="true" className="size-3.5" /> : null}
			{text}
		</p>
	);
}

/** How many helped, and the best of them; each face opens the profile. */
function Helpers({ week }: { week: RecentCommunityWeek }) {
	const players = week.participants ?? 0;
	const top = week.topContributors ?? [];
	if (players === 0 && top.length === 0) {
		return null;
	}
	return (
		<div className="flex flex-wrap items-center justify-between gap-x-3">
			{players > 0 ? (
				<p className="inline-flex items-center gap-1.5 text-muted-foreground">
					<UsersIcon aria-hidden="true" className="size-4" />
					<span className="tabular-nums">
						<Num value={players} />{" "}
						{players === 1 ? "player helped" : "players helped"}
					</span>
				</p>
			) : null}
			{top.length > 0 ? (
				<ol
					aria-label={`Top players of week ${week.week}`}
					className="-mx-1.5 flex flex-wrap"
				>
					{top.map(({ points, user }, i) => (
						<li key={user.userId}>
							<PlayerLink
								aria-label={`#${i + 1} ${plainPlayerName(user.name) || "Player"}, ${fullNumber(points)} points`}
								className="flex size-11 items-center justify-center rounded-full outline-none focus-visible:ring-2 focus-visible:ring-ring"
								steamId={user.steamId}
							>
								<PlayerPicture className="size-8" player={user} />
							</PlayerLink>
						</li>
					))}
				</ol>
			) : null}
		</div>
	);
}

/** What the week paid: the chest for everyone, then all of it by place. */
function Paid({ art, paid }: { art: RewardArt; paid: CommunityWeekPaid }) {
	return (
		<div className="space-y-3">
			{paid.everyone ? (
				<div className="flex items-center gap-3">
					<CommunityRewardTiles art={art} reward={GOAL_CHEST} />
					<p className="min-w-0">Everyone who helped got a Legendary chest.</p>
				</div>
			) : null}
			{paid.places ? (
				<div className="space-y-2">
					<CommunityRewardTiles art={art} reward={paid.places} />
					<p className="tabular-nums">
						Paid by place: {communityRewardText(paid.places)} in all.
					</p>
				</div>
			) : null}
		</div>
	);
}

/**
 * The weeks before this one (#1504), newest first: the challenge, whether its
 * goal was met, who helped and what was really paid. A part the server has no
 * data for is left out.
 */
export function PastWeeks({
	art,
	weeks,
}: {
	art: RewardArt;
	weeks: readonly RecentCommunityWeek[];
}) {
	const titleId = useId();
	return (
		<section aria-labelledby={titleId} className="mt-5">
			<h3 className="font-bold text-base" id={titleId}>
				Past weeks
			</h3>
			{weeks.length === 0 ? (
				<p className="mt-1 text-muted-foreground text-sm">
					No past weeks yet. When a week ends, its result, top players and
					rewards show here.
				</p>
			) : (
				<ol className="mt-3 grid gap-2 md:grid-cols-2">
					{weeks.map((week) => (
						<li
							className="min-w-0 space-y-3 rounded-xl bg-tint p-3 text-sm"
							key={week.id}
						>
							<div className="flex items-start justify-between gap-3">
								<div className="min-w-0">
									<p className="text-muted-foreground text-xs">
										Week {week.week}
									</p>
									<h4 className="break-words font-semibold">
										{week.challengeName}
									</h4>
								</div>
								<Result week={week} />
							</div>
							<Helpers week={week} />
							{week.paid ? <Paid art={art} paid={week.paid} /> : null}
						</li>
					))}
				</ol>
			)}
		</section>
	);
}
