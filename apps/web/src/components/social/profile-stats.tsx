import {
	Card,
	CardContent,
	CardHeader,
	CardTitle,
} from "@hype/ui/components/card";
import type { Route } from "next";
import Link from "next/link";
import type { ReactNode } from "react";
import { type Currency, CurrencyIcon } from "@/components/core/currency-icon";
import { Credits, Num } from "@/components/core/num";
import type { ProfileView } from "@/components/social/types";
import { boardHref } from "@/components/stats/board-scope";
import type { StatGlyphName } from "@/components/stats/stat-glyphs";
import {
	StatIcon,
	type StatTone,
	toneStyle,
} from "@/components/stats/stat-icon";
import { CAREER_HREF } from "@/config/leaderboard-pages";
import { formatNumberFull } from "@/lib/format";

export const TILE =
	"flex min-w-0 items-center gap-2.5 rounded-md bg-tint px-2.5 py-2";

/**
 * A stat with its icon (#1204); the card sets the icon colour. An amount of a
 * currency has the currency's icon there, so its value is drawn without one.
 */
export function Stat({
	currency,
	icon,
	label,
	value,
}: {
	currency?: Currency;
	icon: StatGlyphName;
	label: string;
	value: ReactNode;
}) {
	return (
		<div className={TILE}>
			<StatIcon glyph={icon}>
				{currency ? (
					<CurrencyIcon className="size-5" currency={currency} />
				) : null}
			</StatIcon>
			<div className="min-w-0">
				<p className="text-muted-foreground text-xs">{label}</p>
				<p className="font-semibold text-lg tabular-nums">{value}</p>
			</div>
		</div>
	);
}

/**
 * A rank ("#12 of 4,120, in Southeast Asia") that opens the board it is a
 * rank on. Ranks count the players with at least as much XP.
 */
function RankStat({
	href,
	icon,
	label,
	rank,
	where,
}: {
	href: string | null;
	icon: StatGlyphName;
	label: string;
	rank: { rank: number; total: number };
	/** "Southeast Asia", "Germany"; omitted for the overall rank. */
	where?: string;
}) {
	const body = (
		<>
			<StatIcon glyph={icon} />
			<div className="min-w-0">
				<p className="text-muted-foreground text-xs">{label}</p>
				<p className="font-semibold text-lg tabular-nums">
					#{formatNumberFull(rank.rank)}{" "}
					<span className="whitespace-nowrap font-normal text-muted-foreground text-xs">
						of <Num value={rank.total} />
					</span>
				</p>
				{where ? <p className="text-xs">in {where}</p> : null}
			</div>
		</>
	);
	return href ? (
		<Link
			className={`${TILE} outline-none transition-colors hover:bg-tint-strong focus-visible:ring-2 focus-visible:ring-ring`}
			href={href as Route}
			prefetch={false}
			title={`Open the ${where ?? "Global"} leaderboard`}
		>
			{body}
		</Link>
	) : (
		<div className={TILE}>{body}</div>
	);
}

export function Section({
	children,
	title,
	tone,
}: {
	title: string;
	/** The colour of every icon on the card. */
	tone: StatTone;
	children: ReactNode;
}) {
	return (
		<Card className="@container" size="sm" style={toneStyle(tone)}>
			<CardHeader>
				<CardTitle>{title}</CardTitle>
			</CardHeader>
			<CardContent className="grid @2xl:grid-cols-4 @md:grid-cols-3 grid-cols-2 gap-2">
				{children}
			</CardContent>
		</Card>
	);
}

const n = (value: number) => <Num value={value} />;
// Units go inside the JSX: a template string around <Num> printed
// "Level [object Object]" (#807).
const level = (value: number) => <>Level {n(value)}</>;
const sr = (value: number) => <Num suffix=" SR" value={value} />;
const mph = (value: number) => <Num suffix=" MPH" value={value} />;
const BOARDS = CAREER_HREF;

interface RecordRow {
	icon: StatGlyphName;
	label: string;
	show: (value: number) => ReactNode;
	value: number;
}

/**
 * Event and mode records most players never set: a row only for a record the
 * player has (0 means none), and no section when none is left.
 */
function RecordSection({
	rows,
	title,
	tone,
}: {
	rows: RecordRow[];
	title: string;
	tone: StatTone;
}) {
	const held = rows.filter(
		(row) => Number.isFinite(row.value) && row.value > 0
	);
	if (held.length === 0) {
		return null;
	}
	return (
		<Section title={title} tone={tone}>
			{held.map((row) => (
				<Stat
					icon={row.icon}
					key={row.label}
					label={row.label}
					value={row.show(row.value)}
				/>
			))}
		</Section>
	);
}

/** profiles.php Statistics tab. */
export function ProfileStats({
	deathrun,
	legends,
	missions,
	profile,
}: {
	/** Their Deathrun records (profile-deathrun.tsx), after the MvM ones. */
	deathrun?: ReactNode;
	/** The Legends section (profile-legends.tsx), after the past events. */
	legends?: ReactNode;
	/** Their MvM records (profile-missions.tsx), after the legends. */
	missions?: ReactNode;
	profile: ProfileView;
}) {
	const { stats, activity, casino, ranking } = profile;
	return (
		<div className="space-y-3">
			<Section title="General" tone="yellow">
				<Stat icon="chevrons" label="Level" value={n(stats.level)} />
				{stats.rebirths ? (
					<Stat
						icon="crown"
						label="Lifetime level"
						value={n(stats.lifetimeLevel)}
					/>
				) : null}
				<Stat
					currency="xp"
					icon="achievements"
					label="Experience"
					value={n(stats.xp)}
				/>
				<Stat
					currency="credits"
					icon="coin"
					label="Titan Credits"
					value={<Credits bare cents={stats.credits} />}
				/>
				<Stat currency="gems" icon="gem" label="Gems" value={n(stats.gems)} />
				<Stat
					icon="clock"
					label="Hours played"
					value={
						stats.hoursPlayed === null ? "Not tracked" : n(stats.hoursPlayed)
					}
				/>
				<Stat icon="skull" label="Kills" value={n(stats.kills)} />
				<Stat icon="tombstone" label="Deaths" value={n(stats.deaths)} />
				<Stat icon="sniper" label="KDR" value={stats.kdr.toFixed(3)} />
				<Stat icon="trophy" label="Rounds won" value={n(stats.roundsWon)} />
				<Stat icon="robot" label="Robot kills" value={n(stats.robotKills)} />
				<Stat
					icon="engineer"
					label="Robot assists"
					value={n(stats.robotAssists)}
				/>
				<Stat icon="tank" label="Robot deaths" value={n(stats.robotDeaths)} />
				<Stat
					icon="clipboard"
					label="Contracts completed"
					value={n(stats.contractsCompleted)}
				/>
			</Section>
			<Section title="Ranking" tone="titan">
				<RankStat
					href={BOARDS}
					icon="medal"
					label="Career"
					rank={ranking.overall}
				/>
				{ranking.region ? (
					<RankStat
						href={boardHref(BOARDS, { region: ranking.region.id })}
						icon="globe"
						label="Region"
						rank={ranking.region}
						where={ranking.region.name}
					/>
				) : null}
				{ranking.country ? (
					<RankStat
						href={
							ranking.country.code
								? boardHref(BOARDS, { country: ranking.country.code })
								: null
						}
						icon="pin"
						label="Country"
						rank={ranking.country}
						where={ranking.country.name || profile.country}
					/>
				) : null}
			</Section>
			<Section title="Activity" tone="titan">
				<Stat icon="bolt" label="Activity score" value={n(activity.score)} />
				<Stat icon="commentary" label="Posts" value={n(activity.posts)} />
				<Stat icon="chat" label="Comments" value={n(activity.comments)} />
				<Stat
					icon="heart"
					label="Likes received"
					value={n(activity.postLikes)}
				/>
				<Stat icon="heart" label="Posts liked" value={n(activity.postLiked)} />
				<Stat
					icon="heart"
					label="Comment likes received"
					value={n(activity.commentLikes)}
				/>
				<Stat
					icon="heart"
					label="Comments liked"
					value={n(activity.commentLiked)}
				/>
				<Stat
					icon="bell"
					label="Subscriptions"
					value={n(activity.subscribed)}
				/>
			</Section>
			<Section title="Forum" tone="titan">
				<Stat icon="forums" label="Threads" value={n(activity.threads)} />
				<Stat icon="chat" label="Comments" value={n(activity.forumComments)} />
				<Stat
					icon="heart"
					label="Comment likes received"
					value={n(activity.forumCommentLikes)}
				/>
				<Stat
					icon="heart"
					label="Comments liked"
					value={n(activity.forumCommentLiked)}
				/>
				<Stat
					icon="smile"
					label="Threads reacted"
					value={n(activity.threadsReacted)}
				/>
				<Stat
					icon="smile"
					label="Reactions received"
					value={n(activity.forumThreadReactions)}
				/>
				<Stat
					icon="bell"
					label="Threads subscribed"
					value={n(activity.threadsSubscribed)}
				/>
			</Section>
			<Section title="Arcade" tone="orange">
				<Stat
					icon="coinflip"
					label="Coinflip wins"
					value={n(casino.coinflipWins)}
				/>
				<Stat
					icon="coinflip"
					label="Coinflip losses"
					value={n(casino.coinflipLosses)}
				/>
				<Stat
					icon="coinflip"
					label="Coinflip win rate"
					value={`${casino.coinflipWinRate}%`}
				/>
				<Stat
					icon="moneybag"
					label="Jackpot wins"
					value={n(casino.jackpotWins)}
				/>
				<Stat icon="safe" label="Safes opened" value={n(casino.safesOpened)} />
				<Stat
					icon="ticket"
					label="Lotteries won"
					value={n(casino.lotteriesWon)}
				/>
			</Section>
			<RecordSection
				rows={[
					{
						icon: "tank",
						label: "Tour of Destruction",
						show: level,
						value: stats.events.tourOfDestruction,
					},
					{
						icon: "skull",
						label: "Killing Camp",
						show: level,
						value: stats.events.killingCamp,
					},
					{
						icon: "sun",
						label: "Summer Challenge 2017 (damage)",
						show: n,
						value: stats.events.summerChallenge,
					},
				]}
				title="Events"
				tone="blue"
			/>
			{legends}
			{missions}
			{deathrun}
			<RecordSection
				rows={[
					{
						icon: "pyro",
						label: "Season 2 rating",
						show: sr,
						value: stats.dodgeball.s2.rating,
					},
					{
						icon: "trophy",
						label: "Season 2 season high",
						show: sr,
						value: stats.dodgeball.s2.seasonHigh,
					},
					{
						icon: "gauge",
						label: "Season 2 top speed",
						show: mph,
						value: stats.dodgeball.s2.topSpeed,
					},
					{
						icon: "pyro",
						label: "Season 1 final rating",
						show: sr,
						value: stats.dodgeball.s1.rating,
					},
					{
						icon: "gauge",
						label: "Season 1 top speed",
						show: mph,
						value: stats.dodgeball.s1.topSpeed,
					},
				]}
				title="Dodgeball"
				tone="red"
			/>
		</div>
	);
}
