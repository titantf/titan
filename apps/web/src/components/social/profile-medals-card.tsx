"use client";

import type { AdminBadge } from "@hype/contracts/admin-xp";
import type { ContributorLevel } from "@hype/contracts/contributor-levels";
import type { DonorLevel } from "@hype/contracts/donor-levels";
import { levelSuffix } from "@hype/contracts/item-styles";
import type { CommunityLevel } from "@hype/contracts/role-levels";
import { Button } from "@hype/ui/components/button";
import {
	Card,
	CardAction,
	CardContent,
	CardDescription,
	CardHeader,
	CardTitle,
} from "@hype/ui/components/card";
import type { Route } from "next";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useEffect, useMemo, useState } from "react";

import { BadgeTrigger } from "@/components/badges/badge-trigger";
import {
	type BadgeSheetRequest,
	openBadgeWindow,
} from "@/components/badges/badge-window-store";
import type { Medal } from "@/components/inventory/medals/medal-catalog";
import { MedalArt3D } from "@/components/inventory/medals/medal-model";
import { formatNumberFull } from "@/lib/format";

import { medalRequest } from "./profile-medal-sheet";
import {
	earnedShelves,
	type MedalShelf,
	SHELF_SHOWN,
} from "./profile-medals-model";
import { MedalsPlace } from "./profile-medals-place";
import {
	StaffLevelShelfView,
	shelfCount,
	staffShelves,
} from "./profile-medals-staff";
import { useProfileMedals } from "./use-profile-medals";

/** A medal's picture on the card (px). */
const ART = 52;
/** A link to one medal (?medal=) opens the badge window on it. */
const PARAM = "medal";

/** Takes `?medal=` out of the address, the rest kept. */
function clearParam() {
	const url = new URL(window.location.href);
	url.searchParams.delete(PARAM);
	window.history.replaceState(
		window.history.state,
		"",
		`${url.pathname}${url.search}${url.hash}`
	);
}

/**
 * Profile column: every medal the player has earned, family by family (#769),
 * for any visitor. The level badges of a staff member's Team level and the
 * role levels (#1240, #1431) lead the card, every one reached. Any
 * of them opens the badge window (#1430): the medal large, how to earn it,
 * the progress and every medal of its family. The owner gets a link to every
 * medal, earned or not. Keeps its place until the medals are read, and draws
 * nothing when they can't be (private) or there are none.
 */
export function ProfileMedalsCard({
	adminBadge = null,
	career,
	contributorLevel = null,
	donorLevel = null,
	isOwner,
	name,
	rebirths,
	roleLevels,
	steamId,
}: {
	/** A staff member's Team level (rank, level, XP), null for players. */
	adminBadge?: AdminBadge | null;
	career: number;
	/** A contributor's level from GitHub work, null when none or hidden. */
	contributorLevel?: ContributorLevel | null;
	/** A donor's level, never the total; null when none. */
	donorLevel?: DonorLevel | null;
	isOwner: boolean;
	name: string;
	rebirths?: number;
	/** Hero, YouTube and Twitch levels (#1431). */
	roleLevels?: readonly CommunityLevel[];
	steamId: string;
}) {
	const { failed, incomplete, levelOf, retryMissing, sources } =
		useProfileMedals(steamId);
	const shelves = useMemo(
		() => (sources ? earnedShelves(sources, donorLevel !== null) : []),
		[donorLevel, sources]
	);
	const levelShelves = useMemo(
		() =>
			staffShelves({ adminBadge, contributorLevel, donorLevel, roleLevels }),
		[adminBadge, contributorLevel, donorLevel, roleLevels]
	);
	const who = isOwner ? "You" : name;
	const requests = useMemo(() => {
		const map = new Map<string, BadgeSheetRequest>();
		if (sources) {
			const holder = {
				fallback: { career, rebirths },
				sources,
				styled: ({ id }: Medal) => ({ after: levelSuffix(levelOf(id)) }),
				who,
			};
			for (const { group, medals: own } of shelves) {
				for (const medal of own) {
					map.set(medal.id, medalRequest(group, medal, holder));
				}
			}
		}
		return map;
	}, [career, levelOf, rebirths, shelves, sources, who]);
	const linked = requests.get(useSearchParams().get(PARAM) ?? "");
	useEffect(() => {
		if (linked && openBadgeWindow(linked)) {
			clearParam();
		}
	}, [linked]);

	if (!(sources || failed)) {
		return <MedalsPlace />;
	}
	const none = shelves.length + levelShelves.length === 0;
	if (!sources || (none && !incomplete)) {
		return null;
	}
	const earned =
		shelves.reduce((n, s) => n + s.medals.length, 0) +
		levelShelves.reduce((n, s) => n + shelfCount(s), 0);
	return (
		<Card size="sm">
			<CardHeader>
				{/* No h2: a member's own theme would give it another look. */}
				<CardTitle aria-level={2} role="heading">
					Medals
				</CardTitle>
				{none ? null : (
					<CardDescription>
						{incomplete ? "At least " : ""}
						{formatNumberFull(earned)} earned
					</CardDescription>
				)}
				{isOwner ? (
					<CardAction>
						<Link
							className="font-semibold text-brand-text text-xs hover:underline"
							href={"/inventory/medals" as Route}
						>
							All medals
						</Link>
					</CardAction>
				) : null}
			</CardHeader>
			<CardContent className="space-y-4">
				{incomplete ? (
					<div
						className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-tint px-3 py-2"
						role="alert"
					>
						<p className="text-xs">Some medals could not be loaded.</p>
						<Button onClick={retryMissing} size="xs" variant="outline">
							Try again
						</Button>
					</div>
				) : null}
				{levelShelves.map((s) => (
					<StaffLevelShelfView key={s.source.kind} shelf={s} who={who} />
				))}
				{shelves.map((s) => (
					<Shelf
						key={s.title}
						levelOf={levelOf}
						requests={requests}
						shelf={s}
					/>
				))}
			</CardContent>
		</Card>
	);
}

function Shelf({
	levelOf,
	requests,
	shelf,
}: {
	/** The level the player shows on a medal (#1678), by the medal's id. */
	levelOf: (medalId: string) => number | null;
	/** What a press on each medal opens, by the medal's id. */
	requests: ReadonlyMap<string, BadgeSheetRequest>;
	shelf: MedalShelf;
}) {
	const [all, setAll] = useState(false);
	const id = `profile-medals-${shelf.title.toLowerCase().replace(/[^a-z0-9]+/g, "-")}`;
	const more = shelf.medals.length - SHELF_SHOWN;
	const shown = all ? shelf.medals : shelf.medals.slice(0, SHELF_SHOWN);
	return (
		<section aria-labelledby={id} className="space-y-1.5">
			<div className="flex items-baseline justify-between gap-2">
				<h3 className="font-semibold text-xs" id={id}>
					{shelf.title}
				</h3>
				<span className="text-muted-foreground text-xs tabular-nums">
					{formatNumberFull(shelf.medals.length)}
				</span>
			</div>
			<ul className="grid grid-cols-4 gap-1 sm:grid-cols-8 lg:grid-cols-4">
				{shown.map((m) => {
					const request = requests.get(m.id);
					return (
						<li className="flex min-w-0" key={m.id} title={m.detail ?? m.name}>
							{request ? (
								<BadgeTrigger className="flex w-full min-w-0" request={request}>
									<MedalFace level={levelOf(m.id)} medal={m} />
								</BadgeTrigger>
							) : (
								<MedalFace level={levelOf(m.id)} medal={m} />
							)}
						</li>
					);
				})}
			</ul>
			{more > 0 ? (
				<button
					aria-expanded={all}
					className="font-semibold text-brand-text text-xs hover:underline"
					onClick={() => setAll(!all)}
					type="button"
				>
					{all
						? "Show fewer"
						: `Show all ${formatNumberFull(shelf.medals.length)}`}
				</button>
			) : null}
		</section>
	);
}

function MedalFace({ level, medal }: { level: number | null; medal: Medal }) {
	return (
		<span className="flex w-full flex-col items-center gap-1 rounded-md px-0.5 py-1 text-center transition-colors hover:bg-muted/60">
			{/* The words below name it and tell the level drawn on the art. */}
			<span aria-hidden="true" className="contents">
				<MedalArt3D art={medal.art} calm size={ART} />
			</span>
			<span className="line-clamp-3 text-[11px] text-muted-foreground leading-tight">
				{medal.name}
				{levelSuffix(level).replace("Lv ", "Lv\u00a0")}
			</span>
			{medal.detail ? (
				<span className="sr-only">{`, ${medal.detail}`}</span>
			) : null}
		</span>
	);
}
