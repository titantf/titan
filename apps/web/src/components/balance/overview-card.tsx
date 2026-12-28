"use client";

// One weapon or subtitle of a balance list as it is now (#1870). The whole
// card is one link: a weapon opens its page, a subtitle its vote or a new one.
import {
	type BalanceListId,
	isBanList,
	isTextList,
} from "@hype/contracts/balance/lists";
import { Badge } from "@hype/ui/components/badge";
import { cn } from "@hype/ui/lib/utils";
import { BanIcon, CheckIcon, VoteIcon } from "lucide-react";
import Link from "next/link";

import { StatLines } from "@/components/tf2/stat-lines";
import { STAT_PANEL } from "@/components/tf2/stat-panel";
import type { OverviewWeapon } from "@/lib/balance/overview";

import { overviewHref } from "./suggestions/vote-links";
import { WeaponStage } from "./weapon-tile";

/** The stats a card has room for; the weapon's page has all of them. */
const CARD_STATS = 3;
const CARD =
	"group/card flex h-full min-w-0 overflow-hidden rounded-xl bg-card outline-none transition-[translate,background-color] duration-200 hover:bg-tint-strong focus-visible:ring-3 focus-visible:ring-ring motion-safe:hover:-translate-y-0.5";

/** The votes on it with those on its Strange version, each counted once. */
export const openVotes = ({
	open,
	versions = [],
}: OverviewWeapon): string[] => [
	...new Set([...open, ...versions.flatMap((version) => version.open)]),
];

export const isVoted = ({ voted, versions = [] }: OverviewWeapon): boolean =>
	voted || versions.some((version) => version.voted);

function Marks({ votes, voted }: { voted: boolean; votes: number }) {
	return votes > 0 || voted ? (
		<span className="flex flex-wrap gap-1">
			{votes > 0 ? (
				<Badge>
					<VoteIcon data-icon="inline-start" />
					{votes === 1 ? "Vote open" : `${votes} votes open`}
				</Badge>
			) : null}
			{voted ? <Badge variant="secondary">Changed by votes</Badge> : null}
		</span>
	) : null;
}

/** What a weapon does now. In a card the first stats, whole. */
export function WeaponNow({
	inCard = false,
	list,
	stats,
}: {
	inCard?: boolean;
	list: BalanceListId;
	stats: OverviewWeapon["stats"];
}) {
	if (isBanList(list)) {
		const banned = stats.length > 0;
		const Icon = banned ? BanIcon : CheckIcon;
		return (
			<p
				className={cn(
					STAT_PANEL,
					"flex flex-1 items-center gap-1.5 px-2.5 py-2 font-medium text-sm",
					banned && "text-[#ff4040]"
				)}
			>
				<Icon aria-hidden className="size-4 shrink-0" />
				{banned ? "Banned" : "Allowed"}
			</p>
		);
	}
	if (stats.length > 0) {
		return (
			<StatLines
				className="flex-1"
				label="Stats now"
				max={inCard ? CARD_STATS : undefined}
				stats={stats}
			/>
		);
	}
	return (
		<p className={cn(STAT_PANEL, "flex-1 px-2.5 py-2 text-sm leading-snug")}>
			Same as in normal TF2
		</p>
	);
}

export function OverviewCard({
	list,
	weapon,
}: {
	list: BalanceListId;
	weapon: OverviewWeapon;
}) {
	const { id, name, open, stats, versions = [] } = weapon;
	const marks = (
		<Marks voted={isVoted(weapon)} votes={openVotes(weapon).length} />
	);
	const href = overviewHref(list, id, open);
	if (isTextList(list)) {
		return (
			<li className="min-w-0">
				<Link
					className={cn(CARD, "flex-col gap-2 p-4")}
					href={href}
					prefetch={false}
				>
					<h3 className="break-words text-muted-foreground text-xs">{name}</h3>
					<p className="whitespace-pre-wrap break-words font-medium text-sm">
						{stats.map(({ text }) => text).join("\n")}
					</p>
					{marks}
					<span className="mt-auto pt-1 text-primary text-sm group-hover/card:underline">
						{open.length > 0 ? "See the vote" : "Suggest a better text"}
					</span>
				</Link>
			</li>
		);
	}
	return (
		<li className="min-w-0">
			<Link className={cn(CARD, "sm:flex-col")} href={href} prefetch={false}>
				<WeaponStage
					className="w-28 shrink-0 self-stretch sm:h-36 sm:w-full"
					id={id}
				/>
				<div className="flex min-w-0 flex-1 flex-col gap-2 p-2.5 sm:p-3">
					<div className="grid gap-1.5">
						<h3 className="break-words font-semibold leading-tight">{name}</h3>
						{versions.length > 0 ? (
							<p className="text-muted-foreground text-xs">
								The Strange one is the same
							</p>
						) : null}
						{marks}
					</div>
					<WeaponNow inCard list={list} stats={stats} />
				</div>
			</Link>
		</li>
	);
}
