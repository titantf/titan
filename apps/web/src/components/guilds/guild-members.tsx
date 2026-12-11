"use client";

import type {
	GuildDetail,
	GuildMemberDto,
	GuildPendingDto,
} from "@hype/contracts/guilds";
import type { GuildRank } from "@hype/contracts/guilds-limits";
import { canKickRank, guildCan } from "@hype/contracts/guilds-limits";
import {
	AlertDialog,
	AlertDialogAction,
	AlertDialogCancel,
	AlertDialogContent,
	AlertDialogDescription,
	AlertDialogFooter,
	AlertDialogHeader,
	AlertDialogTitle,
} from "@hype/ui/components/alert-dialog";
import { Avatar, AvatarImage } from "@hype/ui/components/avatar";
import { Badge } from "@hype/ui/components/badge";
import { Button } from "@hype/ui/components/button";
import {
	DropdownMenu,
	DropdownMenuContent,
	DropdownMenuItem,
	DropdownMenuTrigger,
} from "@hype/ui/components/dropdown-menu";
import { MoreHorizontalIcon } from "lucide-react";
import type { Route } from "next";
import Link from "next/link";
import { useState } from "react";

import { ClassAvatarFallback } from "@/components/core/class-avatar";
import { RelativeTime } from "@/components/site/relative-time";
import { SIDE_TITLE } from "@/components/site/section-title";
import { api } from "@/lib/api-client";
import { smallAvatar } from "@/lib/avatar";
import { formatNumber } from "@/lib/format";
import { nameColorStyle } from "@/lib/name-color";

import { useGuildAction } from "./use-guild-action";

const RANK_LABELS: Record<GuildRank, string> = {
	member: "Member",
	officer: "Officer",
	owner: "Owner",
};

const base = (tag: string) => `/api/guilds/${encodeURIComponent(tag)}`;

function Player({
	avatar,
	name,
	nameColor,
	steamId,
}: {
	avatar: string;
	name: string;
	nameColor?: string;
	steamId: string;
}) {
	return (
		<Link
			className="flex min-w-0 items-center gap-2 hover:underline"
			href={`/u/${steamId}` as Route}
			prefetch={false}
		>
			<Avatar className="size-7">
				{avatar ? <AvatarImage alt="" src={smallAvatar(avatar)} /> : null}
				<ClassAvatarFallback seed={name} />
			</Avatar>
			<span
				className="truncate font-medium"
				style={nameColorStyle(nameColor ?? "")}
			>
				{name}
			</span>
		</Link>
	);
}

type Pending = { kind: "kick" | "transfer"; member: GuildMemberDto } | null;

function MemberMenu({
	member,
	onAsk,
	tag,
	viewerRank,
}: {
	member: GuildMemberDto;
	onAsk: (p: Pending) => void;
	tag: string;
	viewerRank: GuildRank | null;
}) {
	const setRank = useGuildAction(
		(rank: "officer" | "member") =>
			api.put(`${base(tag)}/members/${member.userId}/rank`, { rank }),
		{
			success: (rank) =>
				rank === "officer"
					? `${member.name} is now an officer.`
					: `${member.name} is now a member.`,
		}
	);
	const canPromote = guildCan(viewerRank, "promote") && member.rank !== "owner";
	const canKick = canKickRank(viewerRank, member.rank);
	const canTransfer =
		guildCan(viewerRank, "transfer") && member.rank !== "owner";
	if (!(canPromote || canKick || canTransfer)) {
		return null;
	}
	return (
		<DropdownMenu>
			<DropdownMenuTrigger
				render={
					<Button
						aria-label={`Actions for ${member.name}`}
						size="icon-xs"
						variant="ghost"
					/>
				}
			>
				<MoreHorizontalIcon />
			</DropdownMenuTrigger>
			<DropdownMenuContent align="end">
				{canPromote && member.rank === "member" ? (
					<DropdownMenuItem onClick={() => setRank.mutate("officer")}>
						Make officer
					</DropdownMenuItem>
				) : null}
				{canPromote && member.rank === "officer" ? (
					<DropdownMenuItem onClick={() => setRank.mutate("member")}>
						Make member
					</DropdownMenuItem>
				) : null}
				{canTransfer ? (
					<DropdownMenuItem onClick={() => onAsk({ kind: "transfer", member })}>
						Hand over ownership
					</DropdownMenuItem>
				) : null}
				{canKick ? (
					<DropdownMenuItem
						onClick={() => onAsk({ kind: "kick", member })}
						variant="destructive"
					>
						Remove from guild
					</DropdownMenuItem>
				) : null}
			</DropdownMenuContent>
		</DropdownMenu>
	);
}

function MemberConfirm({
	onClose,
	pending,
	tag,
}: {
	onClose: () => void;
	pending: Pending;
	tag: string;
}) {
	const kick = useGuildAction(
		(userId: string) => api.delete(`${base(tag)}/members/${userId}`),
		{ success: "Member removed." }
	);
	const transfer = useGuildAction(
		(userId: string) => api.post(`${base(tag)}/transfer`, { userId }),
		{ success: "Ownership handed over. You are an officer now." }
	);
	const member = pending?.member;
	const isKick = pending?.kind === "kick";
	return (
		<AlertDialog
			onOpenChange={(open) => (open ? null : onClose())}
			open={Boolean(pending)}
		>
			<AlertDialogContent>
				<AlertDialogHeader>
					<AlertDialogTitle>
						{isKick
							? `Remove ${member?.name ?? ""}?`
							: `Hand [${tag}] to ${member?.name ?? ""}?`}
					</AlertDialogTitle>
					<AlertDialogDescription>
						{isKick
							? "They are told they were removed and can only come back if the guild lets them in again."
							: "They become the owner and you become an officer. Only the new owner can undo this."}
					</AlertDialogDescription>
				</AlertDialogHeader>
				<AlertDialogFooter>
					<AlertDialogCancel>Cancel</AlertDialogCancel>
					<AlertDialogAction
						onClick={() => {
							if (member) {
								(isKick ? kick : transfer).mutate(member.userId);
							}
							onClose();
						}}
						variant={isKick ? "destructive" : "default"}
					>
						{isKick ? "Remove" : "Hand over"}
					</AlertDialogAction>
				</AlertDialogFooter>
			</AlertDialogContent>
		</AlertDialog>
	);
}

function PendingRows({
	rows,
	tag,
	title,
}: {
	rows: GuildPendingDto[];
	tag: string;
	title: string;
}) {
	const accept = useGuildAction(
		(userId: string) => api.post(`${base(tag)}/requests/${userId}/accept`),
		{ success: "Request accepted." }
	);
	const decline = useGuildAction(
		(userId: string) => api.post(`${base(tag)}/requests/${userId}/decline`),
		{ success: "Request declined." }
	);
	const revoke = useGuildAction(
		(userId: string) => api.delete(`${base(tag)}/invites/${userId}`),
		{ success: "Invite withdrawn." }
	);
	if (rows.length === 0) {
		return null;
	}
	const busy = accept.isPending || decline.isPending || revoke.isPending;
	return (
		<section className="space-y-3">
			<h2 className={`flex items-baseline gap-2 ${SIDE_TITLE}`}>
				{title}{" "}
				<span className="font-normal font-sans text-base text-muted-foreground normal-case tabular-nums">
					{rows.length}
				</span>
			</h2>
			<ul className="space-y-1">
				{rows.map((row) => (
					<li
						className="flex flex-wrap items-center gap-3 rounded-xl bg-card p-3"
						key={row.id}
					>
						<div className="min-w-0 flex-1">
							<Player
								avatar={row.player.avatar}
								name={row.player.name}
								steamId={row.player.steamId}
							/>
							<p className="mt-0.5 text-muted-foreground text-xs">
								<RelativeTime date={row.createdAt} />
							</p>
						</div>
						{row.kind === "request" ? (
							<div className="flex gap-2">
								<Button
									disabled={busy}
									onClick={() => accept.mutate(row.player.userId)}
									size="sm"
								>
									Accept
								</Button>
								<Button
									disabled={busy}
									onClick={() => decline.mutate(row.player.userId)}
									size="sm"
									variant="outline"
								>
									Decline
								</Button>
							</div>
						) : (
							<Button
								disabled={busy}
								onClick={() => revoke.mutate(row.player.userId)}
								size="sm"
								variant="outline"
							>
								Withdraw invite
							</Button>
						)}
					</li>
				))}
			</ul>
		</section>
	);
}

/** Member list with rank actions, plus open requests and invites for officers. */
export function GuildMembers({ detail }: { detail: GuildDetail }) {
	const { guild, members, pending, viewer } = detail;
	const [ask, setAsk] = useState<Pending>(null);
	return (
		<div className="space-y-6">
			{pending ? (
				<>
					<PendingRows
						rows={pending.requests}
						tag={guild.tag}
						title="Join requests"
					/>
					<PendingRows
						rows={pending.invites}
						tag={guild.tag}
						title="Open invites"
					/>
				</>
			) : null}
			<section className="space-y-3">
				<h2 className={`flex items-baseline gap-2 ${SIDE_TITLE}`}>
					Members{" "}
					<span className="font-normal font-sans text-base text-muted-foreground normal-case tabular-nums">
						{guild.memberCount}/{guild.memberCap}
					</span>
				</h2>
				<ul className="space-y-1">
					{members.map((m) => (
						<li
							className="flex items-center gap-3 rounded-xl bg-card p-3"
							key={m.userId}
						>
							<div className="min-w-0 flex-1">
								<Player
									avatar={m.avatar}
									name={m.name}
									nameColor={m.nameColor}
									steamId={m.steamId}
								/>
							</div>
							{m.rank === "member" ? null : (
								<Badge variant={m.rank === "owner" ? "default" : "secondary"}>
									{RANK_LABELS[m.rank]}
								</Badge>
							)}
							<span className="hidden w-28 text-right text-muted-foreground text-xs tabular-nums sm:inline">
								Lv {m.level} · {formatNumber(m.xp)} XP
							</span>
							<MemberMenu
								member={m}
								onAsk={setAsk}
								tag={guild.tag}
								viewerRank={viewer.rank}
							/>
						</li>
					))}
				</ul>
			</section>
			<MemberConfirm
				onClose={() => setAsk(null)}
				pending={ask}
				tag={guild.tag}
			/>
		</div>
	);
}
