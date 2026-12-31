"use client";

import type { Legend } from "@hype/contracts/legends-hunt";
import { fullNumber } from "@hype/contracts/number-format";
import type {
	PlayLive,
	PlayLiveGoal,
	PlayLiveMe,
	PlayLiveNext,
	PlayLiveRaid,
} from "@hype/contracts/play-live";
import {
	PLAY_LIVE_ME_PATH,
	PLAY_LIVE_PATH,
} from "@hype/contracts/play-live-paths";
import { Badge } from "@hype/ui/components/badge";
import { cn } from "@hype/ui/lib/utils";
import { useQuery } from "@tanstack/react-query";
import { SwordsIcon } from "lucide-react";
import type { Route } from "next";
import Link from "next/link";
import { type ReactNode, useEffect, useState } from "react";
import { OvertimeBar } from "@/components/community/overtime-bar";
import { Num } from "@/components/core/num";
import { WidgetThumb } from "@/components/home-widgets/widget-card";
import { LegendHealthBar } from "@/components/legends/legend-health-bar";
import { legendPicture } from "@/components/legends/legend-picture";
import { UPDATE_SLUG } from "@/components/legends/legends-data";
import { PlayerPicture } from "@/components/player/player-picture";
import { announceJoin } from "@/components/servers/announce-join";
import { coverOf } from "@/components/servers/modes";
import { useServerNow } from "@/hooks/use-server-now";
import { api } from "@/lib/api-client";
import { mapSrc } from "@/lib/art-src";
import { countLabel } from "@/lib/format";
import { livePoll } from "@/lib/query-policy";
import { bestRow, type Row } from "../browser-model";
import { serverName } from "../utils";
import {
	legendJoinRow,
	liveNowCards,
	liveNowCount,
	liveNowGrid,
	raidRows,
	timeLeft,
} from "./live-now-model";
import { LiveReward } from "./live-reward";
import "@/servers-list.css";

/** All three move slowly: a new read every half minute is plenty. */
const REFRESH_MS = 30_000;
/** The viewer's own damage and points: once a minute. */
const ME_REFRESH_MS = 60_000;
/** Where the community week's contract opens (contracts/adapters/community.ts). */
const GOAL_HREF = "/contracts/community";

const shell = "relative flex flex-col overflow-hidden rounded-3xl bg-card p-4";
const heading = "font-display font-extrabold text-lg uppercase";
const title = `${heading} truncate leading-none`;
const chip =
	"inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 font-bold text-[11px] uppercase leading-none";
const pill =
	"inline-flex h-9 flex-1 items-center justify-center gap-1.5 whitespace-nowrap rounded-full px-4 font-semibold text-sm outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring sm:flex-none";
const secondary = `${pill} bg-foreground/[0.08] hover:bg-foreground/[0.14]`;
const primary = `${pill} bg-brand text-brand-foreground hover:bg-brand/90`;

/**
 * The one live feed (the launcher reads it too), from the page's server
 * copy, then every 30 s.
 */
function useLiveFeed(seed: PlayLive | null): PlayLive | null {
	const feed = useQuery({
		initialData: seed ?? undefined,
		queryFn: () => api.get<PlayLive>(PLAY_LIVE_PATH),
		queryKey: ["play", "live", PLAY_LIVE_PATH],
		refetchInterval: livePoll(REFRESH_MS),
		refetchIntervalInBackground: false,
		retry: false,
	});
	return feed.data ?? null;
}

/** The viewer's own part, only when signed in and a legend or goal is live. */
function useLiveMe(enabled: boolean): PlayLiveMe | null {
	const me = useQuery({
		enabled,
		queryFn: () => api.get<PlayLiveMe>(PLAY_LIVE_ME_PATH),
		queryKey: ["play", "live", PLAY_LIVE_ME_PATH],
		refetchInterval: livePoll(ME_REFRESH_MS),
		refetchIntervalInBackground: false,
		retry: false,
	});
	return enabled ? (me.data ?? null) : null;
}

/**
 * The clock for "ends in", read only after the page has mounted, so the
 * server HTML and the first client render agree; until then the line leaves
 * the time out.
 */
function useClock(): number | null {
	const now = useServerNow(REFRESH_MS);
	const [mounted, setMounted] = useState(false);
	useEffect(() => setMounted(true), []);
	return mounted ? now : null;
}

const endsLine = (now: number | null, at: number): string | null => {
	const left = now === null ? null : timeLeft(at - now);
	return left ? `ends in ${left}` : null;
};

/** "Next legend in 2 h 10 min": the time to the next rotation. */
const nextLine = (
	now: number | null,
	next: PlayLiveNext | null
): string | null => {
	const left =
		now === null || !next ? null : timeLeft(Date.parse(next.wakesAt) - now);
	return left ? `Next legend in ${left}` : null;
};

/** The viewer's own share, left out at 0 or signed out. */
const youLine = (value: number | undefined, unit: string): string | null =>
	value && value > 0 ? `You: ${fullNumber(value)} ${unit}` : null;

/** Parts of a meta line, the missing ones left out, joined by a dot. */
const metaLine = (parts: readonly (string | null)[]): string =>
	parts.filter((part): part is string => Boolean(part)).join(" · ");

function LiveChip({ children }: { children: ReactNode }) {
	return (
		<span className={cn(chip, "bg-destructive text-background")}>
			<span aria-hidden="true" className="relative flex size-1.5">
				<span className="absolute inline-flex size-full animate-ping rounded-full bg-current opacity-75 motion-reduce:hidden" />
				<span className="relative inline-flex size-1.5 rounded-full bg-current" />
			</span>
			{children}
		</span>
	);
}

/**
 * 1. Legend of the day: the awake legend, its shared health, the next
 * rotation, the viewer's damage, Join and Fight.
 */
function LegendCard({
	className,
	damage,
	join,
	legend,
	next,
	now,
}: {
	className?: string;
	damage: number | undefined;
	join: Row | null;
	legend: Legend;
	next: PlayLiveNext | null;
	now: number | null;
}) {
	const art = legendPicture(legend);
	const phase = legend.fight?.phaseLabel?.trim() || null;
	const meta = metaLine([nextLine(now, next), youLine(damage, "damage")]);
	return (
		<article
			aria-label={`Legend of the day: ${legend.name}`}
			className={cn(shell, art && "sm:pl-[calc(40%+1rem)]", className)}
		>
			{art ? (
				<div
					aria-hidden="true"
					className="absolute inset-y-0 left-0 hidden w-2/5 sm:block"
				>
					{/* biome-ignore lint/performance/noImgElement: legend art is an outside https picture of any size; a plain img keeps it off the image optimizer */}
					<img
						alt=""
						className="size-full object-cover object-top"
						decoding="async"
						height={296}
						src={art}
						width={320}
					/>
					{/* Only the edge beside the words fades, never the legend. */}
					<span className="absolute inset-y-0 right-0 w-1/5 bg-linear-to-r from-transparent to-card" />
				</div>
			) : null}
			<div className="flex gap-3">
				{art ? (
					// biome-ignore lint/performance/noImgElement: as above
					<img
						alt=""
						aria-hidden="true"
						className="size-[72px] shrink-0 rounded-2xl bg-foreground/[0.06] object-cover object-top sm:hidden"
						decoding="async"
						height={72}
						src={art}
						width={72}
					/>
				) : null}
				<div className="min-w-0 flex-1">
					<p className="flex flex-wrap items-center gap-1.5">
						<LiveChip>Awake</LiveChip>
						{phase ? <b className="font-bold text-xs">{phase}</b> : null}
					</p>
					<h3 className={cn(title, "mt-2")}>{legend.name}</h3>
					<p className="mt-1 text-muted-foreground text-xs">
						Legend {legend.numeral}
					</p>
				</div>
			</div>
			<LegendHealthBar
				className="mt-3"
				health={legend.health}
				maxHealth={legend.maxHealth}
				name={legend.name}
			/>
			{meta ? (
				<p className="mt-2 text-muted-foreground text-xs tabular-nums">
					{meta}
				</p>
			) : null}
			<div className="mt-auto flex gap-2 pt-3">
				{join ? (
					<a
						aria-label={`Join a legend server: ${serverName(join.server)}`}
						className={primary}
						href={join.server.connectUrl}
						onClick={announceJoin}
					>
						Join
					</a>
				) : null}
				<Link className={secondary} href={`/${UPDATE_SLUG}#legends` as Route}>
					Fight
				</Link>
			</div>
		</article>
	);
}

/**
 * 2. Daily raid: today's gamemode, its servers, when it ends, Join. In a row
 * with a taller card its picture lies on top and grows into the room that is
 * left, so the card is never half empty (the launcher's card does the same).
 */
function RaidCard({
	beside,
	now,
	raid,
	rows,
	thumbnails,
}: {
	/** Another card stands in the same row. */
	beside: boolean;
	now: number | null;
	raid: PlayLiveRaid;
	rows: readonly Row[];
	thumbnails: ReadonlyMap<string, string>;
}) {
	const best = bestRow(rows);
	const shown = best ?? rows[0];
	const thumb = shown ? coverOf(shown.server, thumbnails) : null;
	const large = beside && thumb ? mapSrc(thumb, 1024) : null;
	const servers = rows.length > 0 ? rows.length : raid.servers;
	const bonus = `${raid.multiplier}X gems and XP`;
	const meta = metaLine([
		servers > 0 ? `${bonus} on ${countLabel(servers, "server")}` : bonus,
		endsLine(now, Date.parse(raid.endsAt)),
	]);
	return (
		<article aria-label={`Daily raid: ${raid.gamemode}`} className={shell}>
			{large ? (
				<WidgetThumb
					className="hidden h-auto min-h-24 w-full flex-1 rounded-2xl sm:mb-3 sm:grid"
					src={large}
				/>
			) : null}
			<div className="flex gap-3">
				<WidgetThumb
					className={cn("size-14 rounded-2xl", large && "sm:hidden")}
					icon={SwordsIcon}
					src={thumb ? mapSrc(thumb, 256) : null}
				/>
				<div className="min-w-0 flex-1">
					<Badge className="bg-brand/20 text-foreground" variant="secondary">
						Daily raid {raid.multiplier}X
					</Badge>
					<h3 className={cn(title, "mt-2")}>{raid.gamemode}</h3>
					<p className="mt-1 text-muted-foreground text-xs">{meta}</p>
				</div>
			</div>
			<div className="mt-auto flex gap-2 pt-3">
				{best ? (
					<a
						aria-label={`Join the daily raid: ${serverName(best.server)}`}
						className={secondary}
						href={best.server.connectUrl}
						onClick={announceJoin}
					>
						Join
					</a>
				) : (
					<a className={secondary} href="#servers-title">
						See servers
					</a>
				)}
			</div>
		</article>
	);
}

/**
 * 3. Community goal: this week's goal, everyone's progress, the reward,
 * the viewer's points, Open goal.
 */
function GoalCard({
	mine,
	now,
	week,
}: {
	mine: PlayLiveMe | null | undefined;
	now: number | null;
	week: PlayLiveGoal;
}) {
	const percent = Math.min(100, Math.max(0, week.percent));
	const shown = Math.round(percent * 10) / 10;
	const faces = week.topContributors
		.flatMap((c) => (c.user?.avatar ? [c.user] : []))
		.slice(0, 3);
	// Two short lines beside the faces; where they and Open goal do not fit in
	// one row (a tablet's half-width card), Open goal goes under them.
	const players = countLabel(week.participants, "player");
	const ends = endsLine(now, Date.parse(week.expiresAt));
	// The viewer's place and what it earns, or what the top places get.
	const place =
		mine?.goalRank && mine.goalReward
			? `You are #${fullNumber(mine.goalRank)}. ${week.overtime ? "When the week ends" : "If the goal is met"}, that place earns ${mine.goalReward}.`
			: week.rewardTop;
	return (
		<article
			aria-label={`Community goal: ${week.challengeName}`}
			className={shell}
		>
			<p>
				<span className={cn(chip, "bg-foreground/[0.08] text-foreground")}>
					Community goal
				</span>
			</p>
			<h3 className={cn(heading, "mt-2 break-words leading-tight")}>
				{week.challengeName}
			</h3>
			<div
				aria-label={`${week.challengeName}: community progress`}
				aria-valuemax={100}
				aria-valuemin={0}
				aria-valuenow={shown}
				aria-valuetext={`${shown}% done`}
				className="mt-3 h-2.5 overflow-hidden rounded-full bg-foreground/10"
				role="progressbar"
			>
				<span
					className="live-goal-fill block h-full rounded-full transition-[width] duration-500"
					style={{ width: `${percent}%` }}
				/>
			</div>
			<p className="mt-1 flex justify-between gap-2 text-muted-foreground text-xs tabular-nums">
				<span className="truncate">
					<Num
						value={
							week.overtime ? Math.min(week.progress, week.goal) : week.progress
						}
					/>{" "}
					of <Num value={week.goal} />
				</span>
				<b className="text-foreground">{shown}%</b>
			</p>
			{week.overtime ? (
				<OvertimeBar
					className="mt-3"
					left={
						now === null ? null : timeLeft(Date.parse(week.expiresAt) - now)
					}
					overtime={week.overtime}
					yours={mine ? (mine.goalOvertimePoints ?? 0) : undefined}
				/>
			) : null}
			<LiveReward
				className="mt-3"
				item={week.rewardItem}
				name={week.reward}
				points={mine?.goalPoints}
			/>
			{place ? (
				<p className="mt-2 text-muted-foreground text-xs">{place}</p>
			) : null}
			<div className="mt-auto flex flex-wrap items-center gap-3 pt-3">
				<div className="flex min-w-0 flex-auto items-center gap-2">
					{faces.length > 0 ? (
						<span aria-hidden="true" className="flex shrink-0">
							{faces.map((user) => (
								<PlayerPicture
									className="-ml-1.5 size-5 bg-foreground/10 ring-2 ring-card first:ml-0"
									key={user.steamId}
									player={user}
								/>
							))}
						</span>
					) : null}
					<span className="flex min-w-0 flex-col text-muted-foreground text-xs tabular-nums leading-tight">
						<span className="truncate">{players}</span>
						{ends ? <span className="whitespace-nowrap">{ends}</span> : null}
					</span>
				</div>
				<Link className={cn(secondary, "flex-none")} href={GOAL_HREF as Route}>
					Open goal
				</Link>
			</div>
		</article>
	);
}

/**
 * The Play page's live events (#892), above the stage: Legend of the day,
 * Daily raid and Community goal, each only while it runs, with no heading
 * and no empty or loading card. All three empty: nothing at all.
 */
export function LiveNow({
	rows,
	seed,
	signedIn,
	thumbnails,
}: {
	/** The page's server rows (browser-model `toRows`), for Join. */
	rows: readonly Row[];
	/** The page's server read of the live feed, for the first paint. */
	seed: PlayLive | null;
	/** Signed in: also read the viewer's own damage and points. */
	signedIn: boolean;
	/** Map pictures by map name, for the raid's picture. */
	thumbnails: ReadonlyMap<string, string>;
}) {
	const feed = useLiveFeed(seed);
	const now = useClock();
	const cards = liveNowCards(feed);
	const mine = useLiveMe(
		signedIn && (cards.legend !== null || cards.goal !== null)
	);
	const count = liveNowCount(cards);
	if (count === 0) {
		return null;
	}
	const { grid, legendSpan } = liveNowGrid(count);
	return (
		<section aria-label="Live now" className={grid}>
			{cards.legend ? (
				<LegendCard
					className={legendSpan}
					damage={mine?.legendDamage}
					join={legendJoinRow(rows)}
					legend={cards.legend}
					next={feed?.next ?? null}
					now={now}
				/>
			) : null}
			{cards.raid ? (
				<RaidCard
					beside={count > 1}
					now={now}
					raid={cards.raid}
					rows={raidRows(rows)}
					thumbnails={thumbnails}
				/>
			) : null}
			{cards.goal ? <GoalCard mine={mine} now={now} week={cards.goal} /> : null}
		</section>
	);
}
