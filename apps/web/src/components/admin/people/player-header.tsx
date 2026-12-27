"use client";

import type { AdminUserDetail } from "@hype/contracts/admin";
import { Button } from "@hype/ui/components/button";
import { ChartColumnIcon, CrownIcon } from "lucide-react";
import type { Route } from "next";
import Link from "next/link";

import {
	PlayerLevel,
	PlayerPicture,
	ReadFlairName,
} from "@/components/admin/kit/player-parts";
import { RolePill, StatusPill } from "@/components/admin/kit/status-pill";
import { Panel } from "@/components/admin/kit/surface";
import { ViewProfileButton } from "@/components/admin/kit/view-profile-button";
import { CopyButton } from "@/components/core/copy-button";

import { dayCount, plusState } from "./people-format";
import type { PlayerAction } from "./player-actions";
import { PlayerActionsMenu } from "./player-actions-menu";

type Detail = AdminUserDetail;

/** Where the player is now ("Playing ..."), or offline. */
function OnlinePill({ profile }: { profile: Detail["profile"] }) {
	return profile?.status ? (
		<StatusPill dot tone="good">
			<span className="max-w-48 truncate">{profile.status}</span>
		</StatusPill>
	) : (
		<StatusPill dot>Offline</StatusPill>
	);
}

function BanPill({ data }: { data: Detail }) {
	if (data.user.banned) {
		return <StatusPill tone="bad">Banned</StatusPill>;
	}
	return data.serverBan ? <StatusPill tone="bad">Game ban</StatusPill> : null;
}

/** Titan Plus as a pill; nothing for players without it. */
function PlusPill({ profile }: { profile: Detail["profile"] }) {
	const plus = profile ? plusState(profile) : null;
	switch (plus?.kind) {
		case "active":
			return (
				<StatusPill tone="accent">
					Titan+, {dayCount(plus.daysLeft)} left
				</StatusPill>
			);
		case "lifetime":
			return <StatusPill tone="accent">Titan+ for life</StatusPill>;
		case "staff":
			return <StatusPill tone="accent">Titan+</StatusPill>;
		default:
			return null;
	}
}

function CopyId({ label, value }: { label: string; value: string }) {
	return (
		<span className="inline-flex min-w-0 items-center gap-1">
			<span className="break-all tabular-nums">
				{label} {value}
			</span>
			<CopyButton label={`Copy ${label}`} size="icon-xs" value={value} />
		</span>
	);
}

function Identity({ data, name }: { data: Detail; name: string }) {
	const { user, profile } = data;
	return (
		<div className="flex min-w-0 items-center gap-4">
			<PlayerPicture
				className="size-16 shrink-0"
				player={{
					avatar: profile?.avatar || user.image,
					name,
					steamId: user.steamId,
				}}
			/>
			<div className="min-w-0 space-y-1.5">
				<div className="flex flex-wrap items-center gap-x-2 gap-y-1">
					<h1 className="min-w-0 break-words font-display font-extrabold text-2xl leading-tight md:text-3xl">
						<ReadFlairName steamId={user.steamId}>{name}</ReadFlairName>
					</h1>
					<PlayerLevel steamId={user.steamId} />
				</div>
				<div className="flex flex-wrap items-center gap-1.5">
					<OnlinePill profile={profile} />
					<BanPill data={data} />
					<PlusPill profile={profile} />
					<RolePill role={user.role} />
				</div>
				<div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-muted-foreground text-sm">
					{user.steamId ? (
						<CopyId label="SteamID" value={user.steamId} />
					) : (
						<span>No SteamID</span>
					)}
					<CopyId label="User ID" value={user.id} />
				</div>
			</div>
		</div>
	);
}

/**
 * The top of a player's staff page (#1702): who it is, how they stand
 * (online, banned, Titan+, role), and the main actions. The ones with
 * consequences are together in the Actions menu.
 */
export function PlayerHeader({
	actions,
	data,
	name,
	onAction,
}: {
	actions: readonly PlayerAction[];
	data: Detail;
	name: string;
	onAction: (action: PlayerAction) => void;
}) {
	const { profile, user } = data;
	const extend = profile ? plusState(profile).kind === "active" : false;
	return (
		<Panel className="flex flex-wrap items-center justify-between gap-x-6 gap-y-4">
			<Identity data={data} name={name} />
			<div className="flex flex-wrap gap-2">
				{actions.includes("grant-plus") ? (
					<Button onClick={() => onAction("grant-plus")}>
						<CrownIcon />
						{extend ? "Extend Titan+" : "Give Titan+"}
					</Button>
				) : null}
				<ViewProfileButton steamId={user.steamId} />
				{user.steamId ? (
					<Button
						nativeButton={false}
						render={<Link href={`/insights?player=${user.steamId}` as Route} />}
						variant="outline"
					>
						<ChartColumnIcon />
						Insights
					</Button>
				) : null}
				<PlayerActionsMenu actions={actions} data={data} onAction={onAction} />
			</div>
		</Panel>
	);
}
