"use client";

/**
 * Robot raids on /arcade/farm/guilds: the raid on the row of the player's own
 * guild, the reward of raids they helped to hold, and the guilds of the week.
 * The fight itself is on /arcade/farm/defence.
 */
import type {
	FarmRaids,
	RaidGuildRow,
	RaidRow,
} from "@hype/contracts/farm-raid";
import { RAID } from "@hype/contracts/farm-raid-rules";
import { Button, buttonVariants } from "@hype/ui/components/button";
import { Progress } from "@hype/ui/components/progress";
import {
	Table,
	TableBody,
	TableCell,
	TableHead,
	TableHeader,
	TableRow,
} from "@hype/ui/components/table";
import { cn } from "@hype/ui/lib/utils";
import Link from "next/link";

import { ResetClock } from "@/components/core/reset-clock";
import { countLabel, formatCredits, formatNumber } from "@/lib/format";

import { useCollectRaidReward } from "./use-farm-raids";

const usd = (cents: number) => formatCredits(cents, { unit: true });
const reward = `${usd(RAID.rewardCents)} and ${countLabel(RAID.rewardSeeds, "seed")}`;

/** How far a row is, for its heading on the map and for its own panel. */
export const raidLine = ({ goal, held, waves }: RaidRow): string =>
	held
		? `Raid beaten: ${formatNumber(waves)} waves held`
		: `Raid today: ${formatNumber(waves)} of ${formatNumber(goal)} waves held`;

/** The reward of raids the player helped to hold. */
function RaidReward({ raids }: { raids: FarmRaids }) {
	const collect = useCollectRaidReward();
	const { cents, payCents, seeds } = raids.reward;
	if (cents === 0 && seeds === 0) {
		return null;
	}
	return (
		<section className="flex flex-wrap items-center justify-between gap-4 rounded-lg bg-tint p-4">
			<div className="min-w-0 max-w-prose space-y-1">
				<h2 className="font-semibold text-lg">You beat the robots</h2>
				<p className="text-muted-foreground">
					{[
						cents > 0 ? usd(cents) : null,
						seeds > 0 ? countLabel(seeds, "seed") : null,
					]
						.filter(Boolean)
						.join(" and ")}{" "}
					for defending your guild's row.
					{payCents < cents
						? ` This week's farm limit lets you collect ${usd(payCents)} of it now. The rest waits for you.`
						: null}
				</p>
			</div>
			<Button
				busy={collect.isPending}
				className="max-md:min-h-11"
				disabled={payCents === 0 && seeds === 0}
				onClick={() => collect.mutate()}
				size="lg"
			>
				Collect
			</Button>
		</section>
	);
}

/** What the player gets for this raid, or why they cannot defend the row. */
function RaidPart({ me }: { me: NonNullable<FarmRaids["me"]> }) {
	if (!me.canDefend) {
		return "You defended another row today. You can defend this one tomorrow.";
	}
	if (me.waves >= RAID.minWaves) {
		return "You helped to hold it, so your reward is earned.";
	}
	return (
		<>
			Hold {RAID.minWaves} waves in one run before <ResetClock /> and you get{" "}
			{reward} too.
		</>
	);
}

/** Today's raid on the row of the player's guild. */
function MyRaid({
	me,
	raid,
}: {
	me: NonNullable<FarmRaids["me"]>;
	raid: RaidRow;
}) {
	return (
		<section
			aria-labelledby="my-raid-title"
			className="space-y-3 rounded-lg bg-tint p-4"
		>
			<div className="flex flex-wrap items-center justify-between gap-4">
				<div className="min-w-0 max-w-prose space-y-1">
					<h2 className="font-semibold text-lg" id="my-raid-title">
						{raid.held
							? `Row ${raid.row} is safe today`
							: `Robots attack row ${raid.row}`}
					</h2>
					<p className="text-muted-foreground">
						{raid.held ? (
							<RaidPart me={me} />
						) : (
							<>
								Hold {raid.goal} waves together before <ResetClock />. Everyone
								who holds {RAID.minWaves} or more in one run gets {reward}. If
								the row falls, its crops lose {RAID.damagePercent}% of their
								growth.
								{me.canDefend ? null : (
									<>
										{" "}
										<RaidPart me={me} />
									</>
								)}
							</>
						)}
					</p>
				</div>
				{me.canDefend ? (
					<Link
						className={buttonVariants({
							className: "max-md:min-h-11",
							size: "lg",
						})}
						href="/arcade/farm/defence"
					>
						Defend your row
					</Link>
				) : null}
			</div>
			<div className="space-y-1.5">
				<Progress
					aria-label={`Waves held on row ${raid.row}`}
					value={Math.min(100, (raid.waves / raid.goal) * 100)}
				/>
				<p className="text-muted-foreground text-sm tabular-nums">
					{formatNumber(raid.waves)} of {formatNumber(raid.goal)} waves held.
					{me.waves > 0
						? ` Your best run today: ${countLabel(me.waves, "wave")}.`
						: null}
				</p>
			</div>
		</section>
	);
}

export function MyRaids({ raids }: { raids: FarmRaids }) {
	const { me, rows } = raids;
	const raid = me && rows.find(({ row }) => row === me.row);
	return (
		<>
			<RaidReward raids={raids} />
			{me && raid ? <MyRaid me={me} raid={raid} /> : null}
		</>
	);
}

function GuildRow({ mine, row }: { mine: boolean; row: RaidGuildRow }) {
	const { defenders, guild, rank, waves } = row;
	return (
		<TableRow className={cn(mine && "[&>td]:bg-brand/15")}>
			<TableCell className="w-10 text-right text-muted-foreground tabular-nums">
				{rank}
			</TableCell>
			<TableCell className="w-full max-w-0">
				<Link
					className="block truncate font-semibold underline-offset-4 hover:underline"
					href={`/guilds/${encodeURIComponent(guild.tag)}`}
					prefetch={false}
				>
					{guild.name}
				</Link>
			</TableCell>
			<TableCell className="w-24 text-right tabular-nums">
				{formatNumber(defenders)}
			</TableCell>
			<TableCell className="w-20 text-right font-display font-extrabold text-base tabular-nums">
				{formatNumber(waves)}
			</TableCell>
		</TableRow>
	);
}

/** How raids work, and the guilds that held the most waves this week. */
export function RaidWeek({ raids }: { raids: FarmRaids }) {
	const { last, mine, rows } = raids.week;
	const isMine = ({ guild }: RaidGuildRow) => guild.id === mine?.guild.id;
	return (
		<section aria-labelledby="raid-week-title" className="space-y-3">
			<div className="max-w-prose space-y-1">
				<h2
					className="font-display font-extrabold text-2xl uppercase leading-none"
					id="raid-week-title"
				>
					Best defenders this week
				</h2>
				<p className="text-muted-foreground text-sm">
					Robots attack every row with guild land once a day. Each player's best
					run of the day counts for their guild. The week ends{" "}
					<ResetClock weekday={1} />.
					{last
						? ` Last week's best: ${last.guild.name}, with ${countLabel(last.waves, "wave")}.`
						: null}
				</p>
			</div>
			{rows.length > 0 ? (
				<Table>
					<caption className="sr-only">
						Guilds by waves held in raids this week
					</caption>
					<TableHeader>
						<TableRow>
							<TableHead className="text-right">#</TableHead>
							<TableHead>Guild</TableHead>
							<TableHead className="text-right">Defenders</TableHead>
							<TableHead className="text-right">Waves</TableHead>
						</TableRow>
					</TableHeader>
					<TableBody>
						{rows.map((row) => (
							<GuildRow key={row.guild.id} mine={isMine(row)} row={row} />
						))}
						{mine && !rows.some(isMine) ? <GuildRow mine row={mine} /> : null}
					</TableBody>
				</Table>
			) : (
				<p className="rounded-xl bg-tint px-4 py-8 text-center text-muted-foreground text-sm">
					No guild has held a wave this week yet.
				</p>
			)}
		</section>
	);
}
