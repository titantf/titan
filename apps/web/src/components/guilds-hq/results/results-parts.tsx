import { guildLevel, headToHead, UNLOCKS } from "@hype/contracts/guilds-rules";
import { cn } from "@hype/ui/lib/utils";
import type { CSSProperties, ReactNode } from "react";
import { LevelNum, Num } from "@/components/core/num";
import { formatNumber, formatNumberFull } from "@/lib/format";
import { GuildBanner } from "../banner/guild-banner";
import { UnlockArt } from "../hq/level-card";
import { MedalDisc, PlayerFace, TagPlate } from "../parts";
import type { GuildFlag, WeekResults } from "../types";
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
		<section className="flex h-full flex-col rounded-2xl border bg-card p-4">
			<h2 className="mb-3 font-display font-extrabold text-lg uppercase leading-none">
				{title}
			</h2>
			{children}
		</section>
	);
}

function RivalSide({ flag, score }: { flag: GuildFlag; score: number }) {
	return (
		<div className="flex min-w-0 flex-1 flex-col items-center gap-1.5">
			<GuildBanner className="w-12" flag={flag} size="md" />
			<TagPlate tag={flag.tag} />
			<span className="font-display font-extrabold text-xl tabular-nums leading-none">
				<Num value={score} />
			</span>
		</div>
	);
}

export function RivalResult({ results }: { results: WeekResults }) {
	const { rival } = results;
	if (!rival) {
		return (
			<Tile title="Rival">
				<p className="text-muted-foreground text-sm">
					No rival last week. One arrives every Monday.
				</p>
			</Tile>
		);
	}
	const won = rival.ourScore > rival.theirScore;
	const level = rival.ourScore === rival.theirScore;
	let verdict = `Lost by ${formatNumber(rival.theirScore - rival.ourScore)}`;
	if (level) {
		verdict = "A draw";
	} else if (won) {
		verdict = `Won by ${formatNumber(rival.ourScore - rival.theirScore)}`;
	}
	return (
		<Tile title="Rival">
			<div className="flex items-start gap-2">
				<RivalSide flag={results.guild} score={rival.ourScore} />
				<RivalSide flag={rival.guild} score={rival.theirScore} />
			</div>
			<div aria-hidden="true" className="mt-3 flex h-2.5 gap-1">
				<span
					className="rounded-l-[3px] bg-(--guild)"
					style={{ width: `${headToHead(rival.ourScore, rival.theirScore)}%` }}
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
					!(won || level) && "text-muted-foreground"
				)}
			>
				{verdict}
			</p>
		</Tile>
	);
}

export function ContractMedals({ results }: { results: WeekResults }) {
	return (
		<Tile title="Contracts">
			<ul className="grid flex-1 grid-cols-3 gap-2">
				{results.rewards.map((line) => (
					<li
						className="flex flex-col items-center gap-1.5 text-center"
						key={line.id}
					>
						<MedalDisc
							className="h-[68px] w-12"
							medal={line.medal ?? "bronze"}
							reached={line.medal !== null}
							ribbon
						/>
						<span className="font-semibold text-xs leading-tight">
							{line.title}
						</span>
						<span className="text-[11px] text-muted-foreground">
							{line.medal ? MEDAL_NAMES[line.medal] : "No medal"}
						</span>
					</li>
				))}
			</ul>
		</Tile>
	);
}

export function MvpTile({ results }: { results: WeekResults }) {
	const { mvp, you } = results;
	return (
		<Tile title="MVP">
			<div className="flex flex-1 flex-col items-center justify-center gap-2 text-center">
				<span className="relative">
					<PlayerFace className="size-16" player={mvp.player} />
					<span className="absolute -right-3 -bottom-1 rounded bg-[#f2c14e] px-1 font-display font-extrabold text-[#3d2c05] text-xs uppercase leading-4">
						MVP
					</span>
				</span>
				<p className="font-semibold">
					{mvp.player.name}
					{mvp.isViewer ? " (you)" : ""}
				</p>
				<p className="font-display font-extrabold text-2xl tabular-nums leading-none">
					<Num value={mvp.points} />
				</p>
			</div>
			<p className="mt-3 border-t pt-3 text-center text-muted-foreground text-xs">
				You: {ordinal(you.placeInGuild)} with <Num value={you.points} />
				{you.counted ? ", counted" : ", outside the best 15"}
			</p>
		</Tile>
	);
}

/** The guild's own reward: XP into the level bar, and the look it unlocked. */
export function GuildXpGain({ results }: { results: WeekResults }) {
	const before = guildLevel(results.guildXp.xpBefore);
	const after = guildLevel(results.guildXp.xpAfter);
	const levelled = after.level > before.level;
	const unlocks = UNLOCKS.filter(
		(u) => u.level > before.level && u.level <= after.level
	);
	return (
		<section className="rounded-2xl border bg-card p-4 sm:p-5">
			<div className="flex flex-wrap items-center gap-x-6 gap-y-4">
				<div>
					<h2 className="font-display font-extrabold text-lg uppercase leading-none">
						For the guild
					</h2>
					<p className="mt-2 font-display font-extrabold text-4xl tabular-nums leading-none">
						+<Num value={results.guildXp.gained} />
						<span className="ml-1.5 font-normal font-sans text-muted-foreground text-sm">
							guild XP
						</span>
					</p>
				</div>
				<div className="min-w-48 flex-1">
					<div className="mb-1.5 flex items-baseline justify-between font-semibold text-sm">
						<span>
							Level <LevelNum value={after.level} />
							{levelled ? (
								<span className="ml-2 rounded bg-success/15 px-1.5 py-0.5 text-success text-xs">
									Level up
								</span>
							) : null}
						</span>
						<span className="font-normal text-muted-foreground text-xs tabular-nums">
							<Num value={after.into} /> / <Num value={after.need} />
						</span>
					</div>
					<div
						aria-label={`Level ${formatNumberFull(after.level)}: ${formatNumber(after.into)} of ${formatNumber(after.need)} guild XP`}
						className="h-3 overflow-hidden rounded-[4px] bg-tint-strong"
						role="img"
					>
						<div
							className="h-full rounded-[4px] bg-(--guild)"
							style={{
								width: `${after.need > 0 ? Math.max(3, (after.into / after.need) * 100) : 100}%`,
							}}
						/>
					</div>
				</div>
				{unlocks.map((unlock) => (
					<div
						className="flex items-center gap-3 rounded-xl bg-tint p-3"
						key={unlock.level}
					>
						<UnlockArt flag={results.guild} unlock={unlock} />
						<p className="text-sm">
							<span className="block text-muted-foreground text-xs">
								Unlocked
							</span>
							<span className="font-semibold">{unlock.label}</span>
						</p>
					</div>
				))}
			</div>
		</section>
	);
}
