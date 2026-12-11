"use client";

import type { FavoriteServerDto } from "@hype/contracts/push";
import { cn } from "@hype/ui/lib/utils";
import {
	CircleDotIcon,
	FlameIcon,
	LockIcon,
	PowerOffIcon,
	SproutIcon,
	UsersIcon,
	ZapIcon,
} from "lucide-react";
import type { Route } from "next";
import Link from "next/link";
import type { ComponentType } from "react";

import { countLabel } from "@/lib/format";
import { announceJoin } from "./announce-join";
import type { Row } from "./browser-model";
import { FavoriteButton } from "./favorite-toggle";
import { PingBars, pingSentence } from "./ping-meter";
import { FaceStack } from "./player-faces";
import { SeatMeter } from "./seat-meter";
import type { StatusKind } from "./server-status";
import { cardFacts, statusOf } from "./server-status";
import { flagEmoji, serverHref, serverName } from "./utils";

const STATUS_ICON: Record<StatusKind, ComponentType<{ className?: string }>> = {
	almostFull: FlameIcon,
	down: PowerOffIcon,
	empty: CircleDotIcon,
	full: UsersIcon,
	live: CircleDotIcon,
	locked: LockIcon,
	seeding: SproutIcon,
};

/** The mode tag on a cover: a small fill in the mode's colour. */
export function ModeTag({ row, className }: { row: Row; className?: string }) {
	return (
		<span className={cn("mode-tag", className)} data-mode={row.mode.key}>
			{row.mode.label}
		</span>
	);
}

/** The status word with its mark, for a cover card and the play panel. */
export function StatusTag({
	row,
	className,
}: {
	row: Row;
	className?: string;
}) {
	const status = statusOf(row);
	const Icon = STATUS_ICON[status.kind];
	return (
		<span className={cn("status-tag", className)} data-status={status.kind}>
			<Icon aria-hidden="true" className="size-3" />
			{status.label}
		</span>
	);
}

/** "12 of 24" with the seat meter in the mode's colour. */
export function SeatCount({
	row,
	className,
}: {
	row: Row;
	className?: string;
}) {
	return (
		<span className={cn("flex items-center gap-2", className)}>
			<SeatMeter className="flex-1" row={row} tone="mode" />
			<span className="shrink-0 text-xs tabular-nums">
				<span className="font-semibold">{row.humans}</span>
				<span className="opacity-75"> of {row.slots}</span>
			</span>
		</span>
	);
}

/**
 * One server as a cover: the art of the map it runs, the mode, the name and
 * map, the seats in the mode's colour, a few faces of the people on it, your
 * ping and the heart. A press puts it on the lobby stage (`onPick`); hover or
 * keyboard focus lifts it and shows Join, two more facts and a link to its
 * page. The daily raid gets its own frame. Styles: servers-lobby.css.
 */
export function ServerCard({
	row,
	cover,
	favorite,
	signedIn,
	arrived = false,
	onPick,
}: {
	row: Row;
	cover: string;
	favorite: FavoriteServerDto | null;
	signedIn: boolean;
	/** It came up since the page opened: it slides in. */
	arrived?: boolean;
	onPick: (row: Row) => void;
}) {
	const { server } = row;
	const s = server.state;
	const name = serverName(server);
	const down = !s;
	return (
		<article
			className="server-card"
			data-arrived={arrived ? "" : undefined}
			data-mode={row.mode.key}
			data-raid={server.dailyRaid ? "" : undefined}
			data-status={statusOf(row).kind}
		>
			{/* biome-ignore lint/performance/noImgElement: staff thumbnails live on any host */}
			<img
				alt=""
				className="server-card-cover"
				decoding="async"
				height={720}
				loading="lazy"
				src={cover}
				width={1280}
			/>
			<span aria-hidden="true" className="server-card-scrim" />

			<div className="server-card-top">
				<ModeTag row={row} />
				<StatusTag row={row} />
				{server.dailyRaid ? (
					<span className="raid-tag">
						<ZapIcon aria-hidden="true" className="size-3" />
						Daily raid 2X
					</span>
				) : null}
				{signedIn ? (
					<FavoriteButton
						className="ml-auto"
						favorite={favorite}
						name={name}
						serverId={server.serverId}
					/>
				) : null}
			</div>

			<div className="server-card-body">
				<h3 className="font-display font-extrabold text-lg uppercase leading-tight">
					<button
						className="server-card-pick"
						onClick={() => onPick(row)}
						type="button"
					>
						<span className="line-clamp-2">{name}</span>
						<span className="sr-only">, show it in the lobby</span>
					</button>
				</h3>
				<p className="truncate text-sm opacity-85">
					<span aria-hidden="true">
						{flagEmoji(server.flagId || server.countryId)}{" "}
					</span>
					{s ? s.mapName : "Map unknown while it is down"}
				</p>
				{down ? null : <SeatCount className="mt-1" row={row} />}
				<div className="flex min-h-6 items-center gap-2">
					<FaceStack
						label={`${countLabel(server.players.length, "player")} on it`}
						max={4}
						players={server.players}
					/>
					{row.ping.state === "ok" ? (
						<span className="ml-auto flex items-center gap-1.5 text-xs tabular-nums">
							<PingBars ping={row.ping} />
							{row.ping.ms} ms
							<span className="sr-only">{pingSentence(row.ping)}</span>
						</span>
					) : null}
				</div>
				<div className="server-card-more">
					<ul className="flex flex-wrap gap-x-3 text-xs opacity-85">
						{cardFacts(row).map((fact) => (
							<li key={fact}>{fact}</li>
						))}
					</ul>
					<div className="flex items-center gap-2">
						{down ? null : (
							<a
								className="lobby-join"
								href={server.connectUrl}
								onClick={announceJoin}
							>
								Join
								<span className="sr-only"> {name}</span>
							</a>
						)}
						<Link className="lobby-link" href={serverHref(server) as Route}>
							Server page
							<span className="sr-only"> of {name}</span>
						</Link>
					</div>
				</div>
			</div>
		</article>
	);
}
