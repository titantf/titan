"use client";

import { cn } from "@hype/ui/lib/utils";
import { ClockIcon } from "lucide-react";
import Link from "next/link";
import { type CSSProperties, useEffect, useState } from "react";
import { SloshGauge } from "@/components/core/micro/slosh-gauge";
import { LevelNum, Num } from "@/components/core/num";
import { OpenSection } from "@/components/core/open-section";
import { formatNumber, formatNumberFull } from "@/lib/format";
import { LevelBadge } from "./level-badge";
import { SeasonCrest } from "./season-crest";
import {
	formatXp,
	nextTier,
	type SeasonLook,
	seasonAt,
	tierFor,
	timeLeft,
} from "./season-look";
import { seasonTheme } from "./season-theme";
import { XmasDrift, XmasGarland, XmasSnow } from "./xmas-motif";

/** The parts of a standing the hero shows (structurally a SeasonStandingDto). */
export interface SeasonHeroStanding {
	country: { code: string; name: string } | null;
	countryRank: number | null;
	level: number;
	progress: number;
	rank: number;
	xp: number;
	xpForNextLevel: number;
	xpIntoLevel: number;
}

function useTimeLeft(iso: string): string | null {
	const [now, setNow] = useState(() => Date.now());
	useEffect(() => {
		const id = setInterval(() => setNow(Date.now()), 30_000);
		return () => clearInterval(id);
	}, []);
	return timeLeft(iso, now);
}

/**
 * The top of the Seasons page: a night stage lit in the season's colour, its
 * banner hanging on the right, the month in big type and the time left. With a
 * standing, the player's level hex, a liquid bar to the next level and their
 * rank. Styles: `.season-hero` in micro.css.
 *
 * The Christmas Season (season-theme.ts) dresses it: a pine garland with bows
 * and warm bulbs, falling snow, a drift on the floor, the title "Christmas
 * Season" and a candy-cane level bar. Styles: xmas-season.css.
 */
export function SeasonHero({
	season,
	standing,
	signedIn,
	className,
}: {
	season: SeasonLook;
	/** Null when the player has no season XP yet. */
	standing: SeasonHeroStanding | null;
	signedIn: boolean;
	className?: string;
}) {
	const left = useTimeLeft(season.endsAt);
	const frozen = season.status === "frozen" || left === null;
	const theme = seasonTheme(season);
	const xmas = theme.motif === "xmas";
	return (
		<header
			className={cn(
				"season-hero relative isolate overflow-hidden rounded-3xl px-6 pt-8 pb-7 text-white sm:px-10 sm:py-11",
				className
			)}
			data-season-motif={theme.motif ?? undefined}
			style={
				{
					"--season-at": `${seasonAt(season)}%`,
					"--season-color": theme.color,
				} as CSSProperties
			}
		>
			{xmas ? (
				<>
					<span
						aria-hidden="true"
						className="season-hero-glow xmas-hero-glow"
					/>
					<XmasSnow />
					<XmasDrift />
					<XmasGarland />
				</>
			) : (
				<span aria-hidden="true" className="season-hero-glow season-paint" />
			)}
			<SeasonCrest
				className="season-hero-crest absolute top-0 right-5 sm:right-12"
				season={season}
				size="lg"
			/>
			<div className="relative z-10 max-w-lg space-y-4 pr-28 sm:pr-40">
				<p className="font-bold text-[13px] text-white/70 uppercase tracking-[0.18em]">
					Season {season.number}
				</p>
				<h1 className="season-hero-title font-display font-extrabold text-[clamp(2.6rem,10vw,4.5rem)] uppercase leading-[0.88]">
					{theme.name}
				</h1>
				{xmas ? (
					<p className="xmas-hero-tagline">
						Gifts for the bold. Coal for the campers.
					</p>
				) : null}
				<div className="inline-flex items-center gap-2 rounded-full bg-white/10 px-3.5 py-2 font-semibold text-sm backdrop-blur-sm">
					<ClockIcon aria-hidden="true" className="size-4" />
					{frozen ? "Final standings" : `Ends in ${left}`}
				</div>
			</div>

			<div className="relative z-10 mt-7 sm:mt-9">
				{standing ? (
					<Standing frozen={frozen} standing={standing} />
				) : (
					<p className="max-w-md text-[15px] text-white/80">
						{signedIn ? (
							<>
								Every bit of XP you earn this month counts. Play on any Titan
								server to start climbing.{" "}
								<OpenSection href="/servers">
									<Link
										className="font-semibold text-white underline"
										href="/servers"
									>
										Find a server
									</Link>
								</OpenSection>
							</>
						) : (
							"Every bit of XP earned this month counts. Sign in to see your level and rank."
						)}
					</p>
				)}
			</div>
		</header>
	);
}

function Standing({
	standing,
	frozen,
}: {
	standing: SeasonHeroStanding;
	frozen: boolean;
}) {
	const tier = tierFor(standing.level);
	const next = nextTier(standing.level);
	const toGo = Math.max(0, standing.xpForNextLevel - standing.xpIntoLevel);
	return (
		<div className="flex items-center gap-4 sm:gap-6">
			<LevelBadge level={standing.level} size="lg" />
			<div className="min-w-0 flex-1 space-y-2.5">
				<div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
					<p className="font-bold text-lg">
						Level <LevelNum value={standing.level} />
						<span className="ml-2 font-semibold text-sm text-white/60">
							{tier.name}
						</span>
					</p>
					<p className="font-semibold text-sm text-white/80">
						#<Num value={standing.rank} /> worldwide
						{standing.country && standing.countryRank
							? `, #${formatNumber(standing.countryRank)} in ${standing.country.name}`
							: ""}
					</p>
				</div>
				<SloshGauge
					className="season-gauge"
					label={`Level ${formatNumberFull(standing.level)} progress`}
					value={standing.progress * 100}
				/>
				<p className="text-[13px] text-white/70">
					{frozen
						? `${formatXp(standing.xp)} XP this season`
						: `${formatXp(toGo)} XP to level ${formatNumberFull(standing.level + 1)}`}
					{!frozen && next
						? `. ${next.name} from level ${formatNumberFull(next.from)}`
						: ""}
				</p>
			</div>
		</div>
	);
}
