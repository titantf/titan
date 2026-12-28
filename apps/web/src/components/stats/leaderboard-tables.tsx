"use client";

import type {
	ActivityRow,
	CasinoRow,
	DodgeballRow,
	OverallRow,
} from "@hype/contracts/stats";
import { GLOBAL_RANK_CAP } from "@hype/contracts/stats-regions";
import { cn } from "@hype/ui/lib/utils";
import { HeartIcon, SmileIcon, StarIcon } from "lucide-react";
import type { Route } from "next";
import Link from "next/link";
import type { ReactNode } from "react";
import { CurrencyAmount } from "@/components/core/currency-amount";
import { Flag } from "@/components/core/flag";
import { Credits, Num } from "@/components/core/num";
import { CareerLevelChip } from "@/components/rebirth/career-level-chip";
import { CAREER_HREF } from "@/config/leaderboard-pages";
import { useMe } from "@/hooks/use-me";
import { boardHref } from "./board-scope";
import { type Column, DataTable } from "./data-table";
import { fmt, fmt2 } from "./format";
import { PlayerCell } from "./player-cell";
import { statNum } from "./stat-num";

interface PlayerRow {
	player: OverallRow["player"];
}

/** SteamID of the signed-in viewer (null when signed out): their row is marked. */
export const useMySteamId = (): string | null =>
	useMe().data?.profile?.steamId ?? null;

/** Tint of the viewer's own row (on the cells: the body stripes rows itself). */
export const mine =
	(steamId: string | null) =>
	(r: PlayerRow): string | undefined =>
		steamId && r.player.steamId === steamId ? "[&>td]:bg-brand/15" : undefined;

export const rank = <T extends { rank: number }>(): Column<T> => ({
	align: "right",
	cell: (r) => <span className="text-muted-foreground">{r.rank}</span>,
	className: "w-8",
	fit: "always",
	header: "#",
	id: "rank",
	sort: (r) => r.rank,
	width: 36,
});

/**
 * Avatar, name and level; the viewer's own row also says "You" (not only a
 * tint). A board with its own level column passes `showLevel` false.
 */
export const player = <T extends PlayerRow>(
	steamId: string | null,
	showLevel = true,
	/** Stands in the place of the avatar. */
	picture?: (row: T) => ReactNode
): Column<T> => ({
	cell: (r) =>
		steamId && r.player.steamId === steamId ? (
			<span className="flex min-w-0 items-center gap-2">
				<PlayerCell
					picture={picture?.(r)}
					player={r.player}
					showLevel={showLevel}
				/>
				<span className="shrink-0 rounded-full bg-brand px-1.5 py-0.5 font-bold text-[10px] text-brand-foreground uppercase leading-none">
					You
				</span>
			</span>
		) : (
			<PlayerCell
				picture={picture?.(r)}
				player={r.player}
				showLevel={showLevel}
			/>
		),
	fit: "name",
	header: "Name",
	id: "name",
	sort: (r) => r.player.name.toLowerCase(),
});

/**
 * Every player table takes `where`: " in Southeast Asia" on a region or
 * country board, "" on the Global one (captions and empty states).
 */
interface BoardProps<Row> {
	rows: Row[];
	where?: string;
}

/** A score cell: "9,999", then "12.3K" with the exact value on hover and for screen readers. */
const numCell = (v: number | null): ReactNode =>
	v === null || v === undefined ? "—" : <Num value={Math.round(v)} />;

export const num = <T,>(
	id: string,
	header: ReactNode,
	get: (r: T) => number | null,
	format: (v: number | null) => ReactNode = numCell
): Column<T> => ({
	align: "right",
	cell: (r) => format(get(r)),
	header,
	id,
	sort: get,
});

const searchPlayer = (r: { player: { name: string } }) => r.player.name;

/* --------------------------------- overall -------------------------------- */

/** A player's country: links to that country's board when the site knows the code. */
function CountryCell({ country }: { country: OverallRow["country"] }) {
	if (!country.name) {
		return <span className="text-muted-foreground">None</span>;
	}
	const label = (
		<>
			<Flag code={country.code} />
			<span className="truncate">{country.name}</span>
		</>
	);
	return country.code ? (
		<Link
			className="inline-flex items-center gap-1.5 hover:underline"
			href={boardHref(CAREER_HREF, { country: country.code }) as Route}
			prefetch={false}
			scroll={false}
			title={`Leaderboard of ${country.name}`}
		>
			{label}
		</Link>
	) : (
		<span className="inline-flex items-center gap-1.5">{label}</span>
	);
}

/** Place on the Global board, shown quietly next to the rank inside a scope. */
const globalRank: Column<OverallRow> = {
	align: "right",
	cell: (r) => (
		<span className="text-muted-foreground">
			{r.globalRank ? (
				<>#{statNum(r.globalRank)}</>
			) : (
				<>{statNum(GLOBAL_RANK_CAP)}+</>
			)}
		</span>
	),
	header: "Global",
	id: "globalRank",
	sort: (r) => r.globalRank ?? null,
	width: 64,
};

/**
 * The level people see: it counts from the last rebirth. The
 * board itself ranks by lifetime XP, so a rebirth never costs a place.
 */
const levelColumn: Column<OverallRow> = {
	align: "right",
	cell: (r) => (
		<CareerLevelChip
			className="justify-end"
			level={r.level}
			name={r.player.name}
			rebirths={r.rebirths}
			steamId={r.player.steamId}
		/>
	),
	header: "Level",
	id: "level",
	sort: (r) => r.level,
	width: 68,
};

const countryColumn: Column<OverallRow> = {
	cell: (r) => <CountryCell country={r.country} />,
	header: "Country",
	id: "country",
	sort: (r) => r.country.name,
	width: 130,
};

/**
 * The viewer's window of the overall board ("Around you"): their own row
 * with the players just above and below, in the board's order.
 */
export function OverallAroundTable({
	rows,
	where = "",
}: BoardProps<OverallRow>) {
	const me = useMySteamId();
	const columns: Column<OverallRow>[] = [
		rank(),
		player(me, false),
		num("score", "Score", (r) => r.score),
		levelColumn,
		countryColumn,
	];
	return (
		<DataTable
			caption={`Players around you${where}`}
			columns={columns}
			defaultSort={{ desc: false, id: "rank" }}
			name="overall-around"
			pageSize={25}
			rowClassName={mine(me)}
			rowKey={(r) => r.player.steamId}
			rows={rows}
		/>
	);
}

export function OverallTable({ rows, where = "" }: BoardProps<OverallRow>) {
	const me = useMySteamId();
	const columns: Column<OverallRow>[] = [
		rank(),
		// Region and country boards: the rank above runs from 1 inside the scope.
		...(where ? [globalRank] : []),
		player(me, false),
		num("score", "Score", (r) => r.score),
		levelColumn,
		countryColumn,
		{
			...num(
				"credits",
				"Currency",
				(r: OverallRow) => r.credits,
				(v) => <Credits cents={v ?? 0} />
			),
			width: 92,
		},
		num(
			"gems",
			"Gems",
			(r) => r.gems,
			(v) => <CurrencyAmount amount={v ?? 0} currency="gems" />
		),
		num("kills", "Kills", (r) => r.kills),
		num("assists", "Assists", (r) => r.assists),
		num("deaths", "Deaths", (r) => r.deaths),
		num("kdr", "KDR", (r) => r.kdr, fmt2),
		num("rounds", "Rounds Won", (r) => r.roundsWon),
		num("contracts", "Contracts completed", (r) => r.contractsCompleted),
		num("kc", "Killing Camp BP", (r) => r.battlepassKillingCamp),
		num("tod", "Tour of Destruction BP", (r) => r.battlepassTourOfDestruction),
	];
	return (
		<DataTable
			caption={`Career leaderboard${where}`}
			columns={columns}
			defaultSort={{ desc: true, id: "score" }}
			empty={
				where
					? `No players${where} yet. Players join a region through the country on their profile.`
					: "No players yet."
			}
			name="overall"
			pageSize={100}
			rowClassName={mine(me)}
			rowKey={(r) => r.player.steamId}
			rows={rows}
		/>
	);
}

/* -------------------------------- activity -------------------------------- */

const tone = (value: number, icon: ReactNode, className: string) => (
	<span
		className={cn(
			"inline-flex items-center justify-end gap-1",
			value > 0 ? className : "text-muted-foreground"
		)}
	>
		{numCell(value)}
		{icon}
	</span>
);
const heart = <HeartIcon className="size-3" />;
const star = <StarIcon className="size-3" />;
const smile = <SmileIcon className="size-3" />;

export function ActivityTable({ rows, where = "" }: BoardProps<ActivityRow>) {
	const me = useMySteamId();
	const columns: Column<ActivityRow>[] = [
		rank(),
		player(me),
		num(
			"score",
			"Score",
			(r) => r.score,
			(v) => <b>{numCell(v)}</b>
		),
		num("posts", "Posts", (r) => r.posts),
		num("comments", "Comments", (r) => r.comments),
		num(
			"subscribed",
			"Subscribed",
			(r) => r.subscribed,
			(v) => tone(v ?? 0, star, "text-foreground")
		),
		num(
			"postLikes",
			"Likes recv. (posts)",
			(r) => r.postLikes,
			(v) => tone(v ?? 0, heart, "text-foreground")
		),
		num(
			"commentLikes",
			"Likes recv. (comments)",
			(r) => r.commentLikes,
			(v) => tone(v ?? 0, heart, "text-foreground")
		),
		num(
			"postLiked",
			"Likes given (posts)",
			(r) => r.postLiked,
			(v) => tone(v ?? 0, heart, "text-foreground")
		),
		num(
			"commentLiked",
			"Likes given (comments)",
			(r) => r.commentLiked,
			(v) => tone(v ?? 0, heart, "text-foreground")
		),
		num("threads", "Threads", (r) => r.threads),
		num("forumComments", "Thread comments", (r) => r.forumComments),
		num(
			"threadsSubscribed",
			"Threads subscribed",
			(r) => r.threadsSubscribed,
			(v) => tone(v ?? 0, star, "text-foreground")
		),
		num(
			"forumThreadReactions",
			"Reactions recv. (threads)",
			(r) => r.forumThreadReactions,
			(v) => tone(v ?? 0, smile, "text-foreground")
		),
		num(
			"forumCommentLikes",
			"Likes recv. (thread comments)",
			(r) => r.forumCommentLikes,
			(v) => tone(v ?? 0, smile, "text-foreground")
		),
		num(
			"threadsReacted",
			"Reactions given (threads)",
			(r) => r.threadsReacted,
			(v) => tone(v ?? 0, smile, "text-foreground")
		),
		num(
			"forumCommentLiked",
			"Likes given (thread comments)",
			(r) => r.forumCommentLiked,
			(v) => tone(v ?? 0, smile, "text-foreground")
		),
	];
	return (
		<DataTable
			caption={`Activity leaderboard${where}`}
			columns={columns}
			defaultSort={{ desc: true, id: "score" }}
			empty={`No activity${where} yet.`}
			name="activity"
			pageSize={25}
			rowClassName={mine(me)}
			rowKey={(r) => r.player.steamId}
			rows={rows}
			search={searchPlayer}
			searchPlaceholder="Filter players…"
		/>
	);
}

/* --------------------------------- casino --------------------------------- */

export function CasinoTable({ rows, where = "" }: BoardProps<CasinoRow>) {
	const me = useMySteamId();
	const columns: Column<CasinoRow>[] = [
		rank(),
		player(me),
		num(
			"wins",
			"Coinflip wins",
			(r) => r.coinflipWins,
			(v) => <span className="text-success">{numCell(v)}</span>
		),
		num(
			"losses",
			"Coinflip losses",
			(r) => r.coinflipLosses,
			(v) => <span className="text-destructive">{numCell(v)}</span>
		),
		num("jackpot", "Jackpot wins", (r) => r.jackpotWins),
		num("safes", "Safes opened", (r) => r.safesOpened),
		num("lotteries", "Lotteries won", (r) => r.lotteriesWon),
	];
	return (
		<DataTable
			caption={`Arcade leaderboard${where}`}
			columns={columns}
			defaultSort={{ desc: true, id: "wins" }}
			empty={`No players${where} yet.`}
			name="arcade"
			pageSize={100}
			rowClassName={mine(me)}
			rowKey={(r) => r.player.steamId}
			rows={rows}
		/>
	);
}

/* -------------------------------- dodgeball ------------------------------- */

const mph = (v: number | null) => (v === null ? "—" : `${fmt(v)} MPH`);

/** Everybody starts season 2 with it, also who never plays it. */
const START_RATING = 1600;

/** 0 is what a player has who never played: no result. */
const played = (v: number): number | null => (v === 0 ? null : v);

export function DodgeballTable({ rows, where = "" }: BoardProps<DodgeballRow>) {
	const me = useMySteamId();
	const columns: Column<DodgeballRow>[] = [
		rank(),
		player(me),
		num("sr1", "Skill rating (S1)", (r) => played(r.s1.skillRating)),
		num("speed1", "Top speed (S1)", (r) => played(r.s1.topSpeed), mph),
		num("sr2", "Skill rating (S2)", (r) =>
			r.s2.seasonHigh === 0 && r.s2.skillRating === START_RATING
				? null
				: r.s2.skillRating
		),
		num("high2", "Season high (S2)", (r) => played(r.s2.seasonHigh)),
		num("speed2", "Top speed (S2)", (r) => played(r.s2.topSpeed), mph),
	];
	return (
		<DataTable
			caption={`Dodgeball leaderboard${where}`}
			columns={columns}
			defaultSort={{ desc: false, id: "rank" }}
			empty={`No dodgeball players${where} yet.`}
			name="dodgeball"
			pageSize={100}
			rowClassName={mine(me)}
			rowKey={(r) => r.player.steamId}
			rows={rows}
		/>
	);
}
