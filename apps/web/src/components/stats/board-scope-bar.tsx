import { PLAYER_REGIONS } from "@hype/contracts/player-regions";
import type { CountryRow } from "@hype/contracts/stats";
import type {
	BoardScope,
	BoardScopeQuery,
	RegionStandings,
} from "@hype/contracts/stats-regions";
import type { Route } from "next";
import Link from "next/link";

import { docsUrl } from "@/components/core/docs-link";
import { FilterChipLink } from "@/components/site/filter-chip";
import { RememberedReset } from "@/components/site/remembered-list";
import { apiGetPublic } from "@/lib/api";
import { countLabel } from "@/lib/format";

import {
	boardHref,
	type CountryOption,
	REGION_RULE,
	scopeName,
} from "./board-scope";
import { CountryPicker } from "./country-picker";

/** Regions that always have a chip (where the game servers are busiest). */
const ALWAYS_SHOWN = new Set<string>(["sea", "eu", "na"]);

/** One choice of a board switch: the site's filter chip, as a link. */
export const ScopeChip = FilterChipLink;

/** Countries with players, most players first (the picker's list). */
const toOptions = (rows: CountryRow[]): CountryOption[] =>
	rows
		.flatMap((row) =>
			row.code && row.players > 0
				? [{ code: row.code, name: row.name, players: row.players }]
				: []
		)
		.sort((a, b) => b.players - a.players || a.name.localeCompare(b.name));

/**
 * The scope switch above a player board: Global, the regions with players and
 * a searchable country picker. Every choice is a link (`?region=`,
 * `?country=`), so a board in a scope is shareable and rendered on the server.
 */
export async function BoardScopeBar({
	basePath,
	scope,
}: {
	/** The board's path without a query ("/leaderboards/casino"). */
	basePath: string;
	scope: BoardScope;
}) {
	const [regions, countries] = await Promise.all([
		apiGetPublic<RegionStandings>("/api/stats/leaderboards/regions"),
		apiGetPublic<{ items: CountryRow[] }>("/api/stats/leaderboards/countries"),
	]);
	return (
		<ScopeBarView
			basePath={basePath}
			countries={countries.items}
			regionPlayers={new Map(regions.items.map((r) => [r.id, r.players]))}
			scope={scope}
		/>
	);
}

/**
 * The scope bar itself, from data already read: also drawn (hidden, as a
 * shape) by the leaderboard loading screens.
 */
export function ScopeBarView({
	basePath,
	countries,
	regionPlayers: players,
	scope,
}: {
	basePath: string;
	countries: CountryRow[];
	/** Players per region id; regions without players get no chip. */
	regionPlayers: ReadonlyMap<string, number>;
	scope: BoardScope;
}) {
	const activeRegion = scope.kind === "region" ? scope.region.id : null;
	const activeCountry = scope.kind === "country" ? scope.country.code : null;
	// One fixed order (the standings themselves are ordered by XP).
	const chips = PLAYER_REGIONS.filter(
		(region) =>
			ALWAYS_SHOWN.has(region.id) ||
			(players.get(region.id) ?? 0) > 0 ||
			region.id === activeRegion
	);
	const href = (to: BoardScopeQuery) => boardHref(basePath, to);
	return (
		<div className="mb-4 space-y-2">
			<nav
				aria-label="Leaderboard scope"
				className="flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center sm:gap-1.5"
			>
				{/* Phone: one row of chips that scrolls sideways inside itself. */}
				<div className="page-bleed flex gap-1.5 overflow-x-auto py-1 [scrollbar-width:none] sm:contents">
					<ScopeChip active={scope.kind === "global"} href={href({})}>
						Global
					</ScopeChip>
					{chips.map((region) => (
						<ScopeChip
							active={region.id === activeRegion}
							href={href({ region: region.id })}
							key={region.id}
						>
							{region.name}
						</ScopeChip>
					))}
				</div>
				<CountryPicker
					basePath={basePath}
					countries={toOptions(countries)}
					selected={activeCountry}
				/>
				<RememberedReset className="self-start sm:self-auto" />
			</nav>
			<p className="max-w-prose text-[13px] text-muted-foreground">
				{/* Said out loud when a region or a country is chosen. */}
				<span className="font-medium text-foreground" role="status">
					{scopeName(scope)}: {countLabel(scope.players, "player")}.
				</span>{" "}
				{scope.kind === "country" && scope.region ? (
					<>
						Part of{" "}
						<Link
							className="font-medium text-foreground underline underline-offset-2"
							href={href({ region: scope.region.id }) as Route}
						>
							{scope.region.name}
						</Link>
						.{" "}
					</>
				) : null}
				{REGION_RULE}{" "}
				<Link
					className="underline underline-offset-2"
					href={docsUrl("community/leaderboards") as Route}
				>
					How regions work
				</Link>
			</p>
		</div>
	);
}
