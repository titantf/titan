"use client";

import type { MyGuildPending, MyGuilds } from "@hype/contracts/guilds";
import { GUILD_RANK_LABELS } from "@hype/contracts/guilds-limits";
import { Button } from "@hype/ui/components/button";
import type { Route } from "next";
import Link from "next/link";

import { GuildBanner } from "@/components/guilds-hq/banner/guild-banner";
import { TagPlate } from "@/components/guilds-hq/parts";
import { RelativeTime } from "@/components/site/relative-time";
import { SectionCount, TodoMark } from "@/components/site/section-count";
import { SteamSignInButton } from "@/components/site/steam-sign-in-button";
import { api } from "@/lib/api-client";

import { CreateGuildDialog } from "./create-guild-dialog";
import { GuildEst } from "./guild-est";
import { useGuildAction } from "./use-guild-action";
import { useJoinGuild } from "./use-join-guild";

const RANK_LABELS = GUILD_RANK_LABELS;

const guildHref = (tag: string) =>
	`/guilds/${encodeURIComponent(tag)}` as Route;

function PendingRow({ row }: { row: MyGuildPending }) {
	const accept = useJoinGuild(row.guild.tag);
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
			<GuildBanner className="h-10 w-7" flag={row.guild} size="sm" />
			<div className="min-w-0 flex-1">
				<Link
					className="font-medium hover:underline"
					href={guildHref(row.guild.tag)}
				>
					[{row.guild.tag}] {row.guild.name}
				</Link>
				<TodoMark
					className="ml-1.5 align-middle"
					id={row.id}
					kinds={["guild-invite"]}
				/>
				<p className="text-muted-foreground text-xs">
					{row.guild.memberCount}/{row.guild.memberCap} members
					<GuildEst createdAt={row.guild.createdAt} lead=" · " />
					{" · expires "}
					<RelativeTime date={row.expiresAt} />
				</p>
			</div>
			<div className="flex gap-2">
				{row.kind === "invite" ? (
					<Button busy={busy} onClick={() => accept.mutate()} size="sm">
						Accept
					</Button>
				) : null}
				<Button
					busy={busy}
					onClick={() => drop.mutate()}
					size="sm"
					variant="secondary"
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
					<GuildBanner className="h-12 w-8" flag={membership.guild} size="sm" />
					<div className="min-w-0 flex-1">
						<p className="text-muted-foreground text-xs">Your guild</p>
						<p className="flex min-w-0 items-center gap-2 py-0.5">
							<TagPlate flag={membership.guild} tag={membership.guild.tag} />
							<Link
								className="truncate font-semibold hover:underline"
								href={guildHref(membership.guild.tag)}
							>
								{membership.guild.name}
							</Link>
						</p>
						<p className="text-muted-foreground text-xs">
							{RANK_LABELS[membership.rank]} · {membership.guild.memberCount} of{" "}
							{membership.guild.memberCap} members
							{membership.guild.position
								? ` · #${membership.guild.position} this season`
								: ""}
							<GuildEst createdAt={membership.guild.createdAt} lead=" · " />
						</p>
					</div>
					<Button
						nativeButton={false}
						render={<Link href={guildHref(membership.guild.tag)} />}
						size="sm"
						variant="secondary"
					>
						Open
						<SectionCount
							kinds={["guild-request"]}
							sections={["guild-contracts", "guild-posts"]}
						/>
					</Button>
				</div>
			) : (
				<div className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-tint p-4">
					<p className="text-muted-foreground text-sm">
						You are not in a guild. Join one or start your own.
					</p>
					<div className="flex flex-wrap gap-2">
						<Button
							nativeButton={false}
							render={<Link href="/guilds/discover" />}
							size="sm"
							variant="secondary"
						>
							Find a guild
						</Button>
						<CreateGuildDialog />
					</div>
				</div>
			)}
			<PendingList rows={mine.invites} title="Invites" />
			<PendingList rows={mine.requests} title="Your join requests" />
		</div>
	);
}
