import type { GuildContractLastWeek } from "@hype/contracts/guild-contracts";
import type { GuildWeekStanding } from "@hype/contracts/guild-week-scores";
import { WEEK_MS, weekNumber } from "@hype/contracts/guilds-week";
import type { Route } from "next";
import Link from "next/link";

import { Num } from "@/components/core/num";
import { PageContainer } from "@/components/site/page-header";
import { formatDayUtc } from "@/lib/format";

import { GuildBanner } from "../banner/guild-banner";
import { type GuildLinks, GuildsNav } from "../guilds-nav";
import { MedalBar } from "../hq/medal-bar";
import { TROPHY_NAMES, TrophyArt } from "../hq/trophy-art";
import { ContractContributors } from "../live/picked-contracts";
import { trophyFrom } from "../live/rival-trophies";
import { guildVars, Moved, Panel } from "../parts";
import type { GuildFlag } from "../types";
import { amount, MEDAL_NAMES, ordinal } from "../words";
import {
	BestMemberTile,
	ContractMedals,
	Reveal,
	RivalResult,
} from "./results-parts";

/** The week before in one line: its place and score, or that it had none. */
function weekBefore(previous: GuildWeekStanding | null): string | null {
	if (!previous) {
		return null;
	}
	if (previous.place === null) {
		return "The week before: no points.";
	}
	return `The week before: ${ordinal(previous.place)} of ${previous.of} with ${amount(previous.score)} points.`;
}

/** What the week put on the shelf, standing on a plank under the place. */
function NewTrophies({ results }: { results: GuildContractLastWeek }) {
	if (results.trophies.length === 0) {
		return null;
	}
	const trophies = results.trophies.map(trophyFrom);
	return (
		<>
			<ul
				aria-label="New on your shelf"
				className="mx-auto mt-6 flex max-w-md justify-center border-foreground/20 border-b-[5px]"
			>
				{trophies.map((trophy) => (
					<li
						className="max-w-24 flex-1"
						key={trophy.id}
						title={`${TROPHY_NAMES[trophy.kind]}: ${trophy.note}`}
					>
						<TrophyArt className="mx-auto" kind={trophy.kind} />
						<span className="sr-only">
							{TROPHY_NAMES[trophy.kind]}: {trophy.note}
						</span>
					</li>
				))}
			</ul>
			<p className="mt-2 text-muted-foreground text-xs">
				{trophies.length} new on your shelf
			</p>
		</>
	);
}

/** The top of the recap: the place in big type, the score, the move since the week before. */
function Placing({
	flag,
	results,
}: {
	flag: GuildFlag;
	results: GuildContractLastWeek;
}) {
	const start = new Date(results.weekStart).getTime();
	const { previous, week } = results.scores;
	let big = "No score";
	let line = `${flag.name} picked no guild contracts that week.`;
	if (week?.place) {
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
			<NewTrophies results={results} />
			<p className="mt-3 text-muted-foreground text-xs">
				{formatDayUtc(start)} to {formatDayUtc(start + WEEK_MS - 1)} (UTC)
				{before ? ` · ${before}` : ""}
			</p>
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
	results,
	viewerId,
}: {
	flag: GuildFlag;
	links: GuildLinks;
	members: number;
	results: GuildContractLastWeek;
	viewerId: string | null;
}) {
	return (
		<PageContainer className="max-w-4xl space-y-6">
			<GuildsNav current="results" links={links} />
			<div className="space-y-4" style={guildVars(flag.color)}>
				<Reveal step={0}>
					<Placing flag={flag} results={results} />
				</Reveal>

				<Reveal className="grid gap-4 sm:grid-cols-3" step={1}>
					<RivalResult flag={flag} rival={results.rival} />
					<ContractMedals contracts={results.contracts} />
					<BestMemberTile scores={results.scores} viewerId={viewerId} />
				</Reveal>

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
									<ContractContributors contract={contract} members={members} />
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
