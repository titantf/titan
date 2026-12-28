import type { MapListItem, MapSummary } from "@hype/contracts/maps";
import type { MapSort } from "@hype/contracts/maps-limits";
import { cn } from "@hype/ui/lib/utils";
import {
	CalendarPlusIcon,
	ClockIcon,
	RefreshCwIcon,
	RepeatIcon,
} from "lucide-react";
import type { Route } from "next";
import Link from "next/link";
import type { CSSProperties, ReactNode } from "react";

import { Num } from "@/components/core/num";
import { RelativeTime } from "@/components/site/relative-time";
import { ShelfRank } from "@/components/site/shelf";
import { longestWord } from "@/lib/longest-word";

import {
	creatorsLine,
	formatHours,
	NO_PLAY_YET,
	playersNowLabel,
	versionLabel,
} from "../shared/format";
import { MapCover } from "../shared/map-cover";
import { MapFileName } from "../shared/map-file-name";
import { RatingLine } from "../shared/stars";

export const mapHref = (name: string) =>
	`/maps/${encodeURIComponent(name)}` as Route;

/** "12" with a live dot, on the picture; reads "12 players playing now". */
export function PlayersNowChip({
	players,
	className,
}: {
	players: number;
	className?: string;
}) {
	return (
		<span
			className={cn(
				"inline-flex h-5 items-center gap-1.5 rounded-md bg-background/90 px-1.5 font-semibold text-[11px] text-foreground tabular-nums leading-none shadow-sm",
				className
			)}
			title={playersNowLabel(players)}
		>
			<span
				aria-hidden="true"
				className="size-1.5 shrink-0 rounded-full bg-success"
			/>
			<span aria-hidden="true">
				<Num value={players} />
			</span>
			<span className="sr-only">{playersNowLabel(players)}</span>
		</span>
	);
}

/** "In rotation" on the picture: listed servers have the map in their pool. */
export function InRotationChip({
	servers,
	className,
}: {
	servers: number;
	className?: string;
}) {
	const label = `In rotation on ${servers} ${servers === 1 ? "server" : "servers"}`;
	return (
		<span
			className={cn(
				"inline-flex h-5 items-center gap-1 rounded-md bg-background/90 px-1.5 font-semibold text-[11px] text-foreground leading-none shadow-sm",
				className
			)}
			title={label}
		>
			<RepeatIcon aria-hidden="true" className="size-3 shrink-0" />
			<span aria-hidden="true">In rotation</span>
			<span className="sr-only">{label}</span>
		</span>
	);
}

/** The map of the week comes without the numbers only the list has. */
type CardMap = MapSummary &
	Partial<
		Pick<
			MapListItem,
			"allTimeSeconds" | "updatedAt" | "versions" | "weekSeconds"
		>
	>;

/** Two cards share the width of a phone, so each picture is at most this wide. */
const PHONE_PX = 240;

/** Old versions named on a card; the map's page has them all. */
const OLD_SHOWN = 3;

/** "Old versions: rc1, b4": each opens its own page, over the card's link. */
function OldVersions({ map }: { map: CardMap }) {
	const old = (map.versions ?? []).filter(({ state }) => state === "old");
	if (old.length === 0) {
		return null;
	}
	const more = old.length - OLD_SHOWN;
	return (
		<p className="flex flex-wrap items-center gap-x-2 text-muted-foreground text-xs">
			<span>{old.length === 1 ? "Old version:" : "Old versions:"}</span>
			{old.slice(0, OLD_SHOWN).map(({ name, version }) => (
				<Link
					className="relative z-10 inline-flex min-h-[24px] min-w-[24px] max-w-full items-center underline underline-offset-4 hover:text-foreground"
					href={mapHref(name)}
					key={name}
					prefetch={false}
					title={name}
				>
					<span className="truncate">{versionLabel(name, version)}</span>
				</Link>
			))}
			{more > 0 ? <span>+{more}</span> : null}
		</p>
	);
}

const LINE = "flex min-w-0 items-center gap-1 text-muted-foreground text-xs";
const LINE_ICON = "size-3.5 shrink-0";

/** Hours played, or in words that there are none: "0 h" reads like a count. */
function PlayLine({
	during,
	map,
	seconds,
}: {
	during?: "in 7 days" | "in 30 days";
	map: CardMap;
	seconds: number;
}) {
	if (!(seconds > 0)) {
		const none =
			during && map.allTimeSeconds !== 0 ? `No play ${during}` : NO_PLAY_YET;
		return (
			<p className={LINE}>
				<ClockIcon aria-hidden="true" className={LINE_ICON} />
				<span className="min-w-0">{none}</span>
			</p>
		);
	}
	const when = during ?? "in total";
	return (
		<p
			className={LINE}
			title={`${formatHours(seconds, { long: true })} played ${when}`}
		>
			<ClockIcon aria-hidden="true" className={LINE_ICON} />
			<span className="font-medium text-foreground tabular-nums">
				{formatHours(seconds)}
			</span>
			<span className="truncate">{when}</span>
		</p>
	);
}

function DateLine({
	date,
	icon,
	prefix,
}: {
	date: string;
	icon: ReactNode;
	prefix: string;
}) {
	return (
		<p className={LINE}>
			{icon}
			<RelativeTime
				className="truncate"
				date={date}
				past
				prefix={prefix}
				withTitle
			/>
		</p>
	);
}

/** The number the maps are sorted by, else the hours of the last 30 days. */
function SortedLine({ map, sort }: { map: CardMap; sort?: MapSort }) {
	if (sort === "newest" && map.addedAt) {
		return (
			<DateLine
				date={map.addedAt}
				icon={<CalendarPlusIcon aria-hidden="true" className={LINE_ICON} />}
				prefix="Added"
			/>
		);
	}
	if (sort === "updated" && map.updatedAt) {
		return (
			<DateLine
				date={map.updatedAt}
				icon={<RefreshCwIcon aria-hidden="true" className={LINE_ICON} />}
				prefix="Updated"
			/>
		);
	}
	if (sort === "week" && map.weekSeconds !== undefined) {
		return <PlayLine during="in 7 days" map={map} seconds={map.weekSeconds} />;
	}
	if (sort === "alltime" && map.allTimeSeconds !== undefined) {
		return <PlayLine map={map} seconds={map.allTimeSeconds} />;
	}
	return (
		<PlayLine
			during="in 30 days"
			map={map}
			seconds={map.last30.secondsPlayed}
		/>
	);
}

/** The name never breaks inside a word: it shrinks until its longest word fits (under 0.9em a letter). */
function MapTitle({ map }: { map: CardMap }) {
	return (
		<div className="@container min-w-0 flex-1">
			<h3
				className="line-clamp-4 break-words font-display font-extrabold text-[length:clamp(10px,calc(100cqi/(var(--longest)*0.9)),15px)] uppercase leading-tight lg:text-[length:clamp(10px,calc(100cqi/(var(--longest)*0.9)),18px)]"
				style={{ "--longest": longestWord(map.title) } as CSSProperties}
			>
				<Link
					className="outline-none after:absolute after:inset-0 focus-visible:underline"
					href={mapHref(map.name)}
					prefetch={false}
					title={map.title}
				>
					{map.title}
				</Link>
			</h3>
		</div>
	);
}

/**
 * One map on the wall or in a row: the cover picture is most of the card, then
 * the title in the display face, rating, the number it is sorted by and the
 * creators. The title link stretches over the whole card. No link loads ahead:
 * a page of maps has over 80, and a map has no loading screen to fetch early.
 */
export function MapCard({
	map,
	className,
	eager = false,
	rank,
	sort,
	wide = false,
}: {
	map: CardMap;
	className?: string;
	eager?: boolean;
	/** Its place in a numbered row, counted from 1. */
	rank?: number;
	/** What the maps around it are sorted by. */
	sort?: MapSort;
	/** Alone in its row, so as wide as the screen on a phone. */
	wide?: boolean;
}) {
	const creators = creatorsLine(map.creators.map((c) => c.name));
	return (
		<article
			className={cn(
				"group relative flex flex-col overflow-hidden rounded-xl bg-card transition-colors hover:bg-tint-strong has-[a:focus-visible]:ring-2 has-[a:focus-visible]:ring-ring",
				className
			)}
		>
			<MapCover
				className="aspect-[16/10]"
				eager={eager}
				mode={map.mode}
				phonePx={wide ? undefined : PHONE_PX}
				shot={map.cover}
				title={map.title}
			>
				{map.rotationServers > 0 ? (
					<InRotationChip
						className="absolute bottom-2 left-2"
						servers={map.rotationServers}
					/>
				) : null}
				{map.playersNow > 0 ? (
					<PlayersNowChip
						className="absolute top-2 right-2"
						players={map.playersNow}
					/>
				) : null}
			</MapCover>
			<div className="flex flex-1 flex-col gap-1.5 p-3">
				<div className="min-w-0">
					<div className="flex items-center gap-1.5">
						{rank ? <ShelfRank rank={rank} /> : null}
						<MapTitle map={map} />
					</div>
					{map.title.toLowerCase() === map.name.toLowerCase() ? null : (
						<p className="text-muted-foreground text-xs">
							<MapFileName name={map.name} />
						</p>
					)}
					<OldVersions map={map} />
				</div>
				<RatingLine rating={map.rating} />
				<SortedLine map={map} sort={sort} />
				{creators ? (
					<p className="mt-auto truncate pt-0.5 text-muted-foreground text-xs">
						{creators}
					</p>
				) : null}
			</div>
		</article>
	);
}
