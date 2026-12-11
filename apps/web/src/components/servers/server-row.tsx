"use client";

import { Avatar, AvatarImage } from "@hype/ui/components/avatar";
import { Badge } from "@hype/ui/components/badge";
import { Button } from "@hype/ui/components/button";
import {
	HoverCard,
	HoverCardContent,
	HoverCardTrigger,
} from "@hype/ui/components/hover-card";
import {
	Tooltip,
	TooltipContent,
	TooltipTrigger,
} from "@hype/ui/components/tooltip";
import { cn } from "@hype/ui/lib/utils";
import { ArrowUpRightIcon, EyeIcon, LockIcon, StarIcon } from "lucide-react";
import type { Route } from "next";
import Link from "next/link";
import type { ReactNode } from "react";

import { ClassAvatarFallback } from "@/components/core/class-avatar";
import { profileHref } from "@/components/core/user-chip";
import { RelativeTime } from "@/components/site/relative-time";
import { smallAvatar } from "@/lib/avatar";
import { isTfClass } from "@/lib/class-avatar";
import { formatNumber } from "@/lib/format";

import type { Row } from "./browser-model";
import { PingMeter } from "./ping-meter";
import { ClassIcon, PlusBadge } from "./player-faces";
import { SeatMeter } from "./seat-meter";
import { ConnectButton, CopyAddressButton } from "./server-actions";
import { ServerInfoButton } from "./server-info";
import type { LivePlayer } from "./types";
import { serverHref, serverName, titleCase } from "./utils";

/** Faces shown before the rest fold into "+N". */
const MAX_FACES = 9;

/** Column template shared by the rows and the list header (md and up). */
export const ROW_GRID =
	"md:grid-cols-[3.25rem_minmax(0,1fr)_11.5rem_5.25rem_auto] lg:grid-cols-[3.25rem_minmax(0,1.5fr)_minmax(0,1fr)_12.5rem_5.5rem_auto]";

function Hint({ children, tip }: { children: ReactNode; tip: ReactNode }) {
	return (
		<Tooltip>
			<TooltipTrigger render={<span className="inline-flex shrink-0" />}>
				{children}
			</TooltipTrigger>
			<TooltipContent>{tip}</TooltipContent>
		</Tooltip>
	);
}

function Face({ player }: { player: LivePlayer }) {
	return (
		<HoverCard>
			<HoverCardTrigger
				render={
					<Link
						aria-label={player.name}
						className="class-face"
						data-team={player.team}
						href={profileHref(player.steamId)}
						prefetch={false}
					/>
				}
			>
				{player.team === "spectator" || !isTfClass(player.className) ? (
					<EyeIcon className="m-auto size-3" />
				) : (
					<ClassIcon className="size-full" tfClass={player.className} />
				)}
			</HoverCardTrigger>
			<HoverCardContent className="w-60">
				<div className="flex items-center gap-3">
					<Avatar>
						<AvatarImage alt="" src={smallAvatar(player.avatar)} />
						<ClassAvatarFallback seed={player.name} />
					</Avatar>
					<div className="min-w-0 space-y-0.5 text-xs">
						<div className="flex items-center gap-1.5 font-medium text-sm">
							<span className="truncate">{player.name}</span>
							{player.plus ? <PlusBadge /> : null}
						</div>
						<div className="text-muted-foreground">
							Lvl {formatNumber(player.level)} · {titleCase(player.className)} ·{" "}
							{player.team === "spectator"
								? "Spectating"
								: player.team.toUpperCase()}
						</div>
						<div className="text-muted-foreground">
							{player.country ? `${player.country.toUpperCase()} · ` : ""}
							Session: {formatNumber(player.sessionMinutes)}m
						</div>
					</div>
				</div>
			</HoverCardContent>
		</HoverCard>
	);
}

function Faces({ players }: { players: LivePlayer[] }) {
	if (players.length === 0) {
		return null;
	}
	const shown = players.slice(0, MAX_FACES);
	const more = players.length - shown.length;
	return (
		<div className="hidden items-center md:flex">
			{shown.map((p) => (
				<Face key={p.steamId} player={p} />
			))}
			{more > 0 ? (
				<span className="ml-1.5 text-muted-foreground text-xs tabular-nums">
					+{more}
				</span>
			) : null}
		</div>
	);
}

function Seats({ row }: { row: Row }) {
	const { humans, connecting, bots, slots, occupancy } = row;
	const full = occupancy === "full";
	let note: string | null = null;
	if (full) {
		note = "Full";
	} else if (connecting > 0) {
		note = `${connecting} joining`;
	} else if (bots > 0) {
		note = `${bots} ${bots === 1 ? "bot" : "bots"}`;
	}
	return (
		<div className="min-w-0 space-y-1.5">
			<div className="flex items-baseline justify-between gap-2 text-sm tabular-nums">
				<span className="whitespace-nowrap">
					<span className="font-semibold">{humans}</span>
					<span className="text-muted-foreground"> / {slots}</span>
				</span>
				{note ? (
					<span
						className={cn(
							"truncate text-xs",
							full ? "font-medium text-foreground" : "text-muted-foreground"
						)}
					>
						{note}
					</span>
				) : null}
			</div>
			<SeatMeter row={row} tone="mode" />
			<Faces players={row.server.players} />
		</div>
	);
}

function Badges({ row }: { row: Row }) {
	const s = row.server.state;
	return (
		<>
			{row.server.featured ? (
				<Hint tip="Featured server">
					<StarIcon className="size-3.5 fill-current text-warning" />
				</Hint>
			) : null}
			{row.kinds.includes("new") ? (
				<Badge className="shrink-0" variant="secondary">
					New
				</Badge>
			) : null}
			{row.server.dailyRaid ? (
				<Hint tip="Today's daily raid gamemode: double gems and experience points.">
					<Badge className="bg-brand/20 text-foreground" variant="secondary">
						Daily raid 2X
					</Badge>
				</Hint>
			) : null}
			{s?.seeding ? (
				<Hint tip="Seeding: few players on it, so everyone earns 50% more XP.">
					<Badge
						className={cn(row.humans === 0 && "opacity-60")}
						variant="outline"
					>
						+50% XP
					</Badge>
				</Hint>
			) : null}
		</>
	);
}

/** One server: where, what is on, who is on it, your ping, and the way in. */
export function ServerRow({
	row,
	onPick,
}: {
	row: Row;
	/** The lobby: the name puts this server on the stage instead of opening its page. */
	onPick?: (row: Row) => void;
}) {
	const { server } = row;
	const s = server.state;
	const dead = !s;
	const wave =
		s && (s.currentWave !== 0 || s.totalWaves !== 0)
			? `Wave ${s.currentWave} / ${s.totalWaves}`
			: "";
	const mission = s?.mission ? s.missionName : "";
	const place = row.location?.label ?? server.countryId;
	return (
		<li
			className={cn(
				"server-row grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-2.5 px-4 py-3 md:gap-x-4",
				ROW_GRID,
				dead && "text-muted-foreground"
			)}
			data-mode={row.mode.key}
		>
			<Tooltip>
				<TooltipTrigger
					render={<span className="hidden flex-col leading-tight md:flex" />}
				>
					<span className="font-semibold text-sm">{server.countryId}</span>
					<span className="text-muted-foreground text-xs tabular-nums">
						#{server.id}
					</span>
				</TooltipTrigger>
				<TooltipContent>
					{place} · server {server.id}
				</TooltipContent>
			</Tooltip>

			<div className="min-w-0 md:order-1">
				<div className="flex items-center gap-1.5">
					<span className="shrink-0 rounded bg-tint-strong px-1.5 py-0.5 font-semibold text-[11px] leading-none md:hidden">
						{server.countryId}
					</span>
					{s?.locked ? (
						<Hint tip="This server is locked with a password">
							<LockIcon className="size-3.5 text-warning" />
						</Hint>
					) : null}
					{onPick ? (
						<button
							className="truncate rounded-sm text-left font-medium text-[15px] outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring"
							onClick={() => onPick(row)}
							type="button"
						>
							{serverName(server)}
						</button>
					) : (
						<Link
							className="truncate font-medium text-[15px] hover:underline"
							href={serverHref(server) as Route}
						>
							{serverName(server)}
						</Link>
					)}
					<Badges row={row} />
				</div>
				{s ? (
					<p className="truncate text-muted-foreground text-xs lg:hidden">
						{[s.mapName, mission, wave, s.status].filter(Boolean).join(" · ")}
					</p>
				) : (
					<p className="truncate text-xs">
						Offline
						{server.lastHeartbeatAt ? (
							<>
								{" "}
								· last seen <RelativeTime date={server.lastHeartbeatAt} />
							</>
						) : null}
					</p>
				)}
				{s?.status ? (
					<p className="hidden truncate text-muted-foreground text-xs lg:block">
						{s.status}
					</p>
				) : null}
			</div>

			<div className="order-2 hidden min-w-0 lg:block">
				{s ? (
					<>
						<Link
							className="block truncate text-sm hover:underline"
							href={`/maps/${encodeURIComponent(s.map)}` as Route}
						>
							{s.mapName}
						</Link>
						{mission || wave ? (
							<p className="truncate text-muted-foreground text-xs">
								{[mission, wave].filter(Boolean).join(" · ")}
							</p>
						) : null}
					</>
				) : null}
			</div>

			<div className="md:order-4">
				{dead ? null : (
					<PingMeter className="justify-end md:justify-start" ping={row.ping} />
				)}
			</div>

			<div className="min-w-0 md:order-3">
				{dead ? null : <Seats row={row} />}
			</div>

			<div className="flex items-center justify-end gap-1 md:order-5">
				<ConnectButton
					href={server.connectUrl}
					label={server.alias || server.address}
					size="sm"
					text="Join"
				/>
				<CopyAddressButton address={server.address} />
				{onPick ? (
					<Button
						aria-label={`Open the page of ${serverName(server)}`}
						nativeButton={false}
						render={<Link href={serverHref(server) as Route} />}
						size="icon-xs"
						variant="ghost"
					>
						<ArrowUpRightIcon />
					</Button>
				) : (
					<ServerInfoButton server={server} />
				)}
			</div>
		</li>
	);
}

/** The column names above the rows (md and up; a phone row labels itself). */
export function ServerListHeader() {
	return (
		<div
			aria-hidden="true"
			className={cn(
				"hidden items-center gap-x-4 px-4 pt-3 pb-1 font-medium text-muted-foreground text-xs md:grid",
				ROW_GRID
			)}
		>
			<span>Server</span>
			<span>Gamemode</span>
			<span className="hidden lg:block">Map</span>
			<span>Players</span>
			<span>Your ping</span>
			<span />
		</div>
	);
}
