"use client";

import { adminXpForLevel } from "@hype/contracts/admin-xp";
import type { TeamGrant, TeamMember } from "@hype/contracts/staff-people";
import {
	Popover,
	PopoverContent,
	PopoverTitle,
	PopoverTrigger,
} from "@hype/ui/components/popover";
import type { ReactNode } from "react";

import { NameAndId } from "@/components/admin/kit/name-and-id";
import { StaffTime } from "@/components/admin/kit/staff-time";
import { StatusPill } from "@/components/admin/kit/status-pill";
import { LevelBar } from "@/components/admin-xp/level-bar";
import { AdminRankBadge } from "@/components/admin-xp/rank-badge";

import { dayCount, roleEnd } from "./people-format";
import { scopeText } from "./server-scope";
import {
	immunitySummary,
	parseStaffFlags,
	staffFlagsSummary,
} from "./sourcemod-flags";
import { staffRightsName } from "./staff-presets";
import { useServerChoices } from "./use-server-choices";

/*
 * What the Team table (#1333) says about one staff member. The table's cells
 * and the phone's cards draw the same parts.
 */

/** Rank and level, with the way to the next level. */
export function TeamLevel({ member }: { member: TeamMember }) {
	const { level, nextLevelXp, rank, rankName, xp } = member;
	return (
		<span className="block space-y-1.5">
			<AdminRankBadge badge={{ level, rank, rankName }} />
			<LevelBar
				from={adminXpForLevel(level)}
				label={`XP toward level ${level + 1}`}
				to={nextLevelXp}
				xp={xp}
			/>
		</span>
	);
}

/** When the role ends: "Permanent", or the date with the days left. */
export function RoleEnds({ expiresAt }: { expiresAt: string | null }) {
	const end = roleEnd(expiresAt);
	if (end.kind === "permanent") {
		return <span>Permanent</span>;
	}
	return (
		<div className="space-y-1">
			<StaffTime date={expiresAt} dateOnly relative={false} />
			{end.kind === "soon" ? (
				<StatusPill tone="wait">Ends in {dayCount(end.daysLeft)}</StatusPill>
			) : null}
			{end.kind === "later" ? (
				<span className="block text-muted-foreground text-xs">
					{dayCount(end.daysLeft)} left
				</span>
			) : null}
			{end.kind === "ended" ? <StatusPill>Ended</StatusPill> : null}
		</div>
	);
}

/**
 * "Standard admin rights": the table's short form. Pointing at it, a tap or
 * Enter opens the full list. The table only shows on wide screens; phones
 * have the cards, which write the list out, so this needs no drawer.
 */
function RightsSummary({ flags }: { flags: string }) {
	const { allows, root } = parseStaffFlags(flags);
	const immunity = immunitySummary(flags);
	const name = staffRightsName(flags);
	return (
		<Popover>
			<PopoverTrigger
				className="rounded-sm text-left underline decoration-muted-foreground decoration-dotted underline-offset-4 outline-none hover:decoration-foreground focus-visible:ring-2 focus-visible:ring-ring"
				openOnHover
			>
				{name}
			</PopoverTrigger>
			<PopoverContent align="start" className="p-3">
				<PopoverTitle>{name}</PopoverTitle>
				{root || allows.length === 0 ? (
					<p>{staffFlagsSummary(flags)}</p>
				) : (
					<ul className="list-disc space-y-0.5 pl-4">
						{allows.map((a) => (
							<li key={a.letter}>{a.label}</li>
						))}
					</ul>
				)}
				{immunity ? (
					<p className="text-muted-foreground text-xs">{immunity}</p>
				) : null}
			</PopoverContent>
		</Popover>
	);
}

/**
 * What the flags allow in words, with the raw string and the servers
 * underneath. `short` (the table) names the rights and keeps the list one
 * hover or tap away.
 */
export function GameRights({
	flags,
	servers,
	short = false,
}: Pick<TeamGrant, "flags" | "servers"> & { short?: boolean }) {
	const choices = useServerChoices();
	if (!flags) {
		return (
			<span className="text-muted-foreground">
				No game server flags on record
			</span>
		);
	}
	const immunity = immunitySummary(flags);
	return (
		<div className="max-w-md whitespace-normal">
			{short ? (
				<RightsSummary flags={flags} />
			) : (
				<p>{staffFlagsSummary(flags)}</p>
			)}
			<p
				className="text-muted-foreground text-xs tabular-nums"
				title={immunity ?? undefined}
			>
				Flags {flags} on {scopeText(servers, choices.data).toLowerCase()}
			</p>
		</div>
	);
}

/** Two-step sign-in (#484): set up or not. */
export function TwoStep({ on }: { on: boolean }) {
	return (
		<StatusPill tone={on ? "good" : "wait"}>{on ? "Yes" : "No"}</StatusPill>
	);
}

/** The line under the name: "You", or the nickname in the game and the SteamID. */
export function memberSub(member: TeamMember, viewerId: string): ReactNode {
	if (member.id === viewerId) {
		return <NameAndId name="You" steamId={member.steamId} />;
	}
	const nickname = member.grant?.nickname.trim();
	return nickname && nickname !== member.name ? (
		<NameAndId name={`Known as ${nickname}`} steamId={member.steamId} />
	) : (
		member.steamId
	);
}
