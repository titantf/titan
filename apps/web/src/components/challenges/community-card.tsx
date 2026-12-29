"use client";

import { plainPlayerName } from "@hype/contracts/colour-codes";
import {
	COMMUNITY_GOAL_REWARD,
	communityGoalText,
	communityMultiplier,
	communityMultiplierText,
	communityTopText,
	rankByPoints,
} from "@hype/contracts/community-rewards";
import { ClockIcon, UsersIcon } from "lucide-react";
import dynamic from "next/dynamic";
import { useId, useState } from "react";

import { GoalMeter } from "@/components/community/goal-meter";
import { percentOf } from "@/components/community/logic";
import { OvertimeBar } from "@/components/community/overtime-bar";
import { TopContributors } from "@/components/community/top-contributors";
import type {
	CommunityContributor,
	CommunityMilestone,
} from "@/components/community/types";
import { useNow } from "@/components/community/use-now";
import { CurrencyText } from "@/components/core/currency-amount";
import { useOpenedOnce } from "@/components/core/lazy-dialog";
import { Num } from "@/components/core/num";
import { timeLeft } from "@/components/seasons/season-look";
import { ChallengeContractButton } from "@/components/servers/challenge-now/challenge-button";
import { ContractWant } from "@/components/servers/interested/want-later";
import { RelativeTime } from "@/components/site/relative-time";
import { profileHref } from "@/components/site/user-chip";
import { smallAvatar } from "@/lib/avatar";

import { communityContract } from "./challenge-place";
import { CommunityBonusLine } from "./community-bonus-line";
import { partText } from "./community-part";
import type { RewardArt } from "./community-reward-tiles";
import { CommunityTiers } from "./community-tiers";
import { OvertimeStages } from "./overtime-stages";
import { PastWeeks } from "./past-weeks";
import { pastWeeks } from "./past-weeks-model";
import type { CommunityOverview, CommunityPart } from "./types";
import "@/community.css";

// The inspect window is a chunk of its own, mounted at the first inspect.
const ItemDialog = dynamic(
	() => import("@/components/commerce/item-dialog").then((m) => m.ItemDialog),
	{ ssr: false }
);

type Week = NonNullable<CommunityOverview["current"]>;

/** What everyone who helped gets at 100%; more by place: CommunityTiers. */
function chestMilestone(week: Week, multiplier: number): CommunityMilestone {
	return {
		kind: "crate",
		paidToYou: false,
		percent: 100,
		reached: week.status === "completed",
		reward: `${multiplier > 1 ? communityGoalText(multiplier) : COMMUNITY_GOAL_REWARD} for everyone who helped`,
	};
}

function topOf(week: Week): CommunityContributor[] {
	return rankByPoints(week.topContributors).map((t) => {
		// Widened to string first: `Route ?? undefined` is too big a union for TypeScript.
		const href: string | null = profileHref(t.user?.steamId);
		return {
			amount: t.points,
			avatarUrl: smallAvatar(t.user?.avatar),
			href: href ?? undefined,
			// Steam names can carry chat colour tags ("<#ef8141>Name"): show the name only.
			name: plainPlayerName(t.user?.name) || "Unknown player",
			rank: t.rank,
		};
	});
}

function WeekPill({ week }: { week: Week }) {
	const now = useNow();
	if (week.status === "completed" && !week.overtime) {
		return (
			<p className="cg-pill" suppressHydrationWarning>
				<RelativeTime
					date={week.completedAt ?? week.expiresAt}
					prefix="Reached"
				/>
			</p>
		);
	}
	const left = timeLeft(week.expiresAt, now);
	return (
		<p className="cg-pill" suppressHydrationWarning>
			<ClockIcon aria-hidden="true" className="size-4" />
			{left ? `Resets in ${left}` : "Week over"}
		</p>
	);
}

/** The Overtime bar under the finished goal, with the time left (#1970). */
function WeekOvertime({
	overtime,
	week,
	you,
}: {
	overtime: NonNullable<Week["overtime"]>;
	week: Week;
	you: CommunityPart | null;
}) {
	return (
		<OvertimeBar
			className="mt-4"
			left={timeLeft(week.expiresAt, useNow())}
			overtime={overtime}
			yours={you ? (you.overtimePoints ?? 0) : undefined}
		/>
	);
}

/** "Your part": the viewer's points this week, their place and a stamp. */
function YourPart({
	byPlace,
	done,
	multiplier,
	you,
}: {
	byPlace: boolean;
	done: boolean;
	multiplier: number;
	you: CommunityPart | null;
}) {
	if (!you) {
		return (
			<section className="cg-you" data-state="out">
				<h3 className="font-bold text-base">Your part</h3>
				<p className="mt-2 text-muted-foreground text-sm">
					Sign in to see your points this week.
				</p>
			</section>
		);
	}
	const helped = you.points > 0;
	return (
		<section className="cg-you" data-state={helped ? "in" : "short"}>
			<div className="flex items-start justify-between gap-3">
				<div className="min-w-0">
					<h3 className="font-bold text-base">Your part</h3>
					<p className="cg-you-amount">
						<Num value={you.points} />
						<span className="cg-you-unit"> points</span>
					</p>
					{you.rank ? (
						<p className="mt-1 text-muted-foreground text-sm tabular-nums">
							#<Num value={you.rank} /> this week
						</p>
					) : null}
				</div>
				{helped || !done ? (
					<span className="cg-stamp" data-state={helped ? "in" : "short"}>
						{helped ? "Helped" : "Not yet"}
					</span>
				) : null}
			</div>
			<p className="mt-2 font-medium text-sm">
				<CurrencyText>
					{partText(you, { byPlace, done, multiplier })}
				</CurrencyText>
			</p>
		</section>
	);
}

/**
 * The weekly community goal, each part a card of its own (#1667): the
 * challenge with the big meter, the countdown and how many players helped, the
 * viewer's part, the top 10, what each place earns (#1406), then the weeks
 * before it (#1504). A chest opens its inspect window. Styles: `.cg-parts` in
 * community.css.
 */
export function CommunityCard({ data }: { data: CommunityOverview }) {
	const [inspect, setInspect] = useState<string | null>(null);
	const inspected = useOpenedOnce(inspect !== null);
	const art: RewardArt = { chests: data.chests, onInspect: setInspect };
	return (
		<>
			{data.current ? (
				<ThisWeek art={art} data={data} week={data.current} />
			) : (
				<NoWeek art={art} data={data} />
			)}
			{inspected ? (
				<ItemDialog
					itemId={inspect}
					onOpenChange={(open) => {
						if (!open) {
							setInspect(null);
						}
					}}
					onSelect={setInspect}
				/>
			) : null}
		</>
	);
}

/** Between two weeks: only the weeks before. */
function NoWeek({ art, data }: { art: RewardArt; data: CommunityOverview }) {
	const titleId = useId();
	return (
		<div className="cg-parts">
			<section
				aria-labelledby={titleId}
				className="cg-weekly"
				data-tone="titan"
			>
				<p className="cg-kicker">Community goal</p>
				<h2 className="cg-title mt-1.5" id={titleId}>
					No community goal this week
				</h2>
			</section>
			<PastWeeks art={art} weeks={pastWeeks(data)} />
		</div>
	);
}

function ThisWeek({
	art,
	data,
	week,
}: {
	art: RewardArt;
	data: CommunityOverview;
	week: Week;
}) {
	const titleId = useId();
	const done = week.status === "completed";
	const byPlace = week.rewardsByPlace === true;
	const multiplier = communityMultiplier(week.rewardMultiplier);
	const extra = communityMultiplierText(multiplier);
	// In Overtime the goal stays full: what is over it fills the bar below.
	const progress = week.overtime
		? Math.min(week.progress, week.goal)
		: week.progress;
	return (
		<div className="cg-parts">
			<section
				aria-labelledby={titleId}
				className="cg-weekly"
				data-tone="titan"
			>
				<header className="flex flex-wrap items-start justify-between gap-3">
					<div className="min-w-0 space-y-1.5">
						<p className="cg-kicker">
							<span className="cg-kicker-chip">Week {week.week}</span>
							{extra ? <span className="cg-kicker-chip">{extra}</span> : null}
							Community goal
						</p>
						<h2 className="cg-title" id={titleId}>
							{week.challengeName}
						</h2>
						<p className="font-medium text-muted-foreground">
							{done
								? `Goal reached. Everyone who helped got ${communityGoalText(multiplier)}.`
								: `Play on our servers to add to it. Everyone who helps gets ${communityGoalText(multiplier)} when it reaches 100%.`}
							{byPlace ? (
								<CurrencyText>{` ${communityTopText(multiplier)}`}</CurrencyText>
							) : null}
						</p>
					</div>
					<WeekPill week={week} />
				</header>

				<GoalMeter
					caption={
						<p className="cg-total">
							<b>
								<Num value={progress} />
							</b>
							<span className="text-muted-foreground">
								{" "}
								/ <Num value={week.goal} />
							</span>
						</p>
					}
					className="mt-6"
					label={`${week.challengeName}: community progress`}
					milestones={[chestMilestone(week, multiplier)]}
					percent={percentOf(progress, week.goal)}
				/>

				{week.overtime ? (
					<WeekOvertime
						overtime={week.overtime}
						week={week}
						you={data.you ?? null}
					/>
				) : null}

				<p className="mt-4 inline-flex items-center gap-2 font-semibold text-sm">
					<UsersIcon
						aria-hidden="true"
						className="size-4 text-muted-foreground"
					/>
					<Num value={week.participants} />{" "}
					{week.participants === 1 ? "player helped" : "players helped"}
				</p>
				{week.bonus ? (
					<CommunityBonusLine bonus={week.bonus} done={done} />
				) : null}
				<ChallengeContractButton
					className="mt-4 flex w-full sm:w-fit"
					contract={communityContract(week)}
					title={week.challengeName}
				/>
				<ContractWant
					className="mt-3"
					contract={communityContract(week)}
					id={week.id}
					title={week.challengeName}
				/>
			</section>

			<div className="grid gap-4 md:grid-cols-[minmax(0,5fr)_minmax(0,7fr)] md:items-start">
				<YourPart
					byPlace={byPlace}
					done={done}
					multiplier={multiplier}
					you={data.you ?? null}
				/>
				<TopContributors note="" top={topOf(week)} unit="points" />
			</div>

			{week.overtime ? (
				<OvertimeStages art={art} overtime={week.overtime} />
			) : null}

			<CommunityTiers
				art={art}
				byPlace={byPlace}
				multiplier={multiplier}
				rank={data.you?.rank ?? null}
			/>

			<PastWeeks art={art} weeks={pastWeeks(data)} />
		</div>
	);
}
