"use client";

import {
	communityGoalText,
	communityMultiplier,
	communityMultiplierText,
	communityTopText,
} from "@hype/contracts/community-rewards";
import { useQuery } from "@tanstack/react-query";
import { CheckIcon, ClockIcon, UsersIcon } from "lucide-react";
import type { Route } from "next";
import Link from "next/link";

import { partText } from "@/components/challenges/community-part";
import type { CommunityOverview } from "@/components/challenges/types";
import { CurrencyText } from "@/components/core/currency-amount";
import { Num } from "@/components/core/num";
import {
	WidgetCard,
	WidgetEmpty,
	WidgetLink,
	WidgetLoading,
} from "@/components/home-widgets/widget-card";
import { WidgetFailed } from "@/components/home-widgets/widget-failed";
import { timeLeft } from "@/components/seasons/season-look";
import { ApiError, api } from "@/lib/api-client";
import { HOME_WIDGET_TITLES } from "@/lib/home-widgets";

import { GoalMeter } from "./goal-meter";
import { percentOf, shownPercent } from "./logic";
import { OvertimeBar } from "./overtime-bar";
import { useNow } from "./use-now";

/** The page that shows the community contract in full. */
const COMMUNITY_HREF = "/contracts/community";
/** Grey bars while it loads: about as tall as the card (widget-registry). */
const LOADING_ROWS = 4;

type Week = NonNullable<CommunityOverview["current"]>;

/** Your points, place and reward; or what there is to win and how to help. */
function Part({
	data,
	signedIn,
	week,
}: {
	data: CommunityOverview;
	signedIn: boolean;
	week: Week;
}) {
	const byPlace = week.rewardsByPlace === true;
	const done = week.status === "completed";
	const multiplier = communityMultiplier(week.rewardMultiplier);
	const you = data.you ?? null;
	if (you && you.points > 0) {
		return (
			<>
				<p className="flex flex-wrap items-baseline gap-x-3 font-semibold text-sm tabular-nums">
					<span>
						<Num value={you.points} /> {you.points === 1 ? "point" : "points"}{" "}
						from you
					</span>
					{you.rank ? (
						<span className="text-brand-text">
							#<Num value={you.rank} /> this week
						</span>
					) : null}
				</p>
				<p className="mt-1 text-muted-foreground text-xs">
					<CurrencyText>
						{partText(you, { byPlace, done, multiplier })}
					</CurrencyText>
				</p>
			</>
		);
	}
	if (you) {
		return (
			<p className="text-muted-foreground text-xs">
				<CurrencyText>
					{partText(you, { byPlace, done, multiplier })}
				</CurrencyText>
			</p>
		);
	}
	return (
		<p className="text-muted-foreground text-xs">
			{signedIn ? (
				"Play"
			) : (
				<>
					<Link
						className="relative z-10 font-semibold text-foreground underline-offset-2 hover:underline"
						href="/login"
					>
						Sign in
					</Link>{" "}
					and play
				</>
			)}{" "}
			on our servers to help. Everyone who helps gets{" "}
			{communityGoalText(multiplier)} when the goal is met.
			{byPlace ? (
				<CurrencyText>{` ${communityTopText(multiplier)}`}</CurrencyText>
			) : null}
		</p>
	);
}

function WeekBody({
	data,
	signedIn,
	week,
}: {
	data: CommunityOverview;
	signedIn: boolean;
	week: Week;
}) {
	const now = useNow();
	// In Overtime (#1970) the goal stays full: the rest fills the bar below.
	const progress = week.overtime
		? Math.min(week.progress, week.goal)
		: week.progress;
	const percent = percentOf(progress, week.goal);
	const done = week.status === "completed";
	const left = timeLeft(week.expiresAt, now);
	const extra = communityMultiplierText(
		communityMultiplier(week.rewardMultiplier)
	);
	return (
		<div className="flex min-h-[168px] flex-col">
			{/* The link covers the card, so a click anywhere opens the contract. */}
			<Link
				className="font-semibold text-sm after:absolute after:inset-0 after:z-1 after:rounded-2xl hover:underline"
				href={COMMUNITY_HREF as Route}
			>
				{week.challengeName}
			</Link>
			<div className="mt-1.5 mb-1.5 flex items-baseline justify-between gap-3 tabular-nums">
				<p className="font-display font-extrabold text-xl leading-none">
					{shownPercent(percent)}%
				</p>
				<p className="truncate text-muted-foreground text-xs">
					<b className="text-foreground">
						<Num value={progress} />
					</b>{" "}
					/ <Num value={week.goal} />
				</p>
			</div>
			<GoalMeter
				label={`${week.challengeName}: community progress`}
				milestones={[]}
				percent={percent}
				size="sm"
			/>
			<p className="mt-2 mb-3 flex flex-wrap items-center gap-x-3 gap-y-1 text-muted-foreground text-xs">
				{done ? (
					<span className="inline-flex items-center gap-1 font-semibold text-emerald-700 dark:text-emerald-400">
						<CheckIcon aria-hidden="true" className="size-3.5" />
						Goal reached
					</span>
				) : null}
				{week.overtime ? null : (
					<span className="inline-flex items-center gap-1">
						<ClockIcon aria-hidden="true" className="size-3.5" />
						{left ? `Week ends in ${left}` : "Week over"}
					</span>
				)}
				{extra ? (
					<span className="font-semibold text-brand-text">{extra}</span>
				) : null}
			</p>
			{week.overtime ? (
				<OvertimeBar
					className="mb-3"
					left={left}
					overtime={week.overtime}
					yours={data.you ? (data.you.overtimePoints ?? 0) : undefined}
				/>
			) : null}
			<Part data={data} signedIn={signedIn} week={week} />
		</div>
	);
}

/**
 * The home page's community contract card (#1407): this week's goal with its
 * meter and time left, your points, your place and what that place earns
 * (#1406). A click opens the contract's page.
 */
export function CommunityWidget({ signedIn }: { signedIn: boolean }) {
	const query = useQuery({
		queryFn: () => api.get<CommunityOverview>("/api/challenges/community"),
		queryKey: ["challenges", "community", signedIn],
		retry: false,
		staleTime: 60_000,
	});
	const { data, error } = query;
	const missing = error instanceof ApiError && error.status === 404;
	let body = <WidgetLoading rows={LOADING_ROWS} />;
	if (data?.current) {
		body = <WeekBody data={data} signedIn={signedIn} week={data.current} />;
	} else if (data || missing) {
		body = (
			<WidgetEmpty icon={UsersIcon}>
				No community contract is running right now.
			</WidgetEmpty>
		);
	} else if (error) {
		body = (
			<WidgetFailed icon={UsersIcon} queries={[query]}>
				The community contract could not be loaded.
			</WidgetFailed>
		);
	}
	return (
		<WidgetCard
			action={<WidgetLink href={COMMUNITY_HREF}>Open</WidgetLink>}
			title={HOME_WIDGET_TITLES.community}
		>
			{body}
		</WidgetCard>
	);
}
