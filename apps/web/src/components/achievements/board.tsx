"use client";

import { Tabs, TabsList, TabsTrigger } from "@hype/ui/components/tabs";
import { type CSSProperties, useMemo, useState } from "react";
import { Num } from "@/components/core/num";
import { fmtDate } from "@/components/social/content-cards";
import type { ProfileView } from "@/components/social/types";
import { formatNumber, formatNumberFull } from "@/lib/format";
import {
	ACHIEVEMENT_GROUPS,
	type AchievementState,
	achievementStates,
	COIN_METALS,
	COIN_TOTAL,
	coinCount,
	shortGoal,
	taskText,
} from "./catalog";
import { AchievementCoin } from "./coin";
import { daysUntil, type Service, serviceOf, serviceTitle } from "./service";
import { ServicePatch } from "./service-patch";
import { useStruckToasts } from "./struck";

type Filter = "all" | "struck" | "togo";

/** The years a patch exists for, as shown on the ladder. */
const LADDER = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10];

function Bar({
	value,
	max,
	tier,
}: {
	value: number;
	max: number;
	/** The metal the bar fills in (Bronze when left out). */
	tier?: string;
}) {
	const share = max > 0 ? Math.min(1, value / max) : 0;
	return (
		<span
			aria-hidden="true"
			className="ach-bar"
			data-tier={tier}
			style={{ "--fill": `${(share * 100).toFixed(1)}%` } as CSSProperties}
		/>
	);
}

/** "1,240 / 10,000 kills", "Level 34 of 50", or the full count once maxed. */
function countText(state: AchievementState, goal: number): string {
	const { achievement, next, value } = state;
	if (achievement.unit === "level") {
		return next === null
			? `Level ${formatNumberFull(value)}`
			: `Level ${formatNumberFull(value)} of ${formatNumberFull(goal)}`;
	}
	if (next === null) {
		return `${formatNumber(value)} ${achievement.unit}`;
	}
	// A goal of one has no plural to count towards: "0 / 1".
	return goal === 1
		? `${formatNumber(value)} / 1`
		: `${formatNumber(value)} / ${formatNumber(goal)} ${achievement.unit}`;
}

function Card({ state }: { state: AchievementState }) {
	const { achievement, next, tier, value } = state;
	const metal = COIN_METALS[tier];
	const upcoming = COIN_METALS[tier + 1];
	const [, , , top] = achievement.goals;
	const goal = next ?? top;
	return (
		<li className="ach-card" data-tier={metal?.id ?? "none"}>
			<AchievementCoin achievement={achievement} size="lg" tier={tier} />
			<div className="min-w-0 flex-1 space-y-1.5">
				<p className="ach-card-metal">
					{metal ? metal.name : "Not struck yet"}
				</p>
				<h4 className="font-bold text-[15px] leading-tight">
					{achievement.name}
				</h4>
				<p className="text-[13px] text-muted-foreground leading-snug">
					{next === null
						? `${taskText(achievement, top)}. Every metal struck.`
						: `${taskText(achievement, goal)} for ${upcoming?.name}.`}
				</p>
				<Bar max={goal} tier={(upcoming ?? metal)?.id} value={value} />
				<div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
					<p className="text-[12px] text-muted-foreground tabular-nums">
						{countText(state, goal)}
					</p>
					<ol aria-label="Goals" className="ach-ladder">
						{COIN_METALS.map((m, i) => (
							<li
								data-got={i <= tier ? "" : undefined}
								data-tier={m.id}
								key={m.id}
								title={`${m.name}: ${taskText(achievement, achievement.goals[i] ?? 0)}`}
							>
								<i aria-hidden="true" />
								<span>{shortGoal(achievement.goals[i] ?? 0)}</span>
							</li>
						))}
					</ol>
				</div>
			</div>
		</li>
	);
}

function ServiceLine({ service, own }: { service: Service; own: boolean }) {
	if (service.kind === "first-gen") {
		return (
			<p className="ach-service-line">
				{own ? "You enlisted" : "Enlisted"} before Titan kept dates. Only the
				first generation of players wears this patch.
			</p>
		);
	}
	const days = daysUntil(service.nextAt);
	const nextYear = service.kind === "years" ? service.years + 1 : 1;
	return (
		<p className="ach-service-line" suppressHydrationWarning>
			Enlisted on {fmtDate(service.since.toISOString())}.{" "}
			{service.kind === "recruit"
				? "The first patch"
				: `The ${nextYear} year patch`}{" "}
			arrives in <Num value={days} /> {days === 1 ? "day" : "days"}.
		</p>
	);
}

/** Years of service: the patch worn now, and the ladder of patches to come. */
function ServicePanel({ service, own }: { service: Service; own: boolean }) {
	const years = service.kind === "years" ? service.years : 0;
	// Past ten years the ladder slides so the patch worn now is always on it.
	const ladder = years > 10 ? LADDER.map((y) => y + years - 10) : LADDER;
	return (
		<section aria-label="Years of service" className="ach-service">
			<ServicePatch
				className="ach-service-patch"
				ghost={service.kind === "recruit"}
				service={service}
				size="xl"
			/>
			<div className="ach-service-text">
				<p className="ach-eyebrow">Years of service</p>
				<h3 className="font-display font-extrabold text-[clamp(1.5rem,5vw,2rem)] uppercase leading-none">
					{serviceTitle(service)}
				</h3>
				<ServiceLine own={own} service={service} />
			</div>
			{service.kind === "first-gen" ? null : (
				<ol aria-label="Patches" className="ach-service-ladder">
					{ladder.map((y) => (
						<li data-now={y === years ? "" : undefined} key={y}>
							<ServicePatch
								ghost={y > years}
								service={{ kind: "years", years: y }}
								size="sm"
							/>
						</li>
					))}
				</ol>
			)}
		</section>
	);
}

/**
 * The profile's Achievements tab: years of service, the coin tally, then
 * every achievement by group. Reads only the profile it is given. On your own
 * profile a newly struck coin or a new year's patch shows a toast.
 * Styles: `.ach-*` in achievements.css.
 */
export function AchievementsBoard({ profile }: { profile: ProfileView }) {
	const [filter, setFilter] = useState<Filter>("all");
	const states = useMemo(() => achievementStates(profile), [profile]);
	const service = useMemo(
		() => serviceOf(profile.enlisted),
		[profile.enlisted]
	);
	useStruckToasts(profile.user.steamId, states, service, profile.isOwner);

	const coins = coinCount(states);
	const shown = (s: AchievementState) => {
		if (filter === "struck") {
			return s.tier >= 0;
		}
		return filter === "togo" ? s.next !== null : true;
	};
	const none = states.every((s) => !shown(s));

	return (
		<div className="ach space-y-6">
			<ServicePanel own={profile.isOwner} service={service} />

			<header className="flex flex-wrap items-end justify-between gap-x-8 gap-y-4">
				<div className="max-w-md space-y-1.5">
					<p className="ach-eyebrow">Service record</p>
					<h3 className="font-display font-extrabold text-[clamp(1.5rem,5vw,2rem)] uppercase leading-none">
						Achievements
					</h3>
					<p className="text-[14px] text-muted-foreground">
						Every feat is a coin. Reach its first goal and it is struck in
						Bronze, then again in Silver, Gold and Australium.
					</p>
				</div>
				<div className="ach-tally">
					<p className="text-sm">
						<b className="font-display font-extrabold text-2xl">
							<Num value={coins} />
						</b>{" "}
						of {COIN_TOTAL} coins struck
					</p>
					<Bar max={COIN_TOTAL} value={coins} />
					<ul className="flex flex-wrap gap-x-4 gap-y-1">
						{COIN_METALS.map((m, i) => (
							<li className="ach-tally-metal" data-tier={m.id} key={m.id}>
								<i aria-hidden="true" />
								{m.name}
								<b className="tabular-nums">
									{states.filter((s) => s.tier >= i).length}
								</b>
							</li>
						))}
					</ul>
				</div>
			</header>

			<Tabs onValueChange={(v) => setFilter(v as Filter)} value={filter}>
				<TabsList aria-label="Show">
					<TabsTrigger value="all">Everything</TabsTrigger>
					<TabsTrigger value="struck">Struck</TabsTrigger>
					<TabsTrigger value="togo">Still to go</TabsTrigger>
				</TabsList>
			</Tabs>

			{none ? (
				<p className="rounded-2xl border border-dashed px-4 py-10 text-center text-muted-foreground text-sm">
					{filter === "struck"
						? "No coins struck yet. The first goals are close."
						: "Every coin is struck in Australium. Nothing left to do here."}
				</p>
			) : null}

			{ACHIEVEMENT_GROUPS.map((group) => {
				const all = states.filter((s) => s.achievement.group === group.id);
				const list = all.filter(shown);
				if (list.length === 0) {
					return null;
				}
				return (
					<section aria-label={group.name} className="space-y-3" key={group.id}>
						<div className="flex items-baseline justify-between gap-3 border-b pb-2">
							<h4 className="font-bold text-base">{group.name}</h4>
							<p className="text-muted-foreground text-xs tabular-nums">
								{coinCount(all)} of {all.length * COIN_METALS.length} coins
							</p>
						</div>
						<p className="text-[13px] text-muted-foreground">{group.blurb}</p>
						<ul className="grid gap-3 xl:grid-cols-2">
							{list.map((s) => (
								<Card key={s.achievement.id} state={s} />
							))}
						</ul>
					</section>
				);
			})}
		</div>
	);
}
