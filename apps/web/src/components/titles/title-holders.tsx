"use client";

import type {
	TitleHolderEntry,
	TitleHoldersRow,
} from "@hype/contracts/title-holders";
import { cn } from "@hype/ui/lib/utils";
import { CrownIcon, LockIcon, TrophyIcon } from "lucide-react";
import type { Route } from "next";
import Link from "next/link";

import { PlayerName } from "@/components/flair/player-name";
import { PlayerRole } from "@/components/player/player-level";
import { AuthorAvatar } from "@/components/social/author";
import { PlayerLink } from "@/components/social/profile-hover";
import { TITLES_PAGES } from "@/config/titles-pages";
import { readableColor } from "@/lib/name-color";

import { TitleGlyph, titleFillStyle, titleToneClass } from "./title-chip";

/** Every title held now: the titles page. */
export const TITLE_HOLDERS_HREF = "/titles" as Route;

const DAY = new Intl.DateTimeFormat("en-US", {
	day: "numeric",
	month: "short",
	timeZone: "UTC",
});
const DAY_YEAR = new Intl.DateTimeFormat("en-US", {
	day: "numeric",
	month: "short",
	timeZone: "UTC",
	year: "numeric",
});

/** "Dec 18", with the year when it is not this year (UTC, like the titles). */
export function sinceDay(iso: string): string {
	const date = new Date(iso);
	return date.getUTCFullYear() === new Date().getUTCFullYear()
		? DAY.format(date)
		: DAY_YEAR.format(date);
}

/**
 * The title's own page: a title of the day or a region owner is a plaque on
 * its page of the titles, an earned title is its store item. Null when it has
 * none.
 */
export function titleHref(row: TitleHoldersRow): Route | null {
	if (row.kind === "daily") {
		return `${TITLES_PAGES.daily.path}#${row.id}` as Route;
	}
	if (row.kind === "region") {
		return `${TITLES_PAGES.weekly.path}#${row.id}` as Route;
	}
	if (!row.itemId) {
		return null;
	}
	const href: string = `/market/${row.itemId}`;
	return href as Route;
}

/** The title's picture: its colours and drawing, or an earned title's colour. */
export function TitleMark({
	className,
	row,
}: {
	className?: string;
	row: TitleHoldersRow;
}) {
	if (row.tone && row.icon) {
		return (
			<span
				aria-hidden="true"
				className={cn(
					"title-fill grid size-10 shrink-0 place-items-center rounded-lg",
					titleToneClass(row.tone),
					className
				)}
				style={titleFillStyle(row.id)}
			>
				<TitleGlyph className="size-5" icon={row.icon} />
			</span>
		);
	}
	const Icon = row.kind === "event" ? CrownIcon : TrophyIcon;
	const color = row.color ? `#${row.color}` : undefined;
	return (
		<span
			aria-hidden="true"
			className={cn(
				"grid size-10 shrink-0 place-items-center rounded-lg bg-foreground/[0.06] text-muted-foreground",
				className
			)}
			style={
				color
					? {
							backgroundColor: `color-mix(in oklch, ${color} 18%, transparent)`,
							color: readableColor(row.color),
						}
					: undefined
			}
		>
			<Icon className="size-5" strokeWidth={2.4} />
		</span>
	);
}

/** The title's name, linked to its page when it has one. */
export function TitleName({
	className,
	row,
}: {
	className?: string;
	row: TitleHoldersRow;
}) {
	const href = titleHref(row);
	const base = cn("min-w-0 truncate font-semibold", className);
	return href ? (
		<Link className={cn(base, "hover:underline")} href={href}>
			{row.name}
		</Link>
	) : (
		<span className={base}>{row.name}</span>
	);
}

/** A holder's face and name, linked to their profile. */
export function Holder({
	entry,
	large = false,
}: {
	entry: TitleHolderEntry;
	large?: boolean;
}) {
	const { player } = entry;
	return (
		<PlayerLink
			className="flex min-w-0 items-center gap-1.5 rounded-full outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring"
			steamId={player.steamId}
		>
			<AuthorAvatar
				author={{ ...player, plus: false }}
				className={large ? "size-6" : "size-4"}
			/>
			<PlayerName
				className="min-w-0 truncate font-medium text-foreground"
				flair={player.flair}
				nameColor={player.nameColor}
				steamId={player.steamId}
				tags={player.tags}
			>
				{player.name}
			</PlayerName>
			<PlayerRole marks="icon" steamId={player.steamId} />
		</PlayerLink>
	);
}

/** For a row with no public holder: who holds it, without a name. */
export function UnnamedHolders({ count }: { count: number }) {
	return (
		<span className="flex min-w-0 items-center gap-1.5">
			<LockIcon aria-hidden="true" className="size-3.5 shrink-0" />
			<span className="truncate">
				{count === 1 ? "A private player" : `${count} players`}
			</span>
		</span>
	);
}

/** "Since Dec 18", as a time element. */
export function Since({ iso }: { iso: string }) {
	return (
		<time className="shrink-0" dateTime={iso}>
			since {sinceDay(iso)}
		</time>
	);
}

/**
 * One title in a short list: its picture, its name, then the newest holder
 * (face and name), how many more hold it, and since when.
 */
export function TitleHolderLine({ row }: { row: TitleHoldersRow }) {
	const [first] = row.holders;
	const more = row.count - (first ? 1 : 0);
	return (
		<li className="flex items-center gap-3 py-1.5">
			<TitleMark row={row} />
			<span className="flex min-w-0 flex-1 flex-col gap-1">
				<TitleName className="block text-sm leading-tight" row={row} />
				<span className="flex min-w-0 flex-wrap items-center gap-x-1.5 gap-y-0.5 text-muted-foreground text-xs">
					{first ? <Holder entry={first} /> : <UnnamedHolders count={more} />}
					{/* Goes to a second line before a long name is cut. */}
					<span className="flex shrink-0 items-center gap-1.5">
						{first && more > 0 ? (
							<>
								<span className="tabular-nums">+{more}</span>
								<span aria-hidden="true">·</span>
							</>
						) : null}
						<Since iso={first?.since ?? row.since} />
					</span>
				</span>
			</span>
		</li>
	);
}
