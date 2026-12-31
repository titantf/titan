import type { GuildContractLastWeek } from "@hype/contracts/guild-contracts";
import type { GuildWeekStanding } from "@hype/contracts/guild-week-scores";
import { WEEK_MS, weekNumber } from "@hype/contracts/guilds-week";
import type { Route } from "next";
import Link from "next/link";
import type { ReactNode } from "react";

import { Num } from "@/components/core/num";
import { PageContainer } from "@/components/site/page-header";
import { formatDayUtc } from "@/lib/format";

import { GuildBanner } from "../banner/guild-banner";
import { type GuildLinks, GuildsNav } from "../guilds-nav";
import { MedalBar } from "../hq/medal-bar";
import { ContractContributors } from "../live/picked-contracts";
import { trophyFrom } from "../live/rival-trophies";
import { guildVars, Moved, Panel } from "../parts";
import type { GuildFlag } from "../types";
import { amount, MEDAL_NAMES, ordinal } from "../words";
import { NewTrophies } from "./new-trophies";
import {
	BestMemberTile,
	ContractMedals,
	Reveal,
	RivalResult,
	ScoreNote,
} from "./results-parts";

/** The week before in one line: its place and score, or that it had none. */
function weekBefore(previous: GuildWeekStanding | null): string | null {
	if (!previous) {
		return null;
	}
	if (previous.place === null) {
		return "The week before: no points.";
	}
	return `The week before: ${ordinal(previous.place)} of ${previous.of} with ${amount(previous.score)} ${previous.score === 1 ? "point" : "points"}.`;
}

/** The week has just ended and its scores are not stored yet (#4278). */
const isCounting = ({ contracts, scores }: GuildContractLastWeek): boolean =>
	scores.week === null && contracts.length > 0;

/** The top of the recap: the place in big type, the score, the move since the week before. */
export function Placing({
	flag,
	own,
	results,
}: {
	flag: GuildFlag;
	/** The viewer is in this guild. */
	own: boolean;
	results: GuildContractLastWeek;
}) {
	const start = new Date(results.weekStart).getTime();
	const { previous, week } = results.scores;
	let big = "No score";
	let line = `${flag.name} picked no guild contracts that week.`;
	if (isCounting(results)) {
		big = "Counting";
		line = "Counting the week. The result is here in a minute.";
	} else if (week?.place) {
		big = ordinal(week.place);
	} else if (week) {
		big = "No points";
		line = "No member's run counted for the guild that week.";
	}
	const before = weekBefore(previous);
	return (
		<header
			className="rounded-3xl px-5 pb-6 text-center sm:px-8"
			style={{
				background: `color-mix(in oklch, ${flag.color} 13%, var(--card))`,
			}}
		>
			<GuildBanner
				className="mx-auto drop-shadow-md"
				flag={flag}
				label
				size="lg"
			/>
			<p className="mt-4 font-semibold text-muted-foreground text-xs uppercase tracking-wider">
				Week {weekNumber(start)} is over · {flag.name}
			</p>
			<h1 className="mt-1 font-display font-extrabold text-[clamp(3.5rem,18vw,7rem)] uppercase leading-[0.85]">
				{big}
			</h1>
			{week?.place ? (
				<p className="mt-2 flex flex-wrap items-center justify-center gap-x-2 gap-y-1 text-sm">
					<span className="text-muted-foreground">
						of {week.of} {week.of === 1 ? "guild" : "guilds"} ·{" "}
						<Num value={week.score} /> points
					</span>
					<Moved
						position={week.place}
						since="the week before"
						yesterday={previous?.place ?? null}
					/>
				</p>
			) : (
				<p className="mt-2 text-muted-foreground text-sm">{line}</p>
			)}
			<NewTrophies
				flag={flag}
				own={own}
				trophies={results.trophies.map(trophyFrom)}
			/>
			<p className="mt-3 text-muted-foreground text-xs">
				{formatDayUtc(start)} to {formatDayUtc(start + WEEK_MS - 1)} (UTC)
				{before ? ` · ${before}` : ""}
			</p>
			{week?.place ? <ScoreNote /> : null}
		</header>
	);
}

/**
 * /guilds/[tag]/results: the week that ended, for the guild's members. First
 * where the guild finished, its score against the week before and the
 * trophies the week won (looks only), then the rival, a medal per picked
 * contract and the best member, then each contract's final bar. Guild XP and
 * rewards to claim are not here: neither exists yet.
 */
export function ResultsView({
	flag,
	links,
	members,
	notice,
	results,
	viewerId,
}: {
	flag: GuildFlag;
	links: GuildLinks;
	members: number;
	/** Above the page: root reads it without being a member. */
	notice?: ReactNode;
	results: GuildContractLastWeek;
	/** The member who reads it; null for root in a guild they are not in. */
	viewerId: string | null;
}) {
	const counting = isCounting(results);
	return (
		<PageContainer className="max-w-4xl space-y-6">
			{notice}
			<GuildsNav current="results" links={links} />
			<div className="space-y-4" style={guildVars(flag.color)}>
				<Reveal step={0}>
					<Placing flag={flag} own={viewerId !== null} results={results} />
				</Reveal>

				{counting ? (
					<Reveal step={1}>
						<ContractMedals contracts={results.contracts} />
					</Reveal>
				) : (
					<Reveal className="grid gap-4 sm:grid-cols-3" step={1}>
						<RivalResult flag={flag} rival={results.rival} />
						<ContractMedals contracts={results.contracts} />
						<BestMemberTile scores={results.scores} viewerId={viewerId} />
					</Reveal>
				)}

				{results.contracts.length > 0 ? (
					<Reveal className="space-y-4" step={2}>
						{results.contracts.map((contract) => (
							<Panel
								aside={
									contract.completed
										? `Completed${contract.medal ? ` · ${MEDAL_NAMES[contract.medal]}` : ""}`
										: `Not completed${contract.medal ? ` · ${MEDAL_NAMES[contract.medal]} reached` : ""}`
								}
								key={contract.contractId}
								title={contract.name}
							>
								<div className="space-y-3">
									<MedalBar
										goal={contract.goal}
										progress={contract.progress}
										unit="points"
									/>
									<p className="text-muted-foreground text-xs tabular-nums">
										{amount(contract.progress)} of {amount(contract.goal)}{" "}
										points · {contract.qualified} met the minimum of{" "}
										{amount(contract.minimum)}
									</p>
									<ContractContributors
										contract={contract}
										members={members}
										over
									/>
								</div>
							</Panel>
						))}
					</Reveal>
				) : null}

				{links.hq ? (
					<p className="text-center">
						<Link
							className="font-medium text-sm underline-offset-4 hover:underline"
							href={links.hq as Route}
						>
							On to this week's contracts
						</Link>
					</p>
				) : null}
			</div>
		</PageContainer>
	);
}
