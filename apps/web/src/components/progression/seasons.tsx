"use client";

import type {
	SeasonCountry,
	SeasonDto,
	SeasonLeaderboardRow,
} from "@hype/contracts/progression";
import {
	SEASON_XP_BOARD,
	type SeasonBoardStat,
	type SeasonStatKey,
	seasonBoardLabel,
} from "@hype/contracts/progression-season-stats";
import { SEASON_REWARD_TOP } from "@hype/contracts/season-rewards";
import { ToggleGroup, ToggleGroupItem } from "@hype/ui/components/toggle-group";

import { SimpleSelect } from "@/components/admin/simple-select";
import { BadgeTrigger } from "@/components/badges/badge-trigger";
import { Flag } from "@/components/core/flag";
import { Num } from "@/components/core/num";
import { LevelBadge } from "@/components/seasons/level-badge";
import { SeasonRankBadge } from "@/components/seasons/season-rank-badge";
import {
	formatHours,
	seasonEmptyLine,
} from "@/components/seasons/season-stat-format";
import { seasonState } from "@/components/seasons/season-state";
import { changedHref, useWantedUrl } from "@/components/site/wanted-url";
import {
	type Column,
	DataTable,
	HEADER_BUTTON,
} from "@/components/stats/data-table";
import { PlayerCell, YouPill } from "@/components/stats/player-cell";

/**
 * Change the `?season=` / `?country=` / `?stat=` query of the page
 * (server-rendered board), staying where the page is scrolled.
 */
export function useQueryNav() {
	const { go } = useWantedUrl();
	return (changes: Record<string, string | null>) =>
		go((wanted) => changedHref(wanted, changes), { push: true });
}

/** What the picker says after a season that is not final yet. */
const STATE_MARK = { counting: " (counting)", final: "", running: " (live)" };

/** Past seasons selector (newest first). */
export function SeasonPicker({
	seasons,
	value,
}: {
	seasons: SeasonDto[];
	value: number;
}) {
	const go = useQueryNav();
	const latest = seasons[0]?.number;
	return (
		<SimpleSelect
			aria-label="Season"
			className="w-44"
			onChange={(v) =>
				go({ country: null, season: Number(v) === latest ? null : v })
			}
			options={seasons.map((s) => ({
				label: `${s.name}${STATE_MARK[seasonState(s)]}`,
				value: String(s.number),
			}))}
			size="sm"
			value={String(value)}
		/>
	);
}

/** Global / country switch of the board. */
export function ScopeSwitch({
	countries,
	country,
	defaultCountry,
}: {
	countries: (SeasonCountry & { players: number })[];
	country: string | null;
	/** The viewer's country when it has players, else the biggest one. */
	defaultCountry: string | null;
}) {
	const go = useQueryNav();
	const fallback = defaultCountry ?? countries[0]?.code ?? null;
	return (
		<div className="flex flex-wrap items-center gap-2">
			<ToggleGroup
				aria-label="Leaderboard scope"
				onValueChange={(next) => {
					const [v] = next;
					if (!v) {
						return;
					}
					if (v === "global") {
						go({ country: null });
					} else if (fallback) {
						go({ country: country ?? fallback });
					}
				}}
				size="sm"
				value={[country ? "country" : "global"]}
				variant="outline"
			>
				<ToggleGroupItem value="global">Global</ToggleGroupItem>
				<ToggleGroupItem disabled={!fallback} value="country">
					Country
				</ToggleGroupItem>
			</ToggleGroup>
			{country ? (
				<SimpleSelect
					aria-label="Country"
					className="w-48"
					onChange={(v) => go({ country: v })}
					options={countries.map((c) => ({
						label: c.name,
						value: c.code,
					}))}
					size="sm"
					value={country}
				/>
			) : null}
		</div>
	);
}

/** The stats the table shows after the board's own value (wide screens). */
const EXTRA_STATS: readonly { header: string; id: SeasonStatKey }[] = [
	{ header: "Kills", id: "kills" },
	{ header: "Deaths", id: "deaths" },
	{ header: "Assists", id: "assists" },
	{ header: "Damage", id: "damage" },
	{ header: "Healing", id: "healing" },
];

/** A board value in a cell: counts like the other boards, time played in hours. */
function StatValue({ stat, value }: { stat: SeasonBoardStat; value: number }) {
	return stat === "timePlayed" ? (
		<span title={`${formatHours(value)} hours`}>{formatHours(value)} h</span>
	) : (
		<Num value={value} />
	);
}

/** A stat column's header: switches the board to that stat. */
function StatHeader({ label, stat }: { label: string; stat: SeasonStatKey }) {
	const go = useQueryNav();
	const name = seasonBoardLabel(stat);
	return (
		<button
			aria-label={`Rank by ${name}`}
			className={HEADER_BUTTON}
			onClick={() => go({ stat })}
			title={`Rank by ${name}`}
			type="button"
		>
			{label}
		</button>
	);
}

/**
 * Rows drawn at first and with each step down. The board has up to 97 of them
 * and they are most of the page: drawn at once, each change of its styles
 * costs twice as much (#1459).
 */
const ROWS_AT_ONCE = 25;

/** The rows of a season board under its podium (global or one country). */
export function SeasonTable({
	rows,
	highlight,
	country,
	stat = SEASON_XP_BOARD,
	badges = null,
	caption = "Season leaderboard",
	name = "season",
	noun = "players below the podium",
	over = false,
}: {
	rows: SeasonLeaderboardRow[];
	/** The viewer's SteamID64 (row highlighted). */
	highlight: string | null;
	country: boolean;
	/** What the board ranks by (default: season XP). */
	stat?: SeasonBoardStat;
	/** A paid season's final board: the top 100 show their rank badge. */
	badges?: SeasonDto | null;
	/** What the table lists, for screen readers. */
	caption?: string;
	/** Its own name when it is not the board: its order is saved under it. */
	name?: string;
	/** What its rows are ("That's all 97 players below the podium."). */
	noun?: string;
	/** The season is over. */
	over?: boolean;
}) {
	const columns: Column<SeasonLeaderboardRow>[] = [
		{
			align: "right",
			cell: (r) =>
				badges && r.rank <= SEASON_REWARD_TOP ? (
					<SeasonRankBadge
						className="h-10 w-auto"
						rank={r.rank}
						season={badges}
						size="sm"
					/>
				) : (
					<span className="font-mono text-muted-foreground tabular-nums">
						{r.rank}
					</span>
				),
			className: badges ? "w-12" : "w-10",
			fit: "always",
			header: "#",
			id: "rank",
			sort: (r) => r.rank,
			width: 48,
		},
		{
			cell: (r) => (
				<BadgeTrigger
					className="inline-flex"
					request={{
						family: "season",
						name: r.player.name,
						season: r.level,
						steamId: r.player.steamId,
					}}
				>
					<LevelBadge level={r.level} size="sm" />
				</BadgeTrigger>
			),
			className: "w-12",
			header: "Level",
			id: "level",
			sort: (r) => r.level,
		},
		{
			cell: (r) => (
				<PlayerCell
					beside={r.player.steamId === highlight ? <YouPill /> : null}
					player={r.player}
				/>
			),
			fit: "name",
			header: "Name",
			id: "name",
			sort: (r) => r.player.name.toLowerCase(),
		},
		...(country
			? []
			: [
					{
						cell: (r: SeasonLeaderboardRow) =>
							r.country ? (
								<span className="inline-flex items-center gap-1.5">
									<Flag code={r.country.code} />
									<span className="truncate">{r.country.name}</span>
								</span>
							) : (
								<span className="text-muted-foreground">None</span>
							),
						header: "Country",
						id: "country",
						sort: (r: SeasonLeaderboardRow) => r.country?.name ?? "",
						width: 130,
					},
				]),
		{
			align: "right",
			cell: (r) => (
				<span className="font-mono tabular-nums">
					<StatValue stat={stat} value={r.value} />
				</span>
			),
			fit: "always",
			header: seasonBoardLabel(stat),
			id: "value",
			sort: (r) => r.value,
		},
		...EXTRA_STATS.filter((extra) => extra.id !== stat).map(
			(extra): Column<SeasonLeaderboardRow> => ({
				align: "right",
				cell: (r) => (
					<span className="font-mono text-muted-foreground tabular-nums">
						<Num value={r.stats[extra.id]} />
					</span>
				),
				header: <StatHeader label={extra.header} stat={extra.id} />,
				id: extra.id,
			})
		),
	];
	return (
		<DataTable
			caption={caption}
			columns={columns}
			defaultSort={{ id: "rank" }}
			empty={seasonEmptyLine(stat, { country, over })}
			name={name}
			noun={noun}
			pageSize={ROWS_AT_ONCE}
			rowClassName={(r) =>
				// On the cells, like the other boards: the body stripes the rows itself.
				r.player.steamId === highlight ? "[&>td]:bg-brand/15" : undefined
			}
			rowKey={(r) => r.player.steamId}
			rows={rows}
		/>
	);
}
