"use client";

import type {
	MySeasonResponse,
	SeasonDto,
	SeasonLeaderboardResponse,
	SeasonLeaderboardRow,
	SeasonsResponse,
} from "@hype/contracts/progression";
import { cn } from "@hype/ui/lib/utils";
import { useQuery } from "@tanstack/react-query";
import { ArrowRightIcon, ClockIcon } from "lucide-react";
import type { Route } from "next";
import Link from "next/link";
import { type CSSProperties, type ReactNode, useId } from "react";
import { BadgeTrigger } from "@/components/badges/badge-trigger";
import {
	CurrencyAmount,
	CurrencyText,
} from "@/components/core/currency-amount";
import { SloshGauge } from "@/components/core/micro/slosh-gauge";
import { LevelNum, Num } from "@/components/core/num";
import { formatXp, seasonAt, tierFor } from "@/components/seasons/season-look";
import {
	type SeasonState,
	seasonState,
} from "@/components/seasons/season-state";
import { seasonTheme } from "@/components/seasons/season-theme";
import { PlayerCell } from "@/components/stats/player-cell";
import { api } from "@/lib/api-client";
import { formatNumberFull } from "@/lib/format";
import { LevelBadge } from "./level-badge";
import { SeasonCrest } from "./season-crest";
import { OVER_TEXT, type SeasonHeroStanding, useTimeLeft } from "./season-hero";
import { XmasSnow } from "./xmas-motif";
import "@/seasons.css";
import "@/xmas-season.css";

/** The Seasons page: the whole board, the hero and past seasons. */
export const SEASONS_HREF = "/leaderboards/seasons" as Route;

/** Players the card lists under the banner. */
export const SEASON_CARD_LEADERS = 3;

const SEASONS_PATH = "/api/progression/seasons";
/** The public season reads are cached for a minute on the server. */
const STALE_MS = 60_000;

/** The first places of a board, in rank order. */
export function seasonLeaders(
	board: SeasonLeaderboardResponse | null | undefined,
	count = SEASON_CARD_LEADERS
): SeasonLeaderboardRow[] {
	return (board?.items ?? []).slice(0, count);
}

/** The line under the level bar: XP to go, or the season's total once it ended. */
export function standingLine(
	standing: Pick<
		SeasonHeroStanding,
		"level" | "xp" | "xpForNextLevel" | "xpIntoLevel"
	>,
	frozen: boolean
): string {
	if (frozen) {
		return `${formatXp(standing.xp)} XP this season`;
	}
	const toGo = Math.max(0, standing.xpForNextLevel - standing.xpIntoLevel);
	return `${formatXp(toGo)} XP to level ${formatNumberFull(standing.level + 1)}`;
}

function MyStanding({
	frozen,
	standing,
}: {
	frozen: boolean;
	standing: SeasonHeroStanding;
}) {
	return (
		<div className="flex items-center gap-3">
			<BadgeTrigger className="inline-flex" request={{ family: "season" }}>
				<LevelBadge level={standing.level} size="md" />
			</BadgeTrigger>
			<div className="min-w-0 flex-1 space-y-1.5">
				<p className="font-bold text-sm">
					Level <LevelNum value={standing.level} />
					<span className="ml-1.5 font-semibold text-white/60 text-xs">
						{tierFor(standing.level).name}
					</span>
				</p>
				<SloshGauge
					className="season-gauge"
					label={`Level ${formatNumberFull(standing.level)} progress`}
					value={standing.progress * 100}
				/>
				<p className="text-[12px] text-white/70">
					<CurrencyText>{standingLine(standing, frozen)}</CurrencyText>
				</p>
			</div>
		</div>
	);
}

/**
 * The viewer's place in the season (the old Season countdown card's line,
 * #996), or why there is none: signed out, the read failed, or no XP yet.
 */
function MyRank({
	error,
	loaded,
	signedIn,
	standing,
	state,
}: {
	error: boolean;
	loaded: boolean;
	signedIn: boolean;
	standing: SeasonHeroStanding | null;
	state: SeasonState;
}) {
	if (!signedIn) {
		return (
			<p className="text-[13px] text-white/80">
				<Link
					className="font-semibold text-white underline-offset-2 hover:underline"
					href="/login"
				>
					Sign in
				</Link>{" "}
				to see your rank.
			</p>
		);
	}
	if (error) {
		return (
			<p className="text-[13px] text-white/80">Could not load your rank.</p>
		);
	}
	if (standing && standing.rank < 1) {
		// Rank 0: left out of the season standings by staff.
		return <p className="text-[13px] text-white/80">Not ranked this season.</p>;
	}
	if (standing) {
		return (
			<p className="font-semibold text-sm">
				{state === "final" ? "Your final rank" : "Your rank"}{" "}
				<b className="font-display font-extrabold text-lg tabular-nums">
					#<Num value={standing.rank} />
				</b>
				<span className="sr-only"> worldwide</span>
			</p>
		);
	}
	if (!loaded) {
		return null;
	}
	return (
		<p className="text-[13px] text-white/80">
			{state === "running"
				? "No rank yet. Every bit of XP you earn this season counts: play on any Titan server to start climbing."
				: "You had no XP this season."}
		</p>
	);
}

function Leaders({ rows }: { rows: SeasonLeaderboardRow[] }) {
	return (
		<ol aria-label="Season leaders" className="space-y-2">
			{rows.map((row) => (
				<li className="flex items-center gap-2" key={row.player.steamId}>
					<span className="w-4 shrink-0 text-right font-bold text-muted-foreground text-xs tabular-nums">
						{row.rank}
					</span>
					<span className="min-w-0 flex-1 text-sm">
						<PlayerCell player={row.player} showLevel={false} />
					</span>
					<BadgeTrigger
						className="inline-flex"
						request={{
							family: "season",
							name: row.player.name,
							season: row.level,
							steamId: row.player.steamId,
						}}
					>
						<LevelBadge level={row.level} size="xs" />
					</BadgeTrigger>
					<span className="w-14 shrink-0 text-right font-semibold text-muted-foreground text-xs tabular-nums">
						<CurrencyAmount amount={row.xp} currency="xp" />
					</span>
				</li>
			))}
		</ol>
	);
}

/**
 * Home page card: the current season as on the Seasons page, small. Its
 * banner, name and time left (days and hours, big) on the season's night
 * stage, the viewer's rank, level and bar, then the season's leaders. It
 * took in the Season countdown card (#996). A new
 * season shows on its own: everything comes from the seasons API. `compact`
 * is the phone's form in the page flow. Nothing renders without a season.
 */
export function SeasonRailCard({
	className,
	compact = false,
	signedIn,
}: {
	className?: string;
	compact?: boolean;
	signedIn: boolean;
}) {
	const headingId = useId();
	const overview = useQuery({
		queryFn: () => api.get<SeasonsResponse>(SEASONS_PATH),
		queryKey: ["seasons", "overview"],
		retry: false,
		staleTime: STALE_MS,
	});
	const season = overview.data?.current ?? null;
	const number = season?.number ?? 0;
	const board = useQuery({
		enabled: season !== null,
		queryFn: () =>
			api.get<SeasonLeaderboardResponse>(
				`${SEASONS_PATH}/${number}/leaderboard`
			),
		queryKey: ["seasons", number, "leaderboard"],
		retry: false,
		staleTime: STALE_MS,
	});
	const mine = useQuery({
		enabled: signedIn && season !== null,
		queryFn: () =>
			api.get<MySeasonResponse>(`${SEASONS_PATH}/me?season=${number}`),
		queryKey: ["seasons", number, "me"],
		retry: false,
		staleTime: STALE_MS,
	});
	const left = useTimeLeft(season?.endsAt ?? new Date(0).toISOString());
	if (!season) {
		return null;
	}
	const state = seasonState(season);
	const over = state !== "running";
	const standing = mine.data?.standing ?? null;
	return (
		<section
			aria-labelledby={headingId}
			className={cn("overflow-hidden rounded-2xl bg-muted/60", className)}
		>
			<SeasonStage
				compact={compact}
				headingId={headingId}
				left={left}
				season={season}
				state={state}
			>
				<div className="relative z-10 mt-4 space-y-3">
					<MyRank
						error={mine.isLoadingError}
						loaded={mine.isSuccess}
						signedIn={signedIn}
						standing={standing}
						state={state}
					/>
					{standing ? <MyStanding frozen={over} standing={standing} /> : null}
				</div>
			</SeasonStage>
			<div className={compact ? "p-3" : "p-4"}>
				<div className="mb-2.5 flex items-baseline justify-between gap-3">
					<h3 className="font-bold text-sm">
						{state === "final" ? OVER_TEXT.final : "Leaders"}
					</h3>
					<Link
						className="flex shrink-0 items-center gap-1 font-semibold text-brand-text text-xs hover:underline"
						href={SEASONS_HREF}
					>
						See the season{" "}
						<ArrowRightIcon aria-hidden="true" className="size-3" />
					</Link>
				</div>
				<LeadersBody board={board.data} done={board.isSuccess} />
			</div>
		</section>
	);
}

/** The leaders, or a word that nobody has season XP yet (once the board is in). */
function LeadersBody({
	board,
	done,
}: {
	board: SeasonLeaderboardResponse | undefined;
	done: boolean;
}) {
	const leaders = seasonLeaders(board);
	if (leaders.length > 0) {
		return <Leaders rows={leaders} />;
	}
	return done ? (
		<p className="text-muted-foreground text-xs">
			Nobody has season XP yet. Play on any Titan server to be first.
		</p>
	) : null;
}

/**
 * The season's night stage, small: the Seasons hero's glow (or the
 * Christmas Season's candle glow and snow), its banner, number, name and
 * the time left in big type (days and hours), or a word on its results once
 * it is over. `children` is the viewer's standing under it.
 */
function SeasonStage({
	children,
	compact,
	headingId,
	left,
	season,
	state,
}: {
	children: ReactNode;
	compact: boolean;
	headingId: string;
	left: string | null;
	season: SeasonDto;
	state: SeasonState;
}) {
	const theme = seasonTheme(season);
	const xmas = theme.motif === "xmas";
	return (
		<div
			className={cn(
				"relative isolate overflow-hidden text-white",
				compact ? "p-3" : "p-4",
				xmas
					? "bg-[linear-gradient(170deg,#10243b_0%,#0a1526_55%,#070f1b_100%)]"
					: "bg-[linear-gradient(160deg,#15151c_0%,#0c0c11_60%,#08080b_100%)]"
			)}
			data-season-motif={theme.motif ?? undefined}
			style={
				{
					"--season-at": `${seasonAt(season)}%`,
					"--season-color": theme.color,
				} as CSSProperties
			}
		>
			<span
				aria-hidden="true"
				className={cn(
					"season-hero-glow",
					xmas ? "xmas-hero-glow" : "season-paint"
				)}
			/>
			{xmas ? <XmasSnow /> : null}
			<SeasonCrest
				className="absolute top-0 right-3 z-1"
				season={season}
				size={compact ? "sm" : "md"}
			/>
			<div
				className={cn("relative z-10 space-y-2", compact ? "pr-14" : "pr-20")}
			>
				<p className="font-bold text-[11px] text-white/70 uppercase tracking-[0.18em]">
					Season {season.number}
				</p>
				<h2
					className={cn(
						"font-display font-extrabold uppercase [text-wrap:balance]",
						// The line height comes after the size: `cn` drops one set before it.
						compact ? "text-[22px] leading-[0.9]" : "text-[28px] leading-[0.9]"
					)}
					id={headingId}
				>
					{theme.name}
				</h2>
				{state === "running" ? (
					<p className="pt-1">
						<span
							className={cn(
								"block font-display font-extrabold tabular-nums leading-none",
								compact ? "text-3xl" : "text-4xl"
							)}
							suppressHydrationWarning
						>
							{left}
						</span>
						<span className="mt-1 flex items-center gap-1.5 font-semibold text-white/75 text-xs">
							<ClockIcon aria-hidden="true" className="size-3.5" />
							left in the season
						</span>
					</p>
				) : (
					<p className="inline-flex items-center gap-1.5 rounded-full bg-white/10 px-2.5 py-1 font-semibold text-xs backdrop-blur-sm">
						<ClockIcon aria-hidden="true" className="size-3.5" />
						{OVER_TEXT[state]}
					</p>
				)}
			</div>
			{children}
		</div>
	);
}
