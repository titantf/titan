"use client";

import type {
	GuildDetail,
	GuildMemberDto,
	GuildPendingDto,
} from "@hype/contracts/guilds";
import {
	canKickRank,
	GUILD_RANK_LABELS,
	type GuildRank,
	guildCan,
} from "@hype/contracts/guilds-limits";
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
import { Badge } from "@hype/ui/components/badge";
import { Button } from "@hype/ui/components/button";
import {
	DropdownMenu,
	DropdownMenuContent,
	DropdownMenuItem,
	DropdownMenuTrigger,
} from "@hype/ui/components/dropdown-menu";
import { MoreHorizontalIcon } from "lucide-react";
import { useState } from "react";

import { Num } from "@/components/core/num";
import { PlayerLevel, PlayerRole } from "@/components/player/player-level";
import { PlayerPicture } from "@/components/player/player-picture";
import { CareerLevelChip } from "@/components/rebirth/career-level-chip";
import { RelativeTime } from "@/components/site/relative-time";
import { SIDE_TITLE } from "@/components/site/section-title";
import { PlayerLink } from "@/components/social/profile-hover";
import { api } from "@/lib/api-client";
import { nameColorStyle } from "@/lib/name-color";
import { useGuildAction } from "./use-guild-action";

const RANK_LABELS = GUILD_RANK_LABELS;

const base = (tag: string) => `/api/guilds/${encodeURIComponent(tag)}`;

function Player({
	avatar,
	name,
	nameColor,
	showLevel = false,
	steamId,
}: {
	avatar: string;
	name: string;
	nameColor?: string;
	/** Where the row has no level of its own. */
	showLevel?: boolean;
	steamId: string;
}) {
	return (
		<PlayerLink
			className="flex min-w-0 items-center gap-2 hover:underline"
			steamId={steamId}
		>
			<PlayerPicture className="size-7" player={{ avatar, name, steamId }} />
			<span
				className="truncate font-medium"
				style={nameColorStyle(nameColor ?? "")}
			>
				{name}
			</span>
			{showLevel ? (
				<PlayerLevel marks={false} steamId={steamId} />
			) : (
				<PlayerRole steamId={steamId} />
			)}
		</PlayerLink>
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
					? `${member.name} is now an ${RANK_LABELS.officer}.`
					: `${member.name} is now a ${RANK_LABELS.member}.`,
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
						Make {RANK_LABELS.officer}
					</DropdownMenuItem>
				) : null}
				{canPromote && member.rank === "officer" ? (
					<DropdownMenuItem onClick={() => setRank.mutate("member")}>
						Make {RANK_LABELS.member}
					</DropdownMenuItem>
				) : null}
				{canTransfer ? (
					<DropdownMenuItem onClick={() => onAsk({ kind: "transfer", member })}>
						Make {RANK_LABELS.owner}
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
		{
			success: `Guild handed over. You are an ${RANK_LABELS.officer} now.`,
		}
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
							: `They become the ${RANK_LABELS.owner} and you become an ${RANK_LABELS.officer}. Only the new ${RANK_LABELS.owner} can undo this.`}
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
								showLevel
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
							<span className="flex shrink-0 items-center justify-end gap-1 text-muted-foreground text-xs tabular-nums sm:w-32">
								<CareerLevelChip level={m.level} rebirths={m.rebirths} />
								<span className="max-sm:hidden">
									· <Num value={m.xp} /> XP
								</span>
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
