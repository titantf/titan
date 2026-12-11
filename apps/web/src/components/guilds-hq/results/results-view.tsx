"use client";

import { Button } from "@hype/ui/components/button";
import { cn } from "@hype/ui/lib/utils";
import { CheckIcon } from "lucide-react";
import type { Route } from "next";
import Link from "next/link";

import { CurrencyIcon } from "@/components/core/currency-icon";
import { PageContainer } from "@/components/site/page-header";
import { formatCredits, formatNumber } from "@/lib/format";

import { GuildBanner } from "../banner/guild-banner";
import type { GuildLinks } from "../guilds-nav";
import { GuildsNav } from "../guilds-nav";
import { TROPHY_NAMES, TrophyArt } from "../hq/trophy-art";
import { guildVars, MedalDisc, Moved } from "../parts";
import type { RewardLine, WeekResults } from "../types";
import { amount, ordinal } from "../words";
import {
	ContractMedals,
	GuildXpGain,
	MvpTile,
	Reveal,
	RivalResult,
} from "./results-parts";

function Line({ line }: { line: RewardLine }) {
	const paid = line.earned && line.medal !== null;
	return (
		<li className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2.5">
			<MedalDisc
				className="size-6"
				medal={line.medal ?? "bronze"}
				reached={line.medal !== null}
			/>
			<div className="min-w-0 flex-1">
				<p className="text-sm font-semibold">{line.title}</p>
				<p className="text-muted-foreground text-xs">
					{line.earned
						? `You added ${amount(line.mine)} ${line.unit}`
						: `You added ${amount(line.mine)} of the ${amount(line.minimum)} needed`}
				</p>
			</div>
			{paid ? (
				<p className="flex items-center gap-3 text-sm font-semibold tabular-nums">
					<span className="inline-flex items-center gap-1.5">
						<CurrencyIcon className="size-4" currency="credits" />
						{formatCredits(line.credits)}
					</span>
					<span className="inline-flex items-center gap-1.5">
						<CurrencyIcon className="size-4" currency="battlepass-xp" />
						{formatNumber(line.battlepassXp)}
					</span>
				</p>
			) : (
				<p className="text-muted-foreground text-sm">
					{line.medal ? "Under the minimum" : "No medal"}
				</p>
			)}
		</li>
	);
}

/**
 * The recap a member sees once when the week has ended: where the guild
 * finished, what it won, how the rival match and the contracts went, who
 * the MVP was, and the member's own rewards to claim.
 */
export function ResultsView({
	claiming,
	links,
	onClaim,
	results,
}: {
	claiming: boolean;
	links: GuildLinks;
	onClaim: () => void;
	results: WeekResults;
}) {
	const { guild, placement } = results;
	const paid = results.rewards.filter((l) => l.earned && l.medal !== null);
	const credits = paid.reduce((sum, l) => sum + l.credits, 0);
	const xp = paid.reduce((sum, l) => sum + l.battlepassXp, 0);
	return (
		<PageContainer className="max-w-4xl space-y-6">
			<GuildsNav current="results" links={links} />
			<div className="space-y-4" style={guildVars(guild.color)}>
				<Reveal step={0}>
					<header
						className="rounded-3xl border px-5 pb-6 text-center sm:px-8"
						style={{
							background: `color-mix(in oklch, ${guild.color} 13%, var(--card))`,
						}}
					>
						<GuildBanner
							className="mx-auto -mt-px drop-shadow-md"
							flag={guild}
							label
							size="lg"
						/>
						<p className="text-muted-foreground mt-4 text-xs font-semibold tracking-wider uppercase">
							Week {results.week.number} is over · {guild.name}
						</p>
						<h1 className="font-display mt-1 text-[clamp(4rem,22vw,7rem)] leading-[0.85] font-extrabold uppercase">
							{ordinal(placement.position)}
						</h1>
						<p className="mt-2 flex items-center justify-center gap-2 text-sm">
							<span className="text-muted-foreground">
								of {placement.of} guilds · {formatNumber(results.score)} points
							</span>
							<Moved
								position={placement.position}
								since="the week before"
								yesterday={placement.lastWeek}
							/>
						</p>
						{results.trophies.length > 0 ? (
							<ul
								aria-label="New on your shelf"
								className="border-foreground/20 mx-auto mt-6 flex max-w-md justify-center border-b-[5px]"
							>
								{results.trophies.map((trophy) => (
									<li
										className="flex-1"
										key={trophy.id}
										title={TROPHY_NAMES[trophy.kind]}
									>
										<TrophyArt className="mx-auto" kind={trophy.kind} />
										<span className="sr-only">
											{TROPHY_NAMES[trophy.kind]}: {trophy.note}
										</span>
									</li>
								))}
							</ul>
						) : null}
						{results.trophies.length > 0 ? (
							<p className="text-muted-foreground mt-2 text-xs">
								{results.trophies.length} new on your shelf
							</p>
						) : null}
					</header>
				</Reveal>

				<Reveal className="grid gap-4 sm:grid-cols-3" step={1}>
					<RivalResult results={results} />
					<ContractMedals results={results} />
					<MvpTile results={results} />
				</Reveal>

				<Reveal step={2}>
					<GuildXpGain results={results} />
				</Reveal>

				<Reveal step={3}>
					<section className="bg-card ring-success/50 rounded-2xl border p-4 ring-2 sm:p-5">
						<h2 className="font-display text-xl leading-none font-extrabold uppercase">
							Your rewards
						</h2>
						<ul className="mt-2 divide-y">
							{results.rewards.map((line) => (
								<Line key={line.id} line={line} />
							))}
						</ul>
						<div className="mt-2 flex flex-wrap items-center justify-between gap-x-6 gap-y-3 border-t pt-4">
							<p className="font-display flex items-center gap-4 text-3xl leading-none font-extrabold tabular-nums">
								<span className="inline-flex items-center gap-2">
									<CurrencyIcon className="size-6" currency="credits" />
									{formatCredits(credits)}
								</span>
								<span className="inline-flex items-center gap-2">
									<CurrencyIcon className="size-6" currency="battlepass-xp" />
									{formatNumber(xp)}
									<span className="text-muted-foreground font-sans text-sm font-normal normal-case">
										XP
									</span>
								</span>
							</p>
							{results.claimed ? (
								<p className="text-success inline-flex items-center gap-1.5 text-sm font-semibold">
									<CheckIcon aria-hidden="true" className="size-4" />
									Claimed: added to your credits and battle pass
								</p>
							) : (
								<Button
									className={cn("min-w-40", credits + xp === 0 && "hidden")}
									disabled={claiming}
									onClick={onClaim}
									size="lg"
								>
									{claiming ? "Claiming…" : "Claim rewards"}
								</Button>
							)}
						</div>
						{results.claimed ? null : (
							<p className="text-muted-foreground mt-3 text-xs">
								Not claimed in 7 days? They are paid to you anyway.
							</p>
						)}
					</section>
				</Reveal>

				{links.hq ? (
					<p className="text-center">
						<Link
							className="text-sm font-medium underline-offset-4 hover:underline"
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
