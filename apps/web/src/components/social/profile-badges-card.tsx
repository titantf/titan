"use client";

import { REBIRTH_BADGES, rebirthBoost } from "@hype/contracts/rebirth";
import { rebirthPerks } from "@hype/contracts/rebirth-perks";
import {
	Card,
	CardAction,
	CardContent,
	CardHeader,
	CardTitle,
} from "@hype/ui/components/card";
import type { Route } from "next";
import Link from "next/link";
import type { ReactNode } from "react";

import { BadgeTrigger } from "@/components/badges/badge-trigger";
import type { BadgeFamilyRequest } from "@/components/badges/badge-window-store";
import {
	CollectorOpenButton,
	useCollectorOpener,
} from "@/components/badges/collector-window-context";
import {
	LevelBadge3D,
	RebirthBadge3D,
} from "@/components/badges-3d/badge-3d-kinds";
import { LevelNum } from "@/components/core/num";
import {
	badgeLabel,
	type LevelKind,
} from "@/components/progression/level-badge";
import {
	type PlayerLevel,
	usePlayerLevels,
} from "@/components/progression/player-levels";

/** What each badge is of, under it. */
const NAMES: Record<LevelKind, string> = {
	cards: "Cards",
	career: "Career",
	items: "Items",
	pass: "Battle pass",
	season: "Season",
};

/** The badge's size on the card (px): large enough to show it in 3D. */
const SIZE = 56;

const whole = (level: number) => Math.max(1, Math.floor(level) || 1);

function BadgeCell({ l }: { l: PlayerLevel }) {
	const level = whole(l.level);
	return (
		<span className="flex flex-col items-center gap-1 text-center">
			<LevelBadge3D
				calm
				complete={l.complete}
				kind={l.kind}
				level={level}
				size={SIZE}
			/>
			<span className="text-muted-foreground text-xs leading-4">
				{l.kind === "season" && l.season ? `Season ${l.season}` : NAMES[l.kind]}
				<span className="block font-semibold text-foreground tabular-nums">
					Lv <LevelNum value={level} />
				</span>
			</span>
		</span>
	);
}

/**
 * The rebirths (#1430), the one place of the profile's body that shows them:
 * the highest badge earned, the boost and perks (#756) they give and the
 * lifetime level. The owner also sees it before the first one, as the way to
 * the rebirth page.
 */
function RebirthRow({
	isOwner,
	lifetimeLevel,
	rebirths,
	request,
}: {
	isOwner: boolean;
	lifetimeLevel: number;
	rebirths: number;
	request: Omit<BadgeFamilyRequest, "family">;
}) {
	const top = REBIRTH_BADGES.filter((at) => at <= rebirths).at(-1);
	if (top === undefined) {
		return isOwner ? (
			<p className="text-muted-foreground text-sm">No rebirth yet.</p>
		) : null;
	}
	const perks = rebirthPerks(rebirths);
	return (
		<BadgeTrigger
			className="flex w-full items-center gap-3 rounded-xl bg-muted/50 p-2.5"
			request={{ ...request, family: "rebirth" }}
		>
			<RebirthBadge3D calm rebirths={top} size={SIZE} />
			<span className="min-w-0 text-xs">
				<span className="block font-semibold text-sm">
					<LevelNum value={rebirths} />{" "}
					{rebirths === 1 ? "rebirth" : "rebirths"}
				</span>
				<span className="block">{rebirthBoost(rebirths)}x career XP</span>
				{perks.creditPct > 0 ? (
					<span className="block">
						+{perks.creditPct}% credits · {perks.chestLuckPct}% chest luck
					</span>
				) : null}
				<span className="block text-muted-foreground">
					Lifetime level <LevelNum value={lifetimeLevel} />
				</span>
			</span>
		</BadgeTrigger>
	);
}

/**
 * Profile column: the player's badges large and in 3D (#450), the career,
 * season, battle pass and collector ones, and the rebirths. Every one opens
 * its window (#773, #1430): what it is, how to earn it, the progress and all
 * its levels. Every medal earned is in the Medals card under it
 * (profile-medals-card.tsx), with the owner's link to all of them. Shares
 * the header chips' read, so it costs no extra request.
 */
export function ProfileBadgesCard({
	career,
	isOwner,
	lifetimeLevel,
	name,
	rebirths = 0,
	steamId,
}: {
	career: number;
	isOwner: boolean;
	lifetimeLevel: number;
	name: string;
	rebirths?: number;
	steamId: string;
}) {
	const levels = usePlayerLevels({ career, rebirths, steamId });
	const openCollector = useCollectorOpener(steamId);
	const request = {
		career: levels.find((l) => l.kind === "career")?.level,
		name,
		rebirths,
		season: levels.find((l) => l.kind === "season")?.level,
		steamId,
	};
	const cellOf = (l: PlayerLevel): ReactNode => {
		const cell = <BadgeCell l={l} />;
		if (l.kind === "career" || l.kind === "season") {
			return (
				<BadgeTrigger
					className="inline-flex"
					request={{ ...request, family: l.kind }}
				>
					{cell}
				</BadgeTrigger>
			);
		}
		if (l.kind === "pass") {
			return (
				<BadgeTrigger
					className="inline-flex"
					request={{
						source: { kind: "pass", level: whole(l.level) },
						who: isOwner ? "You" : name,
					}}
				>
					{cell}
				</BadgeTrigger>
			);
		}
		return openCollector ? (
			<span className="relative inline-flex">
				{cell}
				<CollectorOpenButton kind={l.kind} open={openCollector} />
			</span>
		) : (
			cell
		);
	};
	return (
		<Card size="sm">
			<CardHeader>
				<CardTitle>Badges</CardTitle>
				{isOwner ? (
					<CardAction>
						<Link
							className="font-semibold text-brand-text text-xs hover:underline"
							href={"/rebirth" as Route}
						>
							{rebirths === 0 ? "How rebirth works" : "Your rebirths"}
						</Link>
					</CardAction>
				) : null}
			</CardHeader>
			<CardContent className="space-y-3">
				<ul aria-label="Badges" className="grid grid-cols-3 gap-x-2 gap-y-3">
					{levels.map((l) => (
						<li
							className="flex justify-center"
							key={l.kind}
							title={badgeLabel(l.kind, whole(l.level), Boolean(l.complete))}
						>
							{cellOf(l)}
						</li>
					))}
				</ul>
				<RebirthRow
					isOwner={isOwner}
					lifetimeLevel={lifetimeLevel}
					rebirths={rebirths}
					request={request}
				/>
			</CardContent>
		</Card>
	);
}
