"use client";

import { bannerImage } from "@hype/contracts/challenges";
import { buttonVariants } from "@hype/ui/components/button";
import {
	CheckIcon,
	ClockIcon,
	GiftIcon,
	LockIcon,
	SwordsIcon,
} from "lucide-react";

import { CampaignArt } from "@/components/challenges/campaign/campaign-art";
import { RewardList } from "@/components/challenges/reward-tile";
import { SIDE_TITLE } from "@/components/site/section-title";
import { useNow } from "@/hooks/use-now";
import { formatNumber } from "@/lib/format";

import { type CampaignTimes, campaignState } from "./event-pack-state";
import type { EventChallenge } from "./types";

type Task = EventChallenge["tasks"][number];
type RewardsLeft = EventChallenge["rewardsLeft"];

const STATE_ICONS = { locked: LockIcon, open: ClockIcon, over: CheckIcon };

/** "any 3 of 5 tasks" or "every task". */
const needed = (pack: EventChallenge) => {
	const total = pack.tasks.length;
	const what = pack.campaign ? "contract" : "task";
	return pack.required > 0 && pack.required < total
		? `any ${pack.required} of ${total} ${what}s`
		: `every ${what}`;
};

/** Whether the event's own campaign is open to the viewer, and for how long. */
function StateLine({
	pack,
	times,
}: {
	pack: EventChallenge;
	times: CampaignTimes;
}) {
	const now = useNow(30_000);
	const { kind, text } = campaignState(pack, times, now);
	const Icon = STATE_ICONS[kind];
	return (
		<p
			className="flex items-start gap-2 bg-tint px-4 py-3 font-medium text-sm"
			suppressHydrationWarning
		>
			<Icon aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
			{text}
		</p>
	);
}

/** What the reward of the pack is for: an offer only while it can be earned. */
function FinishLine({
	pack,
	times,
}: {
	pack: EventChallenge;
	times: CampaignTimes;
}) {
	const over = campaignState(pack, times, useNow(30_000)).kind === "over";
	return (
		<p
			className="flex items-center gap-1.5 font-medium text-sm"
			suppressHydrationWarning
		>
			<GiftIcon className="size-4 text-amber-700 dark:text-amber-300" />
			{over
				? `Was the reward for ${needed(pack)}`
				: `Finish ${needed(pack)} to earn`}
		</p>
	);
}

/** How far the viewer is; only for who has the campaign. */
function TaskProgress({ task }: { task: Task }) {
	if (task.done) {
		return (
			<p className="flex items-center gap-1 font-medium text-success text-xs">
				<CheckIcon aria-hidden="true" className="size-3.5" />
				Done
			</p>
		);
	}
	return (
		<p className="text-muted-foreground text-xs tabular-nums">
			{formatNumber(task.progress ?? 0)} of {formatNumber(task.goal)}
		</p>
	);
}

/** Items the host gives go to the first players who finish (#1496). */
function LeftLine({ rewards }: { rewards: RewardsLeft }) {
	if (!rewards) {
		return null;
	}
	const { left, players } = rewards;
	return (
		<p className="text-muted-foreground text-xs">
			{left > 0
				? `For the first ${formatNumber(players)} to finish, ${formatNumber(left)} left`
				: "None of these rewards are left"}
		</p>
	);
}

/** Where the button goes: a code to redeem, or the campaign itself. */
function linkOf(pack: EventChallenge): { href: string; label: string } {
	if (pack.campaign) {
		return {
			href: `/contracts/campaign?set=${encodeURIComponent(pack.id)}`,
			label: "See your progress",
		};
	}
	return pack.code
		? {
				href: `/contracts/campaign?code=${encodeURIComponent(pack.code)}`,
				label: "Redeem event code",
			}
		: { href: "/contracts/campaign", label: "See the campaign" };
}

/**
 * The event's challenge pack as cards: the pack and its reward first, then
 * one card per task with its own rewards. The event's own campaign says how
 * it opens and how far the viewer is (#1495); a pack that staff linked says
 * how to start it.
 */
export function EventPack({
	pack,
	times,
}: {
	pack: EventChallenge;
	times: CampaignTimes;
}) {
	const art = pack.campaign ? bannerImage(pack.image ?? "") : null;
	const joined = pack.campaign?.joined ?? false;
	const link = linkOf(pack);
	return (
		<section aria-labelledby="event-pack" className="space-y-3">
			<h2 className={SIDE_TITLE} id="event-pack">
				Campaign
			</h2>
			<div className="overflow-hidden rounded-2xl bg-card">
				{art ? (
					<CampaignArt className="aspect-[16/5] w-full" src={art} />
				) : null}
				<div className="flex items-start gap-3 p-4">
					{art ? null : (
						<span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-amber-500/15 text-amber-700 dark:text-amber-300">
							<SwordsIcon className="size-5" />
						</span>
					)}
					<div className="min-w-0 space-y-1">
						<p className="font-semibold leading-tight">{pack.name}</p>
						{pack.description ? (
							<p className="text-muted-foreground text-sm">
								{pack.description}
							</p>
						) : null}
					</div>
				</div>
				{pack.campaign ? <StateLine pack={pack} times={times} /> : null}
				{pack.rewards.length > 0 ? (
					<div className="space-y-2 bg-amber-500/10 px-4 py-3">
						<FinishLine pack={pack} times={times} />
						<RewardList rewards={pack.rewards} />
						<LeftLine rewards={pack.rewardsLeft} />
					</div>
				) : null}
				{pack.tasks.length > 0 ? (
					<ul className="grid gap-2 p-4 sm:grid-cols-2">
						{pack.tasks.map((t) => (
							<li
								className="flex flex-col gap-2 rounded-xl bg-tint p-3"
								key={t.id}
							>
								<div>
									<p className="font-medium text-sm leading-snug">{t.name}</p>
									{t.description ? (
										<p className="text-muted-foreground text-xs">
											{t.description}
										</p>
									) : null}
								</div>
								{joined ? <TaskProgress task={t} /> : null}
								{t.rewards.length > 0 ? (
									<div className="mt-auto space-y-1.5">
										<RewardList rewards={t.rewards} />
										<LeftLine rewards={t.rewardsLeft} />
									</div>
								) : null}
							</li>
						))}
					</ul>
				) : null}
				{pack.campaign && !joined ? null : (
					<div className="px-4 pb-4">
						<a
							className={buttonVariants({ className: "w-full", size: "sm" })}
							href={link.href}
						>
							{link.label}
						</a>
					</div>
				)}
			</div>
		</section>
	);
}
