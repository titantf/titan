// The Legends section of the profile's Statistics tab (#870): what a player
// put into the Return of the Legends hunt, from the permanent contribution
// ledger (`GET /api/legends/stats/players/:steamId`). Styled like the past
// event records above it. Nothing renders for a player who never hit a
// legend, or whose profile is private to the viewer (the API sends no stats).
import {
	LEGEND_BADGE_TIERS,
	type LegendBadge,
} from "@hype/contracts/legends-badges";
import type {
	LegendPlayerStats,
	LegendPlayerStatsBody,
} from "@hype/contracts/legends-stats";
import {
	Card,
	CardContent,
	CardHeader,
	CardTitle,
} from "@hype/ui/components/card";
import { MedalIcon } from "lucide-react";
import { Credits, Num } from "@/components/core/num";
import { ViewerDate } from "@/components/core/viewer-date";
import { Section, Stat } from "@/components/social/profile-stats";
import { classGlyph } from "@/components/stats/stat-icon";
import { formatNumberFull } from "@/lib/format";

import { LegendsDamageChart } from "./legends-damage-chart";

type Legend = LegendPlayerStatsBody["legends"][number];

/** Legends they helped bring down (a beaten legend with their damage on it). */
export function legendDefeats(legends: readonly Legend[]): Legend[] {
	return legends.filter((l) => l.beaten && l.damage > 0);
}

/** The legend they hit hardest, or null. */
export function favouriteLegend(legends: readonly Legend[]): Legend | null {
	let best: Legend | null = null;
	for (const l of legends) {
		if (l.damage > 0 && (best === null || l.damage > best.damage)) {
			best = l;
		}
	}
	return best;
}

/** True when the stats hold any contribution worth a section. */
export function hasLegendStats(
	data: LegendPlayerStats | null | undefined
): data is LegendPlayerStats & { stats: LegendPlayerStatsBody } {
	return Boolean(
		data?.stats &&
			data.stats.totals.damage > 0 &&
			data.stats.legends.some((l) => l.damage > 0)
	);
}

const n = (value: number) => <Num value={value} />;

const TIER_TONE = [
	"text-orange-700 dark:text-orange-400",
	"text-zinc-500 dark:text-zinc-300",
	"text-amber-500 dark:text-amber-400",
] as const;

/** A legend badge: the legend's medal in its tier's metal. */
function BadgeChip({ badge }: { badge: LegendBadge }) {
	const tier = LEGEND_BADGE_TIERS[badge.tier] ?? LEGEND_BADGE_TIERS[0];
	const place = badge.bestRank ? `, best place #${badge.bestRank}` : "";
	return (
		<li
			className="flex items-center gap-2 rounded-md bg-tint px-3 py-2"
			title={`${badge.name}, ${tier}: ${badge.defeats} ${badge.defeats === 1 ? "defeat" : "defeats"}${place}`}
		>
			<MedalIcon
				aria-hidden="true"
				className={`size-5 shrink-0 ${TIER_TONE[badge.tier] ?? TIER_TONE[0]}`}
			/>
			<span className="min-w-0">
				<span className="block truncate font-medium text-sm">{badge.name}</span>
				<span className="block text-muted-foreground text-xs">{tier}</span>
			</span>
		</li>
	);
}

function rankText(rank: number | null, of: number) {
	return rank === null ? null : (
		<>
			#{formatNumberFull(rank)}{" "}
			<span className="font-normal text-muted-foreground text-xs">
				of <Num value={of} />
			</span>
		</>
	);
}

function LegendRow({ legend }: { legend: Legend }) {
	return (
		<li className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-0.5 rounded-md bg-tint px-3 py-2">
			<div className="min-w-0">
				<p className="truncate font-medium">
					{legend.name}
					<span className="ml-1.5 text-muted-foreground text-xs">
						S{legend.season}
					</span>
				</p>
				<p className="text-muted-foreground text-xs">
					{legend.beatenAt ? (
						<>
							Defeated <ViewerDate at={legend.beatenAt} />
						</>
					) : (
						"Still standing"
					)}
					{legend.finalBlow ? " · Final blow" : ""}
				</p>
			</div>
			<p className="text-right font-semibold tabular-nums">
				{n(legend.damage)}
				{legend.rank === null ? null : (
					<span className="ml-2 font-normal text-muted-foreground text-xs">
						#{formatNumberFull(legend.rank)} of{" "}
						<Num value={legend.participants} />
					</span>
				)}
			</p>
		</li>
	);
}

/** The Legends section, or nothing without a contribution. */
export function ProfileLegends({
	data,
}: {
	data: LegendPlayerStats | null | undefined;
}) {
	if (!hasLegendStats(data)) {
		return null;
	}
	const s = data.stats;
	const legends = s.legends.filter((l) => l.damage > 0);
	const defeats = legendDefeats(legends);
	const favourite = favouriteLegend(legends);
	// Loot is null when their items are private.
	const credits = s.loot?.credits ?? 0;
	const gems = s.loot?.gems ?? 0;
	const items = s.loot?.items ?? 0;
	return (
		<>
			<Section title="Legends" tone="blue">
				<Stat icon="soldier" label="Damage" value={n(s.totals.damage)} />
				<Stat icon="skull" label="Defeats" value={n(defeats.length)} />
				{s.bestRobotLife ? (
					<Stat
						icon="robot"
						label="Best life"
						value={n(s.bestRobotLife.damage)}
					/>
				) : null}
				{s.bestMinute ? (
					<Stat
						icon="clock"
						label="Best minute"
						value={n(s.bestMinute.damage)}
					/>
				) : null}
				{favourite ? (
					<Stat icon="crown" label="Favourite legend" value={favourite.name} />
				) : null}
				{s.favouriteClass ? (
					<Stat
						icon={classGlyph(s.favouriteClass.key ?? s.favouriteClass.label)}
						label="Favourite class"
						value={s.favouriteClass.label}
					/>
				) : null}
				{s.favouriteWeapon ? (
					<Stat
						icon="headshot"
						label="Favourite weapon"
						value={s.favouriteWeapon.label}
					/>
				) : null}
				{s.season?.rank ? (
					<Stat
						icon="medal"
						label={`Season ${s.season.season} rank`}
						value={rankText(s.season.rank, s.season.participants)}
					/>
				) : null}
				{s.season?.topPercent ? (
					<Stat icon="trophy" label="Top" value={`${s.season.topPercent}%`} />
				) : null}
				<Stat icon="server" label="Servers" value={n(s.servers.length)} />
				{s.totals.legendKills > 0 ? (
					<Stat
						icon="tank"
						label="Legend kills"
						value={n(s.totals.legendKills)}
					/>
				) : null}
				{credits > 0 ? (
					<Stat
						icon="coin"
						label="Credits earned"
						value={<Credits cents={Math.round(credits * 100)} />}
					/>
				) : null}
				{gems > 0 ? (
					<Stat icon="gem" label="Gems earned" value={n(gems)} />
				) : null}
				{items > 0 ? (
					<Stat icon="items" label="Items earned" value={n(items)} />
				) : null}
			</Section>
			{s.timeline.points.length > 1 ? (
				<Card size="sm">
					<CardHeader>
						<CardTitle>Legends damage over time</CardTitle>
					</CardHeader>
					<CardContent>
						<LegendsDamageChart timeline={s.timeline} />
					</CardContent>
				</Card>
			) : null}
			{s.badges.length > 0 ? (
				<Card size="sm">
					<CardHeader>
						<CardTitle>Legend badges</CardTitle>
					</CardHeader>
					<CardContent>
						<ul className="grid grid-cols-2 gap-2 sm:grid-cols-4">
							{s.badges.map((b) => (
								<BadgeChip badge={b} key={b.slot} />
							))}
						</ul>
					</CardContent>
				</Card>
			) : null}
			<Card size="sm">
				<CardHeader>
					<CardTitle>Per legend</CardTitle>
				</CardHeader>
				<CardContent>
					<ul className="space-y-2">
						{legends.map((l) => (
							<LegendRow key={`${l.season}-${l.slot}`} legend={l} />
						))}
					</ul>
				</CardContent>
			</Card>
		</>
	);
}
