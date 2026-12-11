"use client";

import { highestRole } from "@hype/auth/role-rank";
import type { StaffRow } from "@hype/contracts/admin";
import { Button } from "@hype/ui/components/button";
import {
	Table,
	TableBody,
	TableCell,
	TableHead,
	TableHeader,
	TableRow,
} from "@hype/ui/components/table";
import { PencilIcon } from "lucide-react";

import { Person } from "@/components/admin/kit/person";
import { StaffTime } from "@/components/admin/kit/staff-time";
import { RolePill, StatusPill } from "@/components/admin/kit/status-pill";
import { Panel } from "@/components/admin/kit/surface";
import { formatNumber } from "@/lib/format";

import { dayCount, roleEnd } from "./people-format";
import { immunitySummary, staffFlagsSummary } from "./sourcemod-flags";

/** The team in the order it is shown: owners first. */
export const TEAM_GROUPS = [
	{ empty: "No owners.", role: "root", title: "Owners" },
	{ empty: "No admins yet.", role: "admin", title: "Admins" },
	{ empty: "No moderators yet.", role: "mod", title: "Moderators" },
] as const;

/** When the role ends: "Permanent", or the UTC date with the days left. */
function RoleEnds({ expiresAt }: { expiresAt: string | null }) {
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
				<span className="text-muted-foreground block text-xs">
					{dayCount(end.daysLeft)} left
				</span>
			) : null}
			{end.kind === "ended" ? <StatusPill>Ended</StatusPill> : null}
		</div>
	);
}

/** What the flags allow in words, with the raw string small underneath. */
function GameRights({ flags }: { flags: string }) {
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
			<p>{staffFlagsSummary(flags)}</p>
			<p
				className="text-muted-foreground text-xs tabular-nums"
				title={immunity ?? undefined}
			>
				Flags {flags}
			</p>
		</div>
	);
}

function memberSub(member: StaffRow): string {
	const nickname = member.nickname.trim();
	return nickname && nickname !== member.name
		? `Known as ${nickname} · ${member.steamId}`
		: member.steamId;
}

function TeamTable({
	title,
	members,
	viewerId,
	onEdit,
}: {
	title: string;
	members: StaffRow[];
	viewerId: string;
	onEdit: (member: StaffRow) => void;
}) {
	return (
		<Table aria-label={title}>
			<TableHeader>
				<TableRow>
					<TableHead className="pl-3">Member</TableHead>
					<TableHead className="hidden sm:table-cell">Role</TableHead>
					<TableHead className="hidden lg:table-cell">
						On the game servers
					</TableHead>
					<TableHead>Role ends</TableHead>
					<TableHead className="w-14 pr-3">
						<span className="sr-only">Edit</span>
					</TableHead>
				</TableRow>
			</TableHeader>
			<TableBody>
				{members.map((m) => (
					<TableRow key={m.id}>
						<TableCell className="pl-3">
							<Person
								avatar={m.image}
								className="max-w-44 sm:max-w-64"
								id={m.id}
								name={m.name}
								sub={memberSub(m)}
							/>
						</TableCell>
						<TableCell className="hidden sm:table-cell">
							<RolePill role={highestRole(m.role)} />
						</TableCell>
						<TableCell className="hidden lg:table-cell">
							<GameRights flags={m.flags} />
						</TableCell>
						<TableCell>
							<RoleEnds expiresAt={m.expiresAt} />
						</TableCell>
						<TableCell className="pr-3 text-right">
							{m.id === viewerId ? (
								<span className="text-muted-foreground text-xs">You</span>
							) : (
								<Button
									aria-label={`Edit ${m.name}`}
									onClick={() => onEdit(m)}
									size="icon-sm"
									variant="ghost"
								>
									<PencilIcon />
								</Button>
							)}
						</TableCell>
					</TableRow>
				))}
			</TableBody>
		</Table>
	);
}

/**
 * The team under three headings: Owners, Admins, Moderators, each with a
 * count. `members` arrive searched and sorted; while a search is on
 * (`searching`), the counts are the matches and groups without one are left out.
 */
export function TeamGroups({
	members,
	searching,
	viewerId,
	onEdit,
}: {
	members: StaffRow[];
	searching: boolean;
	viewerId: string;
	onEdit: (member: StaffRow) => void;
}) {
	return (
		<>
			{TEAM_GROUPS.map((group) => {
				const inGroup = members.filter(
					(m) => highestRole(m.role) === group.role
				);
				if (searching && inGroup.length === 0) {
					return null;
				}
				return (
					<section className="space-y-2" key={group.role}>
						<h2 className="flex items-center gap-2 text-base font-semibold">
							{group.title}
							<span className="bg-tint text-muted-foreground rounded-full px-2 py-0.5 text-xs font-medium tabular-nums">
								{formatNumber(inGroup.length)}
							</span>
						</h2>
						{inGroup.length === 0 ? (
							<p className="bg-card text-muted-foreground rounded-xl px-4 py-3 text-sm">
								{group.empty}
							</p>
						) : (
							<Panel flush>
								<TeamTable
									members={inGroup}
									onEdit={onEdit}
									title={group.title}
									viewerId={viewerId}
								/>
							</Panel>
						)}
					</section>
				);
			})}
		</>
	);
}
