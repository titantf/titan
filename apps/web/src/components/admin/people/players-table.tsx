"use client";

import type { AdminUserRow } from "@hype/contracts/admin";
import {
	Table,
	TableBody,
	TableCell,
	TableHead,
	TableHeader,
	TableRow,
} from "@hype/ui/components/table";
import { useRouter } from "next/navigation";
import type { MouseEvent } from "react";

import { NameAndId } from "@/components/admin/kit/name-and-id";
import { Person, staffPlayerHref } from "@/components/admin/kit/person";
import { StaffTime } from "@/components/admin/kit/staff-time";
import { RolePill, StatusPill } from "@/components/admin/kit/status-pill";
import { formatViewerDate } from "@/lib/utc";

import { joinDate, plusState } from "./people-format";

/**
 * "Active", or "Banned until 1 Dec 2026" / "Banned for good". On a phone the
 * pill says "Banned" and the rest goes on the line under it.
 */
function BanPill({ user }: { user: AdminUserRow }) {
	if (!user.banned) {
		return <span className="text-muted-foreground">Active</span>;
	}
	const rest = user.banExpires
		? `until ${formatViewerDate(user.banExpires)}`
		: "for good";
	return (
		<span>
			<StatusPill tone="bad">
				Banned
				<span className="hidden sm:inline">{rest}</span>
			</StatusPill>
			<span className="mt-0.5 block text-muted-foreground text-xs sm:hidden">
				{rest}
			</span>
		</span>
	);
}

function PlayerRow({ user }: { user: AdminUserRow }) {
	const router = useRouter();
	const plus = plusState(user);
	const hasPlus = plus.kind === "active" || plus.kind === "lifetime";
	// The name is the link (keyboard, screen readers, middle click); a click
	// anywhere else on the row is a shortcut to the same page.
	const open = (e: MouseEvent<HTMLTableRowElement>) => {
		if ((e.target as HTMLElement).closest("a, button")) {
			return;
		}
		if (e.metaKey || e.ctrlKey) {
			window.open(staffPlayerHref(user.id), "_blank", "noopener");
			return;
		}
		router.push(staffPlayerHref(user.id));
	};
	return (
		<TableRow className="cursor-pointer" onClick={open}>
			<TableCell className="pl-3">
				<Person
					avatar={user.avatar}
					className="max-w-44 sm:max-w-64"
					id={user.id}
					name={user.name || "No name"}
					steamId={user.steamId}
					sub={
						user.username ? (
							<NameAndId name={`@${user.username}`} steamId={user.steamId} />
						) : (
							user.steamId
						)
					}
				/>
			</TableCell>
			<TableCell className="hidden sm:table-cell">
				<RolePill role={user.role} />
			</TableCell>
			<TableCell>
				<div className="flex flex-wrap items-center gap-1.5">
					{user.role === "user" ? null : (
						<span className="sm:hidden">
							<RolePill role={user.role} />
						</span>
					)}
					<BanPill user={user} />
					{hasPlus ? <StatusPill tone="accent">Titan+</StatusPill> : null}
				</div>
			</TableCell>
			<TableCell className="hidden md:table-cell">
				<StaffTime date={user.lastSeenWebAt} />
			</TableCell>
			<TableCell className="hidden pr-3 lg:table-cell">
				<StaffTime
					date={joinDate(user.joinedAt, user.createdAt)}
					dateOnly
					empty="Unknown"
				/>
			</TableCell>
		</TableRow>
	);
}

/**
 * The players table. On a phone: the player and the status (role, ban,
 * Titan Plus); last seen and joined appear from the tablet width up.
 */
export function PlayersTable({ items }: { items: AdminUserRow[] }) {
	return (
		<Table aria-label="Players">
			<TableHeader>
				<TableRow>
					<TableHead className="pl-3">Player</TableHead>
					<TableHead className="hidden sm:table-cell">Role</TableHead>
					<TableHead>Status</TableHead>
					<TableHead className="hidden md:table-cell">Last seen</TableHead>
					<TableHead className="hidden pr-3 lg:table-cell">Joined</TableHead>
				</TableRow>
			</TableHeader>
			<TableBody>
				{items.map((u) => (
					<PlayerRow key={u.id} user={u} />
				))}
			</TableBody>
		</Table>
	);
}
