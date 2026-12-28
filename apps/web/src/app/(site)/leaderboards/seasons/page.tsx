import type { Me } from "@hype/contracts/core";
import type {
	MySeasonResponse,
	PlayerSeasonsResponse,
	SeasonAroundResponse,
	SeasonBadgeKind,
	SeasonCountriesResponse,
	SeasonDto,
	SeasonLeaderboardResponse,
	SeasonsResponse,
} from "@hype/contracts/progression";
import {
	isSeasonBoardStat,
	SEASON_XP_BOARD,
	type SeasonBoardStat,
} from "@hype/contracts/progression-season-stats";
import type { Metadata } from "next";
import { Suspense } from "react";

import {
	ScopeSwitch,
	SeasonPicker,
	SeasonTable,
} from "@/components/progression/seasons";
import { LevelUpWatch } from "@/components/seasons/level-up";
import { SeasonAround } from "@/components/seasons/season-around";
import { LevelMetals, SeasonBadges } from "@/components/seasons/season-badges";
import { SeasonBoardLoading } from "@/components/seasons/season-board-loading";
import { SeasonHero } from "@/components/seasons/season-hero";
import { SeasonPodium } from "@/components/seasons/season-podium";
import { SeasonRewards } from "@/components/seasons/season-rewards";
import {
	seasonMetricLabel,
	seasonValueLabel,
} from "@/components/seasons/season-stat-format";
import { SeasonStatPicker } from "@/components/seasons/season-stat-picker";
import { seasonState } from "@/components/seasons/season-state";
import { seasonTheme } from "@/components/seasons/season-theme";
import { PageHeader } from "@/components/site/page-header";
import {
	RememberedList,
	RememberedReset,
} from "@/components/site/remembered-list";
import { BoardLoading } from "@/components/stats/board-loading";
import { SEASONS_HREF } from "@/config/leaderboard-pages";
import { apiGetOrNull, apiGetPublic, apiGetPublicOrNull } from "@/lib/api";
import type { Query } from "@/lib/api-client";
import { pageMetadata } from "@/lib/seo";
import { getMe } from "@/lib/session";

export const metadata: Metadata = pageMetadata({
	description:
		"Monthly seasons: season XP from every XP you earn, season levels, the top 100 by season XP or by any season stat, the rewards each place earns and past seasons' final standings.",
	path: "/leaderboards/seasons",
	title: "Seasons",
});

const ISO2_RE = /^[A-Za-z]{2}$/;
/** Places that stand on the podium; the table carries on from there. */
const PODIUM_PLACES = 3;
const NUMBER_RE = /^\d{1,6}$/;

const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);

/** `?season=` names one that exists, else the running one. */
function pickSeason(
	items: SeasonDto[],
	current: SeasonDto,
	requested: string | undefined
): SeasonDto {
	if (!(requested && NUMBER_RE.test(requested))) {
		return current;
	}
	return items.find((s) => s.number === Number(requested)) ?? current;
}

/** `?country=` as an ISO code, or null for the whole world. */
function pickCountry(requested: string | undefined): string | null {
	return requested && ISO2_RE.test(requested) ? requested.toUpperCase() : null;
}

/** `?stat=` names a season stat board, else the season XP board. */
function pickStat(requested: string | undefined): SeasonBoardStat {
	return isSeasonBoardStat(requested) ? requested : SEASON_XP_BOARD;
}

/**
 * Season history: a paid season's final top 100 show their rank badges (not
 * on a country board or a stat board, whose places differ from the paid ones).
 */
function historyBadges(
	season: SeasonDto,
	country: string | null,
	stat: SeasonBoardStat
): SeasonDto | null {
	return season.status === "frozen" &&
		season.rewardsPaidAt &&
		country === null &&
		stat === SEASON_XP_BOARD
		? season
		: null;
}

/** The badge kinds a player was given for one season. */
function earnedIn(
	profile: PlayerSeasonsResponse | null,
	season: number
): ReadonlySet<SeasonBadgeKind> {
	const badges = profile?.badges ?? [];
	return new Set(badges.filter((b) => b.season === season).map((b) => b.kind));
}

/**
 * The signed-in viewer's reads for one season board: their badges and paid
 * places (rank badges, from every season), and the players ranked around them
 * on this board (#156).
 */
function viewerReads(
	season: number,
	board: Query,
	me: Me | null
): Promise<[PlayerSeasonsResponse | null, SeasonAroundResponse | null]> {
	if (!me) {
		return Promise.resolve([null, null]);
	}
	return Promise.all([
		apiGetOrNull<PlayerSeasonsResponse>(
			`/api/progression/seasons/players/${me.user.steamId}`
		),
		apiGetOrNull<SeasonAroundResponse>(
			`/api/progression/seasons/${season}/around`,
			board
		),
	]);
}

/**
 * Everything under the banner. It reads its own data and comes in a Suspense
 * of its own: these parts are most of the page's HTML, and in one piece
 * with them the banner showed only when the last of it was here (#3119).
 */
async function SeasonBoard({
	country,
	me,
	mine,
	season,
	seasons,
	stat,
}: {
	country: string | null;
	me: Me | null;
	mine: MySeasonResponse | null;
	season: SeasonDto;
	/** Every season, for the picker. */
	seasons: SeasonDto[];
	stat: SeasonBoardStat;
}) {
	const boardQuery: Query = {
		country,
		stat: stat === SEASON_XP_BOARD ? null : stat,
	};
	const [board, countries, [profile, around]] = await Promise.all([
		apiGetPublicOrNull<SeasonLeaderboardResponse>(
			`/api/progression/seasons/${season.number}/leaderboard`,
			boardQuery
		),
		apiGetPublicOrNull<SeasonCountriesResponse>(
			`/api/progression/seasons/${season.number}/countries`
		),
		viewerReads(season.number, boardQuery, me),
	]);
	const rows = board?.items ?? [];
	const countryItems = countries?.items ?? [];
	const myCountry = mine?.standing?.country?.code ?? null;
	const defaultCountry =
		myCountry && countryItems.some((c) => c.code === myCountry)
			? myCountry
			: null;
	const state = seasonState(season);

	return (
		<>
			<section aria-labelledby="season-board" className="min-w-0 space-y-4">
				<div className="flex flex-wrap items-center justify-between gap-3">
					<h2 className="font-bold text-lg" id="season-board">
						{state === "final" ? "Final standings" : "Leaderboard"}
					</h2>
					<div className="flex flex-wrap items-center gap-2">
						<SeasonStatPicker value={stat} />
						<ScopeSwitch
							countries={countryItems}
							country={country}
							defaultCountry={defaultCountry}
						/>
						{seasons.length > 1 ? (
							<SeasonPicker seasons={seasons} value={season.number} />
						) : null}
						<RememberedReset />
					</div>
				</div>
				{me?.user.steamId ? (
					<SeasonAround
						country={country !== null}
						rows={around?.items ?? []}
						stat={stat}
						viewer={me.user.steamId}
					/>
				) : null}
				<SeasonPodium
					accent={seasonTheme(season).color}
					metricLabel={seasonMetricLabel(stat)}
					rows={rows}
					valueLabel={(row) => seasonValueLabel(stat, row.value)}
				/>
				{/* A board that ends on the podium needs no table; an empty one
				    still says so. */}
				{rows.length === 0 || rows.length > PODIUM_PLACES ? (
					<SeasonTable
						badges={historyBadges(season, country, stat)}
						country={country !== null}
						highlight={me?.user.steamId ?? null}
						over={state !== "running"}
						rows={rows.slice(PODIUM_PLACES)}
						stat={stat}
					/>
				) : null}
			</section>
			<SeasonRewards
				mine={mine?.standing ?? null}
				paid={
					profile?.ranks.find((r) => r.season.number === season.number) ?? null
				}
				season={season}
				signedIn={me !== null}
			/>
			<SeasonBadges earned={earnedIn(profile, season.number)} season={season} />
			<LevelMetals />
		</>
	);
}

/**
 * No `loading.tsx` here: with one, the first HTML holds only its grey boxes,
 * and on a slow phone the banner took their place more than a second later.
 */
export default async function SeasonsPage({
	searchParams,
}: {
	searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
	const query = await searchParams;
	const [overview, me] = await Promise.all([
		apiGetPublic<SeasonsResponse>("/api/progression/seasons"),
		getMe(),
	]);
	const { current } = overview;
	if (!current) {
		return (
			<>
				<PageHeader
					description="Season XP, season levels and season leaderboards."
					title="Seasons"
				/>
				<p className="rounded-xl bg-tint px-4 py-10 text-center text-muted-foreground text-sm">
					No season is running right now.
				</p>
			</>
		);
	}
	const season = pickSeason(overview.items, current, one(query.season));
	const country = pickCountry(one(query.country));
	const stat = pickStat(one(query.stat));

	const mine = me
		? await apiGetOrNull<MySeasonResponse>("/api/progression/seasons/me", {
				season: season.number,
			})
		: null;

	return (
		<div className="space-y-10">
			<SeasonHero
				season={season}
				signedIn={me !== null}
				standing={mine?.standing ?? null}
			/>
			{me?.user.steamId &&
			mine?.standing &&
			seasonState(season) === "running" ? (
				<LevelUpWatch
					level={mine.standing.level}
					player={me.user.steamId}
					season={season.number}
				/>
			) : null}
			{/* A link to a season stays as it is; the season is not remembered. */}
			<RememberedList
				at={SEASONS_HREF}
				choices="stat country"
				className="space-y-10"
				linkedBy="season"
				name="board-seasons"
			>
				<Suspense
					fallback={
						<BoardLoading id="seasons-board">
							<SeasonBoardLoading />
						</BoardLoading>
					}
				>
					<SeasonBoard
						country={country}
						me={me}
						mine={mine}
						season={season}
						seasons={overview.items}
						stat={stat}
					/>
				</Suspense>
			</RememberedList>
		</div>
	);
}
