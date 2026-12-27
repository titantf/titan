"use client";

// Featured stats (#963): the numbers a player pins in their profile hero.
// The hero shows up to six tiles, the profile popover and the launcher's
// profile the first three. Values are live from the API, never stored.

import type { CollectorKind } from "@hype/contracts/collector-levels";
import {
	FEATURED_STATS_SHORT,
	type FeaturedStatsView,
	type FeaturedStatTile,
	type FeaturedStatUnit,
	featuredStatDef,
	featuredStatsPath,
} from "@hype/contracts/featured-stats";
import { fullNumber } from "@hype/contracts/number-format";
import { Skeleton } from "@hype/ui/components/skeleton";
import { cn } from "@hype/ui/lib/utils";
import { useQuery } from "@tanstack/react-query";
import type { ReactNode } from "react";
import {
	COLLECTOR_STAT_KINDS,
	CollectorOpenButton,
	useCollectorOpener,
} from "@/components/badges/collector-window-context";
import { type Currency, CurrencyIcon } from "@/components/core/currency-icon";
import { Credits, LevelNum, Num } from "@/components/core/num";
import { StatGlyph } from "@/components/stats/stat-glyphs";
import {
	FEATURED_GLYPH,
	GROUP_TONE,
	STAT_INK,
	toneStyle,
} from "@/components/stats/stat-icon";
import { StreakFire } from "@/components/streaks/streak-fire-box";
import { api } from "@/lib/api-client";

/** Under the profile's own key, so a profile refresh refreshes the tiles. */
export const featuredStatsKey = (steamId: string) =>
	["social", "profile", steamId, "featured-stats"] as const;

const featuredStatsQuery = (steamId: string) => ({
	queryFn: () => api.get<FeaturedStatsView>(featuredStatsPath(steamId)),
	queryKey: featuredStatsKey(steamId),
	retry: false,
	staleTime: 60_000,
});

/** The hero's tiles; `initial` is what the page read on the server. */
export function useFeaturedStats(
	steamId: string,
	initial?: FeaturedStatsView | null
) {
	return useQuery({
		...featuredStatsQuery(steamId),
		initialData: initial ?? undefined,
	});
}

/** The stats that are a currency: the icon beside the value is the currency's. */
const STAT_CURRENCY: Partial<Record<string, Currency>> = {
	credits: "credits",
	gems: "gems",
	xp: "xp",
};

/** A value as its unit reads, for beside its `FeaturedStatIcon`: "#1,204", "2.31", "1,840 SR", "12.4K", "48%". */
export function FeaturedValue({
	unit,
	value,
}: {
	unit: FeaturedStatUnit;
	value: number;
}): ReactNode {
	switch (unit) {
		case "credits":
			return <Credits bare cents={value} />;
		case "level":
			return <LevelNum value={value} />;
		case "percent":
			return `${value}%`;
		case "rank":
			return `#${fullNumber(value)}`;
		case "ratio":
			return value.toFixed(2);
		case "hours":
			return <Num value={Math.round(value)} />;
		case "rating":
			return <Num suffix=" SR" value={Math.round(value)} />;
		case "speed":
			return <Num suffix=" MPH" value={Math.round(value)} />;
		default:
			return <Num value={value} />;
	}
}

/**
 * The stat's icon in its group's colour (#1204). A streak burns: the
 * site's streak fire round its flame, in the streak's tier colour.
 */
export function FeaturedStatIcon({
	className = "size-3.5",
	statKey,
	value,
}: {
	className?: string;
	statKey: string;
	value?: number;
}) {
	const currency = STAT_CURRENCY[statKey];
	if (currency) {
		return <CurrencyIcon className={className} currency={currency} />;
	}
	const glyph = FEATURED_GLYPH[statKey] ?? "achievements";
	const group = featuredStatDef(statKey)?.group ?? "Career";
	const icon = <StatGlyph className={className} name={glyph} />;
	return (
		<span
			className={cn("inline-flex shrink-0", STAT_INK)}
			style={toneStyle(GROUP_TONE[group])}
		>
			{statKey === "streak" && value ? (
				<StreakFire days={value}>{icon}</StreakFire>
			) : (
				icon
			)}
		</span>
	);
}

function Tile({
	open,
	tile,
}: {
	/** A collector tile on its player's profile opens the collector window (#1212). */
	open: ((kind: CollectorKind) => void) | null;
	tile: FeaturedStatTile;
}) {
	const collector = open ? COLLECTOR_STAT_KINDS[tile.key] : undefined;
	return (
		// Label first for screen readers, value on top on screen.
		<div
			className={cn(
				"flex min-w-0 flex-col-reverse rounded-xl bg-muted px-2.5 py-1.5 text-start",
				collector && "relative"
			)}
		>
			<dt className="truncate text-[11px] text-muted-foreground">
				{tile.label}
			</dt>
			<dd className="flex min-w-0 items-center gap-1.5 font-semibold text-sm tabular-nums">
				<FeaturedStatIcon statKey={tile.key} value={tile.value} />
				<span className="truncate">
					<FeaturedValue unit={tile.unit} value={tile.value} />
				</span>
				{collector && open ? (
					<CollectorOpenButton kind={collector} open={open} />
				) : null}
			</dd>
		</div>
	);
}

/**
 * The tiles as a list of terms. Nothing at all when there are none: a tile
 * is never drawn empty.
 */
export function FeaturedStatTiles({
	className,
	label = "Featured stats",
	steamId,
	tiles,
}: {
	className?: string;
	label?: string;
	/** Whose tiles: on their profile the collector tiles open the collector window. */
	steamId?: string | null;
	tiles: readonly FeaturedStatTile[];
}) {
	const open = useCollectorOpener(steamId);
	if (tiles.length === 0) {
		return null;
	}
	return (
		<dl aria-label={label} className={cn("grid gap-1.5", className)}>
			{tiles.map((tile) => (
				<Tile key={tile.key} open={open} tile={tile} />
			))}
		</dl>
	);
}

/** The popover's and the launcher's three tiles. */
export function FeaturedStatsShort({
	className,
	steamId,
}: {
	className?: string;
	steamId: string;
}) {
	const query = useQuery(featuredStatsQuery(steamId));
	if (query.isPending) {
		return (
			<div
				aria-hidden="true"
				className={cn("grid grid-cols-3 gap-1.5", className)}
			>
				<Skeleton className="h-10 rounded-xl" />
				<Skeleton className="h-10 rounded-xl" />
				<Skeleton className="h-10 rounded-xl" />
			</div>
		);
	}
	const tiles = query.data?.tiles.slice(0, FEATURED_STATS_SHORT) ?? [];
	return (
		<FeaturedStatTiles
			// A long label or value takes room from the short ones beside it.
			className={cn(
				"grid-cols-[repeat(3,minmax(0,auto))] [&>div]:px-2",
				className
			)}
			tiles={tiles}
		/>
	);
}
