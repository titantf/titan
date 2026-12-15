import {
	Card,
	CardContent,
	CardHeader,
	CardTitle,
} from "@hype/ui/components/card";
import type { Route } from "next";
import Link from "next/link";
import type { ReactNode } from "react";
import { CreditsIcon } from "@/components/core/currency-icon";
import { Credits, Num } from "@/components/core/num";
import { boardHref } from "@/components/stats/board-scope";
import { formatNumberFull } from "@/lib/format";

import type { ProfileView } from "./types";

const TILE = "rounded-md bg-tint px-3 py-2";

function Stat({ label, value }: { label: string; value: ReactNode }) {
	return (
		<div className={TILE}>
			<p className="text-muted-foreground text-xs">{label}</p>
			<p className="font-semibold text-lg tabular-nums">{value}</p>
		</div>
	);
}

/**
 * A rank ("#12 of 4,120, in Southeast Asia") that opens the board it is a
 * rank on. Ranks count the players with at least as much XP.
 */
function RankStat({
	href,
	label,
	rank,
	where,
}: {
	href: string | null;
	label: string;
	rank: { rank: number; total: number };
	/** "Southeast Asia", "Germany"; omitted for the overall rank. */
	where?: string;
}) {
	const body = (
		<>
			<p className="text-muted-foreground text-xs">{label}</p>
			<p className="font-semibold text-lg tabular-nums">
				#{formatNumberFull(rank.rank)}{" "}
				<span className="font-normal text-muted-foreground text-xs">
					of <Num value={rank.total} />
				</span>
			</p>
			{where ? <p className="truncate text-xs">in {where}</p> : null}
		</>
	);
	return href ? (
		<Link
			className={`${TILE} block outline-none transition-colors hover:bg-tint-strong focus-visible:ring-2 focus-visible:ring-ring`}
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

function Section({ title, children }: { title: string; children: ReactNode }) {
	return (
		<Card size="sm">
			<CardHeader>
				<CardTitle>{title}</CardTitle>
			</CardHeader>
			<CardContent className="grid grid-cols-2 gap-2 sm:grid-cols-4">
				{children}
			</CardContent>
		</Card>
	);
}

const n = (value: number) => <Num value={value} />;
const BOARDS = "/leaderboards";

/** profiles.php Statistics tab. */
export function ProfileStats({ profile }: { profile: ProfileView }) {
	const { stats, activity, casino, ranking } = profile;
	return (
		<div className="space-y-3">
			<Section title="General">
				<Stat label="Level" value={n(stats.level)} />
				<Stat label="Experience" value={n(stats.xp)} />
				<Stat
					label="Titan Credits"
					value={
						<span className="inline-flex items-center gap-1.5">
							<CreditsIcon className="size-4.5" />
							<Credits cents={stats.credits} />
						</span>
					}
				/>
				<Stat label="Gems" value={n(stats.gems)} />
				<Stat
					label="Hours played"
					value={
						stats.hoursPlayed === null ? "Not tracked" : n(stats.hoursPlayed)
					}
				/>
				<Stat label="Kills" value={n(stats.kills)} />
				<Stat label="Deaths" value={n(stats.deaths)} />
				<Stat label="KDR" value={stats.kdr.toFixed(3)} />
				<Stat label="Rounds won" value={n(stats.roundsWon)} />
				<Stat label="Robot kills" value={n(stats.robotKills)} />
				<Stat label="Robot assists" value={n(stats.robotAssists)} />
				<Stat label="Robot deaths" value={n(stats.robotDeaths)} />
				<Stat label="Quests completed" value={n(stats.questsCompleted)} />
			</Section>
			<Section title="Ranking">
				<RankStat href={BOARDS} label="Overall" rank={ranking.overall} />
				{ranking.region ? (
					<RankStat
						href={boardHref(BOARDS, { region: ranking.region.id })}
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
						label="Country"
						rank={ranking.country}
						where={ranking.country.name || profile.country}
					/>
				) : null}
			</Section>
			<Section title="Activity">
				<Stat label="Activity score" value={n(activity.score)} />
				<Stat label="Posts" value={n(activity.posts)} />
				<Stat label="Comments" value={n(activity.comments)} />
				<Stat label="Likes received" value={n(activity.postLikes)} />
				<Stat label="Posts liked" value={n(activity.postLiked)} />
				<Stat label="Comment likes received" value={n(activity.commentLikes)} />
				<Stat label="Comments liked" value={n(activity.commentLiked)} />
				<Stat label="Subscriptions" value={n(activity.subscribed)} />
			</Section>
			<Section title="Forum">
				<Stat label="Threads" value={n(activity.threads)} />
				<Stat label="Comments" value={n(activity.forumComments)} />
				<Stat
					label="Comment likes received"
					value={n(activity.forumCommentLikes)}
				/>
				<Stat label="Comments liked" value={n(activity.forumCommentLiked)} />
				<Stat label="Threads reacted" value={n(activity.threadsReacted)} />
				<Stat
					label="Reactions received"
					value={n(activity.forumThreadReactions)}
				/>
				<Stat
					label="Threads subscribed"
					value={n(activity.threadsSubscribed)}
				/>
			</Section>
			<Section title="Arcade">
				<Stat label="Coinflip wins" value={n(casino.coinflipWins)} />
				<Stat label="Coinflip losses" value={n(casino.coinflipLosses)} />
				<Stat label="Coinflip win rate" value={`${casino.coinflipWinRate}%`} />
				<Stat label="Jackpot wins" value={n(casino.jackpotWins)} />
				<Stat label="Safes opened" value={n(casino.safesOpened)} />
				<Stat label="Lotteries won" value={n(casino.lotteriesWon)} />
			</Section>
			<Section title="Events">
				<Stat
					label="Tour of Destruction"
					value={`Level ${n(stats.events.tourOfDestruction)}`}
				/>
				<Stat
					label="Killing Camp"
					value={`Level ${n(stats.events.killingCamp)}`}
				/>
				<Stat
					label="Summer Challenge 2017 (damage)"
					value={n(stats.events.summerChallenge)}
				/>
			</Section>
			<Section title="Dodgeball">
				<Stat
					label="Season 2 rating"
					value={`${n(stats.dodgeball.s2.rating)} SR`}
				/>
				<Stat
					label="Season 2 season high"
					value={`${n(stats.dodgeball.s2.seasonHigh)} SR`}
				/>
				<Stat
					label="Season 2 top speed"
					value={`${n(stats.dodgeball.s2.topSpeed)} MPH`}
				/>
				<Stat
					label="Season 1 final rating"
					value={`${n(stats.dodgeball.s1.rating)} SR`}
				/>
				<Stat
					label="Season 1 top speed"
					value={`${n(stats.dodgeball.s1.topSpeed)} MPH`}
				/>
			</Section>
		</div>
	);
}
