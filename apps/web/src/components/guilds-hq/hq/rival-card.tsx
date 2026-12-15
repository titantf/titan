import { headToHead } from "@hype/contracts/guilds-rules";
import { formatLeft } from "@hype/contracts/guilds-week";
import { cn } from "@hype/ui/lib/utils";
import { Num } from "@/components/core/num";
import { formatNumber } from "@/lib/format";
import { GuildBanner } from "../banner/guild-banner";
import { Panel, TagPlate } from "../parts";
import type { GuildFlag, Rival } from "../types";
import { leadLine } from "../words";
import { TrophyArt } from "./trophy-art";

function Side({
	flag,
	score,
	you = false,
}: {
	flag: GuildFlag;
	score: number;
	you?: boolean;
}) {
	return (
		<div className="flex min-w-0 flex-1 flex-col items-center gap-2 text-center">
			<GuildBanner flag={flag} label size="md" />
			<div className="min-w-0 max-w-full">
				<p className="flex items-center justify-center gap-1.5">
					<TagPlate tag={flag.tag} />
					{you ? (
						<span className="text-muted-foreground text-xs">you</span>
					) : null}
				</p>
				<p className="mt-1 truncate font-medium text-sm">{flag.name}</p>
			</div>
			<p className="font-display font-extrabold text-2xl tabular-nums leading-none">
				<Num value={score} />
			</p>
		</div>
	);
}

/** One number of the match as two bars meeting in the middle. */
function MatchRow({
	label,
	ours,
	rivalColor,
	theirs,
}: {
	label: string;
	ours: number;
	rivalColor: string;
	theirs: number;
}) {
	return (
		<div className="grid grid-cols-[2.75rem_minmax(0,1fr)_2.75rem] items-center gap-2 text-xs tabular-nums">
			<span className="text-right font-semibold">
				<Num value={ours} />
			</span>
			<span className="flex h-1.5 gap-0.5" title={label}>
				<span
					className="rounded-l-[2px] bg-(--guild)"
					style={{ width: `${headToHead(ours, theirs)}%` }}
				/>
				<span
					className="flex-1 rounded-r-[2px]"
					style={{ backgroundColor: rivalColor }}
				/>
			</span>
			<span className="font-semibold">
				<Num value={theirs} />
			</span>
			<span className="col-span-3 -mt-1 text-center text-[11px] text-muted-foreground">
				{label}
			</span>
		</div>
	);
}

/**
 * The rival of the week: two banners, one head-to-head bar, the cup the
 * winner takes, and the two numbers the match was made on.
 */
export function RivalCard({
	className,
	flag,
	nowMs,
	rival,
	weekEndsAt,
}: {
	className?: string;
	flag: GuildFlag;
	nowMs: number;
	rival: Rival | null;
	weekEndsAt: string;
}) {
	if (!rival) {
		return (
			<Panel className={className} id="rival" title="Rival of the week">
				<div className="flex items-center gap-4">
					<span className="flex h-16 w-11 shrink-0 items-center justify-center rounded-md border border-dashed font-display font-extrabold text-2xl text-muted-foreground">
						?
					</span>
					<p className="text-muted-foreground text-sm">
						Your first rival arrives on Monday, picked from guilds of your
						strength.
					</p>
				</div>
			</Panel>
		);
	}
	const share = headToHead(rival.ourScore, rival.theirScore);
	const ahead = rival.ourScore >= rival.theirScore;
	const left = new Date(weekEndsAt).getTime() - nowMs;
	return (
		<Panel
			aside={`${formatLeft(left)} left`}
			className={className}
			id="rival"
			title="Rival of the week"
		>
			<div className="flex items-start gap-2">
				<Side flag={flag} score={rival.ourScore} you />
				<span className="mt-7 font-display font-extrabold text-muted-foreground text-xl">
					VS
				</span>
				<Side flag={rival.guild} score={rival.theirScore} />
			</div>
			<div
				aria-label={`Head to head: ${formatNumber(rival.ourScore)} to ${formatNumber(rival.theirScore)}`}
				className="mt-4 flex h-3.5 gap-1"
				role="img"
			>
				<span
					className="rounded-l-[4px] bg-(--guild) transition-[width] duration-500 motion-reduce:transition-none"
					style={{ width: `${share}%` }}
				/>
				<span
					className="flex-1 rounded-r-[4px]"
					style={{ backgroundColor: rival.guild.color }}
				/>
			</div>
			<p
				className={cn(
					"mt-2 text-center font-semibold text-sm",
					ahead ? "text-success" : "text-destructive"
				)}
			>
				{leadLine(rival.ourScore, rival.theirScore)}
			</p>
			<div className="mt-4 flex items-center gap-3 rounded-xl bg-tint p-3">
				<TrophyArt className="h-11 w-9" kind="rival-cup" />
				<p className="text-sm">
					<span className="font-semibold">The winner takes the Rival Cup</span>
					<span className="block text-muted-foreground text-xs">
						and <Num value={rival.prizeGuildXp} /> guild XP
					</span>
				</p>
			</div>
			<div className="mt-4 space-y-2.5 border-t pt-4">
				<p className="text-center text-muted-foreground text-xs">
					Why this rival: you are close on both
				</p>
				<MatchRow
					label="Average score, last 4 weeks"
					ours={rival.matchedOn.ourAverage}
					rivalColor={rival.guild.color}
					theirs={rival.matchedOn.theirAverage}
				/>
				<MatchRow
					label="Members who played last week"
					ours={rival.matchedOn.ourActive}
					rivalColor={rival.guild.color}
					theirs={rival.matchedOn.theirActive}
				/>
			</div>
		</Panel>
	);
}
