"use client";

import { Badge } from "@hype/ui/components/badge";
import { Button } from "@hype/ui/components/button";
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

import { RelativeTime } from "@/components/site/relative-time";
import { PlayerLink } from "@/components/social/profile-hover";
import { isTfClass } from "@/lib/class-avatar";

import type { Row } from "./browser-model";
import { FavoriteStar } from "./favorite-toggle";
import { coverOf } from "./modes";
import { PingMeter } from "./ping-meter";
import { ClassIcon } from "./player-faces";
import { SeatMeter } from "./seat-meter";
import { ConnectButton, CopyAddressButton } from "./server-actions";
import { ServerInfoButton } from "./server-info";
import type { LivePlayer } from "./types";
import type { ListFavorites } from "./use-favorites";
import { serverHref, serverName } from "./utils";

/** Faces shown before the rest fold into "+N". */
const MAX_FACES = 9;

/** Column template shared by the rows and the list header (md and up). */
export const ROW_GRID = "md:grid-cols-[minmax(0,1fr)_11.5rem_6.5rem_auto]";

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
		<PlayerLink
			aria-label={player.name}
			className="class-face"
			data-team={player.team}
			steamId={player.steamId}
		>
			{player.team === "spectator" || !isTfClass(player.className) ? (
				<EyeIcon className="m-auto size-3" />
			) : (
				<ClassIcon className="size-full" tfClass={player.className} />
			)}
		</PlayerLink>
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

/** The map's picture, else its mode's cover (modes.ts `coverOf`). */
function Cover({ src, dead }: { src: string; dead: boolean }) {
	return (
		// biome-ignore lint/performance/noImgElement: staff thumbnails live on any https host staff choose
		<img
			alt=""
			className={cn(
				"hidden aspect-video w-16 shrink-0 rounded-md bg-muted object-cover sm:block",
				dead && "opacity-50 grayscale"
			)}
			decoding="async"
			height={36}
			loading="lazy"
			src={src}
			width={64}
		/>
	);
}

/** One server: where, what is on, who is on it, your ping, and the way in. */
export function ServerRow({
	row,
	onPick,
	thumbnails,
	favorites,
}: {
	row: Row;
	/** The lobby: the name puts this server on the stage instead of opening its page. */
	onPick?: (row: Row) => void;
	/** Staff map thumbnails by map (use-map-thumbnails.ts), for the cover. */
	thumbnails?: ReadonlyMap<string, string>;
	/** The player's favourites: a star leads the row (none without). */
	favorites?: ListFavorites;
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
			<div className="flex min-w-0 items-center gap-3 md:order-1">
				{favorites ? (
					<FavoriteStar
						className="-my-1.5 -mr-1.5 -ml-3 md:-mr-1 md:-ml-2"
						on={favorites.ids.has(server.serverId)}
						seed={{ address: server.address, name: serverName(server) }}
						serverId={server.serverId}
						signedIn={favorites.signedIn}
					/>
				) : null}
				<Cover dead={dead} src={coverOf(server, thumbnails)} />
				<div className="min-w-0">
					<div className="flex flex-wrap items-center gap-x-1.5 gap-y-1">
						<Hint
							tip={
								<>
									{place} · server {server.id}
								</>
							}
						>
							<span className="rounded bg-tint-strong px-1.5 py-0.5 font-semibold text-[11px] leading-none">
								{server.countryId}
							</span>
						</Hint>
						{s?.locked ? (
							<Hint tip="This server is locked with a password">
								<LockIcon className="size-3.5 text-warning" />
							</Hint>
						) : null}
						{onPick ? (
							<button
								className="min-w-0 max-w-full truncate rounded-sm text-left font-medium text-[15px] outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring"
								onClick={() => onPick(row)}
								type="button"
							>
								{serverName(server)}
							</button>
						) : (
							<Link
								className="min-w-0 max-w-full truncate font-medium text-[15px] hover:underline"
								href={serverHref(server) as Route}
							>
								{serverName(server)}
							</Link>
						)}
						<Badges row={row} />
					</div>
					{s ? (
						<p className="truncate text-muted-foreground text-xs">
							<Link
								className="hover:text-foreground hover:underline"
								href={`/maps/${encodeURIComponent(s.map)}` as Route}
							>
								{s.mapName}
							</Link>
							{[mission, wave, s.status]
								.filter(Boolean)
								.map((part) => ` · ${part}`)
								.join("")}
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
				</div>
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
			<span>Players</span>
			<span>Your ping</span>
			<span />
		</div>
	);
}
