"use client";

import { cn } from "@hype/ui/lib/utils";
import { ClockIcon } from "lucide-react";
import Link from "next/link";
import { type CSSProperties, useEffect, useState } from "react";
import { BadgeTrigger } from "@/components/badges/badge-trigger";
import { CurrencyText } from "@/components/core/currency-amount";
import { SloshGauge } from "@/components/core/micro/slosh-gauge";
import { LevelNum, Num } from "@/components/core/num";
import { OpenSection } from "@/components/core/open-section";
import {
	formatXp,
	nextTier,
	type SeasonLook,
	seasonAt,
	tierFor,
	timeLeft,
} from "@/components/seasons/season-look";
import {
	type SeasonState,
	seasonState,
} from "@/components/seasons/season-state";
import { seasonTheme } from "@/components/seasons/season-theme";
import { SteamSignInButton } from "@/components/site/steam-sign-in-button";
import { formatNumber, formatNumberFull } from "@/lib/format";
import { LevelBadge } from "./level-badge";
import { SeasonCrest } from "./season-crest";
import { XmasDrift, XmasGarland, XmasSnow } from "./xmas-motif";
import "@/seasons.css";
import "@/xmas-season.css";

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

/**
 * Mona Sans ExtraBold capitals take about 0.75em a letter ("CHRISTMAS" is
 * 6.75em); a little more leaves room for wider words ("MIDSUMMER").
 */
const EM_PER_LETTER = 0.8;
const WORDS = /\s+/;

/**
 * The part of the header's content box the title may not use
 * (`--crest-room`): the banner from its right offset, less the right
 * padding, and a 12px gap between title and banner.
 * Phones: 20 + 92 - 24 + 12. From `sm`: 48 + 128 - 40 + 12.
 */
const CREST_ROOM = "[--crest-room:100px] sm:[--crest-room:148px]";

/**
 * The largest title size at which the title's longest word still ends 12px
 * before the banner: the header's content width (`cqi`, the header is the
 * `@container`) less `--crest-room`, over the word's width in em. A word
 * cannot wrap, so a long season name gets smaller type instead of running
 * into the banner (#746). Desktop has room to spare and keeps its size.
 */
export function titleFit(name: string): string {
	const longest = Math.max(
		1,
		...name.split(WORDS).map((word) => [...word].length)
	);
	const ems = (longest * EM_PER_LETTER).toFixed(2);
	return `calc((100cqi - var(--crest-room, 100px)) / ${ems})`;
}

/** In place of the time left, here and on the home page's card. */
export const OVER_TEXT = {
	counting: "Counting the final results",
	final: "Final standings",
} as const;

/** The time left until `iso`, ticking every 30 s; null once it has passed. */
export function useTimeLeft(iso: string): string | null {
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
 * rank. Styles: `.season-hero` in seasons.css.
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
	const state = seasonState(season);
	const over = state !== "running";
	const theme = seasonTheme(season);
	const xmas = theme.motif === "xmas";
	return (
		<header
			className={cn(
				"season-hero @container relative isolate overflow-hidden rounded-3xl px-6 pt-8 pb-7 text-white sm:px-10 sm:py-11",
				CREST_ROOM,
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
			<div className="relative z-10 max-w-lg space-y-4 pr-28 sm:max-w-2xl sm:pr-40">
				<p className="font-bold text-[13px] text-white/70 uppercase tracking-[0.18em]">
					Season {season.number}
				</p>
				<h1
					className="season-hero-title font-display font-extrabold text-[length:min(clamp(2.6rem,10vw,4.5rem),var(--title-fit))] uppercase leading-[0.88]"
					style={{ "--title-fit": titleFit(theme.name) } as CSSProperties}
				>
					{theme.name}
				</h1>
				{xmas ? (
					<p className="xmas-hero-tagline">
						Gifts for the bold. Coal for the campers.
					</p>
				) : null}
				<div
					className="inline-flex items-center gap-2 rounded-full bg-white/10 px-3.5 py-2 font-semibold text-sm backdrop-blur-sm"
					suppressHydrationWarning
				>
					<ClockIcon aria-hidden="true" className="size-4" />
					{over ? OVER_TEXT[state] : `Ends in ${left}`}
				</div>
			</div>

			<div className="relative z-10 mt-7 sm:mt-9">
				{standing ? (
					<Standing over={over} standing={standing} />
				) : (
					<NoStanding signedIn={signedIn} state={state} />
				)}
			</div>

			{/* The scenery after the words, which lie over it (z-10): the browser
			    draws the banner while its HTML still comes in, and a drift on the
			    floor of a banner without its words jumped down with them (#1459). */}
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
		</header>
	);
}

/** What a signed-out visitor gets for signing in. */
const SIGN_IN_TEXT: Readonly<Record<SeasonState, string>> = {
	counting: "Sign in to see your level and rank.",
	final: "Sign in to see the level and rank you finished on.",
	running:
		"Every bit of XP earned this season counts. Sign in to see your level and rank.",
};

/** In place of the standing: no season XP, or nobody signed in. */
function NoStanding({
	signedIn,
	state,
}: {
	signedIn: boolean;
	state: SeasonState;
}) {
	if (!signedIn) {
		return (
			<div className="flex flex-wrap items-center gap-x-5 gap-y-3">
				<SteamSignInButton
					className="bg-white text-black hover:bg-white/85"
					size="default"
				/>
				<p className="max-w-sm text-[15px] text-white/80">
					{SIGN_IN_TEXT[state]}
				</p>
			</div>
		);
	}
	if (state !== "running") {
		return (
			<p className="max-w-md text-[15px] text-white/80">
				You earned no XP in this season.
			</p>
		);
	}
	return (
		<p className="max-w-md text-[15px] text-white/80">
			Every bit of XP you earn this season counts. Play on any Titan server to
			start climbing.{" "}
			<OpenSection href="/servers">
				<Link className="font-semibold text-white underline" href="/servers">
					Find a server
				</Link>
			</OpenSection>
		</p>
	);
}

function Standing({
	standing,
	over,
}: {
	standing: SeasonHeroStanding;
	over: boolean;
}) {
	const tier = tierFor(standing.level);
	const next = nextTier(standing.level);
	const toGo = Math.max(0, standing.xpForNextLevel - standing.xpIntoLevel);
	return (
		<div className="flex items-center gap-4 sm:gap-6">
			<BadgeTrigger className="inline-flex" request={{ family: "season" }}>
				<LevelBadge level={standing.level} size="lg" />
			</BadgeTrigger>
			<div className="min-w-0 flex-1 space-y-2.5">
				<div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
					<p className="font-bold text-lg">
						Level <LevelNum value={standing.level} />
						<span className="ml-2 font-semibold text-sm text-white/60">
							{tier.name}
						</span>
					</p>
					{standing.rank >= 1 ? (
						<p className="font-semibold text-sm text-white/80">
							#<Num value={standing.rank} /> worldwide
							{standing.country && standing.countryRank
								? `, #${formatNumber(standing.countryRank)} in ${standing.country.name}`
								: ""}
						</p>
					) : (
						// Rank 0: left out of the season standings by staff.
						<p className="font-semibold text-sm text-white/80">
							Not ranked this season
						</p>
					)}
				</div>
				<SloshGauge
					className="season-gauge"
					label={`Level ${formatNumberFull(standing.level)} progress`}
					value={standing.progress * 100}
				/>
				<p className="text-[13px] text-white/70">
					<CurrencyText>
						{over
							? `${formatXp(standing.xp)} XP this season`
							: `${formatXp(toGo)} XP to level ${formatNumberFull(standing.level + 1)}`}
					</CurrencyText>
					{!over && next
						? `. ${next.name} from level ${formatNumberFull(next.from)}`
						: ""}
				</p>
			</div>
		</div>
	);
}
