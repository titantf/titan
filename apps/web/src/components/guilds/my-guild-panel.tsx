"use client";

import type { MyGuildPending, MyGuilds } from "@hype/contracts/guilds";
import { Button } from "@hype/ui/components/button";
import type { Route } from "next";
import Link from "next/link";

import { RelativeTime } from "@/components/site/relative-time";
import { SteamSignInButton } from "@/components/site/steam-sign-in-button";
import { api } from "@/lib/api-client";

import { CreateGuildDialog } from "./create-guild-dialog";
import { GuildEmblem } from "./emblem";
import { GuildEst } from "./guild-est";
import { useGuildAction } from "./use-guild-action";

const RANK_LABELS = { member: "Member", officer: "Officer", owner: "Owner" };

const guildHref = (tag: string) =>
	`/guilds/${encodeURIComponent(tag)}` as Route;

function PendingRow({ row }: { row: MyGuildPending }) {
	const accept = useGuildAction(
		() => api.post(`/api/guilds/${encodeURIComponent(row.guild.tag)}/join`),
		{ success: `You joined [${row.guild.tag}].` }
	);
	const drop = useGuildAction(
		() =>
			api.delete(`/api/guilds/${encodeURIComponent(row.guild.tag)}/pending`),
		{
			success:
				row.kind === "invite" ? "Invite declined." : "Request withdrawn.",
		}
	);
	const busy = accept.isPending || drop.isPending;
	return (
		<li className="flex flex-wrap items-center gap-3 rounded-lg bg-tint p-3">
			<GuildEmblem
				className="size-8"
				color={row.guild.color}
				emblem={row.guild.emblem}
			/>
			<div className="min-w-0 flex-1">
				<Link
					className="font-medium hover:underline"
					href={guildHref(row.guild.tag)}
				>
					[{row.guild.tag}] {row.guild.name}
				</Link>
				<p className="text-muted-foreground text-xs">
					{row.guild.memberCount}/{row.guild.memberCap} members
					<GuildEst createdAt={row.guild.createdAt} lead=" · " />
					{" · expires "}
					<RelativeTime date={row.expiresAt} />
				</p>
			</div>
			<div className="flex gap-2">
				{row.kind === "invite" ? (
					<Button disabled={busy} onClick={() => accept.mutate()} size="sm">
						Accept
					</Button>
				) : null}
				<Button
					disabled={busy}
					onClick={() => drop.mutate()}
					size="sm"
					variant="outline"
				>
					{row.kind === "invite" ? "Decline" : "Withdraw"}
				</Button>
			</div>
		</li>
	);
}

function PendingList({
	rows,
	title,
}: {
	rows: MyGuildPending[];
	title: string;
}) {
	if (rows.length === 0) {
		return null;
	}
	return (
		<section className="space-y-2">
			<h2 className="font-medium text-sm">{title}</h2>
			<ul className="space-y-1">
				{rows.map((row) => (
					<PendingRow key={row.id} row={row} />
				))}
			</ul>
		</section>
	);
}

/** Top of /guilds: the viewer's guild (or Create), invites and requests. */
export function MyGuildPanel({ mine }: { mine: MyGuilds | null }) {
	if (!mine) {
		return (
			<div className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-tint p-4">
				<p className="text-muted-foreground text-sm">
					Sign in to create or join a guild.
				</p>
				<SteamSignInButton />
			</div>
		);
	}
	const { membership } = mine;
	return (
		<div className="space-y-4">
			{membership ? (
				<div className="flex flex-wrap items-center gap-3 rounded-xl bg-tint p-4">
					<GuildEmblem
						color={membership.guild.color}
						emblem={membership.guild.emblem}
					/>
					<div className="min-w-0 flex-1">
						<p className="text-muted-foreground text-xs">Your guild</p>
						<Link
							className="font-semibold hover:underline"
							href={guildHref(membership.guild.tag)}
						>
							[{membership.guild.tag}] {membership.guild.name}
						</Link>
						<p className="text-muted-foreground text-xs">
							{RANK_LABELS[membership.rank]} · {membership.guild.memberCount}/
							{membership.guild.memberCap} members
							{membership.guild.position
								? ` · #${membership.guild.position}`
								: ""}
							<GuildEst createdAt={membership.guild.createdAt} lead=" · " />
						</p>
					</div>
					<Button
						nativeButton={false}
						render={<Link href={guildHref(membership.guild.tag)} />}
						size="sm"
						variant="outline"
					>
						Open
					</Button>
				</div>
			) : (
				<div className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-tint p-4">
					<p className="text-muted-foreground text-sm">
						You are not in a guild. Join one below or start your own.
					</p>
					<CreateGuildDialog />
				</div>
			)}
			<PendingList rows={mine.invites} title="Invites" />
			<PendingList rows={mine.requests} title="Your join requests" />
		</div>
	);
}
