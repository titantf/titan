import type { GuildPickedContract } from "@hype/contracts/guild-contracts";
import type { GuildRivalResult } from "@hype/contracts/guild-rivals";
import type { GuildWeekResults } from "@hype/contracts/guild-week-scores";
import { COUNTED_MEMBERS, headToHead } from "@hype/contracts/guilds-rules";
import { cn } from "@hype/ui/lib/utils";
import type { CSSProperties, ReactNode } from "react";

import { Num } from "@/components/core/num";
import { PlayerLevel } from "@/components/player/player-level";
import { ReadFlairName } from "@/components/player/read-flair-name";
import { PlayerLink } from "@/components/social/profile-hover";
import { formatNumber } from "@/lib/format";

import { GuildBanner } from "../banner/guild-banner";
import { MedalDisc, PlayerFace, TagPlate } from "../parts";
import type { GuildFlag } from "../types";
import { MEDAL_NAMES, ordinal } from "../words";

/** A block of the recap that rises in, one after the other. Still when motion is reduced. */
export function Reveal({
	children,
	className,
	step,
}: {
	children: ReactNode;
	className?: string;
	step: number;
}) {
	return (
		<div
			className={cn(
				"motion-safe:fade-in motion-safe:slide-in-from-bottom-3 motion-safe:animate-in motion-safe:duration-500",
				className
			)}
			style={
				{
					animationDelay: `${step * 140}ms`,
					animationFillMode: "both",
				} as CSSProperties
			}
		>
			{children}
		</div>
	);
}

export function Tile({
	children,
	title,
}: {
	children: ReactNode;
	title: string;
}) {
	return (
		<section className="flex h-full flex-col rounded-2xl bg-card p-4">
			<h2 className="mb-3 font-display font-extrabold text-lg uppercase leading-none">
				{title}
			</h2>
			{children}
		</section>
	);
}

/** Why the score can be lower than the contract bars together. */
export function ScoreNote() {
	return (
		<p className="mt-1 text-muted-foreground text-xs">
			The score is the points of the best {COUNTED_MEMBERS} members. The bars
			below count everyone.
		</p>
	);
}

function RivalSide({ flag, score }: { flag: GuildFlag; score: number }) {
	return (
		<div className="flex min-w-0 flex-1 flex-col items-center gap-1.5">
			<GuildBanner className="w-12" flag={flag} size="md" />
			<TagPlate flag={flag} tag={flag.tag} />
			<span className="font-display font-extrabold text-xl tabular-nums leading-none">
				<Num value={score} />
			</span>
		</div>
	);
}

/** "Won by 200", "Lost by 50", "A draw". */
function verdictOf(ours: number, theirs: number): string {
	if (ours === theirs) {
		return "A draw";
	}
	return ours > theirs
		? `Won by ${formatNumber(ours - theirs)}`
		: `Lost by ${formatNumber(theirs - ours)}`;
}

/** Last week's rival: both banners and scores, the head-to-head bar, who won. */
export function RivalResult({
	flag,
	rival,
}: {
	flag: GuildFlag;
	rival: GuildRivalResult | null;
}) {
	if (!rival) {
		return (
			<Tile title="Rival">
				<p className="text-muted-foreground text-sm">
					No rival that week. Every guild with members gets a rival each Monday.
				</p>
			</Tile>
		);
	}
	const { ourScore, theirScore } = rival;
	const won = ourScore > theirScore;
	const draw = ourScore === theirScore;
	return (
		<Tile title="Rival">
			<div className="flex items-start gap-2">
				<RivalSide flag={flag} score={ourScore} />
				<RivalSide flag={rival.guild} score={theirScore} />
			</div>
			<div aria-hidden="true" className="mt-3 flex h-2.5 gap-1">
				<span
					className="rounded-l-[3px] bg-(--guild)"
					style={{ width: `${headToHead(ourScore, theirScore)}%` }}
				/>
				<span
					className="flex-1 rounded-r-[3px]"
					style={{ backgroundColor: rival.guild.color }}
				/>
			</div>
			<p
				className={cn(
					"mt-auto pt-3 text-center font-semibold text-sm",
					won && "text-success",
					!(won || draw) && "text-muted-foreground"
				)}
			>
				{verdictOf(ourScore, theirScore)}
				{won ? " · Rival Cup" : ""}
			</p>
		</Tile>
	);
}

/** One medal per picked contract: the highest the bar reached when the week closed. */
export function ContractMedals({
	contracts,
}: {
	contracts: readonly GuildPickedContract[];
}) {
	return (
		<Tile title="Contracts">
			{contracts.length === 0 ? (
				<p className="text-muted-foreground text-sm">
					No guild contracts were picked that week.
				</p>
			) : (
				<ul className="grid flex-1 grid-cols-3 gap-2">
					{contracts.map((contract) => (
						<li
							className="flex flex-col items-center gap-1.5 text-center"
							key={contract.contractId}
						>
							<MedalDisc
								className="h-[68px] w-12"
								medal={contract.medal ?? "bronze"}
								reached={contract.medal !== null}
								ribbon
							/>
							<span className="font-semibold text-xs leading-tight">
								{contract.name}
							</span>
							<span className="text-[11px] text-muted-foreground">
								{contract.medal ? MEDAL_NAMES[contract.medal] : "No medal"}
							</span>
						</li>
					))}
				</ul>
			)}
		</Tile>
	);
}

/** The member with the most points, and a member's own week below. */
export function BestMemberTile({
	scores,
	viewerId,
}: {
	scores: GuildWeekResults;
	/** Null for a viewer who is not in the guild: no line about them. */
	viewerId: string | null;
}) {
	const { best, you } = scores;
	return (
		<Tile title="Best member">
			{best ? (
				<div className="flex flex-1 flex-col items-center justify-center gap-2 pt-5 text-center">
					<span className="relative">
						<PlayerFace className="size-16" player={best.player} />
						<span className="absolute -right-3 -bottom-1 rounded bg-[#f2c14e] px-1 font-display font-extrabold text-[#3d2c05] text-xs uppercase leading-4">
							MVP
						</span>
					</span>
					<p className="flex items-center gap-1.5 font-semibold">
						<PlayerLink
							className="hover:underline"
							steamId={best.player.steamId}
						>
							<ReadFlairName steamId={best.player.steamId}>
								{best.player.name}
							</ReadFlairName>
						</PlayerLink>
						{best.player.userId === viewerId ? " (you)" : ""}
						<PlayerLevel marks="contributor" steamId={best.player.steamId} />
					</p>
					<p className="font-display font-extrabold text-2xl tabular-nums leading-none">
						<Num value={best.points} />
						<span className="ml-1 font-normal font-sans text-muted-foreground text-xs">
							points
						</span>
					</p>
				</div>
			) : (
				<p className="flex-1 text-muted-foreground text-sm">
					Nobody scored that week.
				</p>
			)}
			{best && viewerId ? (
				<p className="mt-3 border-t pt-3 text-center text-muted-foreground text-xs">
					{you ? (
						<>
							You: {ordinal(you.place)} with <Num value={you.points} />
							{you.counted
								? ", counted"
								: `, outside the best ${COUNTED_MEMBERS}`}
						</>
					) : (
						"You scored no points that week."
					)}
				</p>
			) : null}
		</Tile>
	);
}
