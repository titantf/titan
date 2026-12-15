"use client";

import type { FavoriteServerDto } from "@hype/contracts/push";
import { seedingTarget } from "@hype/contracts/servers-limits";
import { cn } from "@hype/ui/lib/utils";
import { ArrowDownIcon, DicesIcon, PlayIcon } from "lucide-react";
import type { Route } from "next";
import Link from "next/link";

import { SteamSignInButton } from "@/components/site/steam-sign-in-button";
import { announceJoin } from "../announce-join";
import type { Row } from "../browser-model";
import { SeedingAlertSwitch } from "../favorite-toggle";
import { PingMeter } from "../ping-meter";
import { ModeTag, SeatCount, StatusTag } from "../server-card";
import { serverHref, serverName } from "../utils";

/** Quick join and Change server: under PLAY, and in the phone's bottom bar. */
export function PlayShortcuts({
	quick,
	onChangeServer,
	className,
}: {
	/** The best server for this player now (`bestRow`), if any. */
	quick: Row | null;
	/** Without it there is no Change server (the phone's bar). */
	onChangeServer?: () => void;
	className?: string;
}) {
	return (
		<div className={cn("flex flex-wrap gap-2", className)}>
			{quick ? (
				<a
					aria-label={`Quick join: the best server for you now, ${serverName(quick.server)}`}
					className="lobby-secondary"
					href={quick.server.connectUrl}
					onClick={announceJoin}
				>
					<DicesIcon aria-hidden="true" className="size-4" />
					Quick join
				</a>
			) : null}
			{onChangeServer ? (
				<button
					className="lobby-secondary"
					onClick={onChangeServer}
					type="button"
				>
					<ArrowDownIcon aria-hidden="true" className="size-4" />
					Change server
				</button>
			) : null}
		</div>
	);
}

/** The huge PLAY: joins the server on the stage. */
export function PlayButton({
	row,
	className,
}: {
	row: Row;
	className?: string;
}) {
	const name = serverName(row.server);
	if (!row.server.state) {
		return (
			<span className={cn("lobby-play", className)} data-off="">
				Down right now
			</span>
		);
	}
	return (
		<a
			aria-label={`Play on ${name}`}
			className={cn("lobby-play", className)}
			href={row.server.connectUrl}
			onClick={announceJoin}
		>
			<PlayIcon aria-hidden="true" className="size-7 fill-current" />
			Play
		</a>
	);
}

/**
 * The bottom right of the stage, Fortnite's mode card: the mode and state of
 * the server on the stage, its name and map, the seats, your ping, then PLAY
 * and the two ways to pick another.
 */
export function PlayPanel({
	row,
	quick,
	onChangeServer,
	className,
}: {
	row: Row;
	quick: Row | null;
	onChangeServer: () => void;
	className?: string;
}) {
	const s = row.server.state;
	return (
		<section
			aria-label="Play"
			className={cn("lobby-panel", className)}
			data-mode={row.mode.key}
		>
			<div className="flex flex-wrap items-center gap-1.5">
				<ModeTag row={row} />
				<StatusTag row={row} />
			</div>
			<h2 className="mt-2 line-clamp-2 font-display font-extrabold text-2xl uppercase leading-none">
				{serverName(row.server)}
			</h2>
			<p className="mt-1 truncate text-sm opacity-85">
				{s ? s.mapName : "Map unknown while it is down"}
				{s?.locked ? ". Needs the server password" : ""}
			</p>
			{s ? <SeatCount className="mt-3" row={row} /> : null}
			<div className="mt-2 flex items-center justify-between gap-3 text-sm">
				<PingMeter ping={row.ping} />
				<Link className="lobby-link" href={serverHref(row.server) as Route}>
					Server page
				</Link>
			</div>
			<PlayButton className="mt-4" row={row} />
			<PlayShortcuts
				className="mt-2"
				onChangeServer={onChangeServer}
				quick={quick}
			/>
		</section>
	);
}

/**
 * The phone's play panel: a bar fixed above the site's bottom navigation
 * with the server on the stage in one line, PLAY and Quick join, so a way in
 * is always one tap away.
 */
export function PhoneBar({ row, quick }: { row: Row; quick: Row | null }) {
	return (
		<section
			aria-label="Play"
			className="lobby-phone-bar dark"
			data-mode={row.mode.key}
		>
			<p className="flex min-w-0 items-center gap-2 text-sm">
				<ModeTag row={row} />
				<span className="min-w-0 flex-1 truncate font-semibold">
					{serverName(row.server)}
				</span>
				<span className="shrink-0 tabular-nums opacity-85">
					{row.humans} of {row.slots}
				</span>
			</p>
			<div className="flex items-center gap-2">
				<PlayButton className="flex-1" row={row} />
				<PlayShortcuts className="flex-nowrap" quick={quick} />
			</div>
		</section>
	);
}

/** The seeding numbers, from the one rule the game servers follow. */
const SEED_MVM = seedingTarget("mvm_");
const SEED_OTHER = seedingTarget("");

/**
 * Nothing online: the panel invites players to start a server instead of
 * PLAY. It says how seeding works and offers the alert on Titan's servers,
 * so the player hears when one starts filling.
 */
export function StartServerPanel({
	rows,
	signedIn,
	favorites,
}: {
	/** Titan's registered servers (all down). */
	rows: readonly Row[];
	signedIn: boolean;
	favorites: ReadonlyMap<string, FavoriteServerDto>;
}) {
	const offer = rows.slice(0, 3);
	return (
		<section aria-label="Start a server" className="lobby-panel">
			<h2 className="font-display font-extrabold text-3xl uppercase leading-none">
				Start a server
			</h2>
			<p className="mt-2 text-sm leading-relaxed opacity-90">
				No game server is up right now. Be the first on one when it starts:
				until it has {SEED_OTHER} players ({SEED_MVM} on Mann vs. Machine maps),
				everyone on it earns 50% more XP.
			</p>
			{rows.length === 0 ? (
				<p className="mt-3 text-sm opacity-80">
					Titan has no game servers listed yet. They show here as soon as they
					are.
				</p>
			) : null}
			{offer.length > 0 && signedIn ? (
				<ul className="mt-4 space-y-3">
					{offer.map((row) => (
						<li className="lobby-panel-row" key={row.server.serverId}>
							<p className="mb-1.5 truncate font-semibold text-sm">
								{serverName(row.server)}
							</p>
							<SeedingAlertSwitch
								favorite={favorites.get(row.server.serverId) ?? null}
								serverId={row.server.serverId}
							/>
						</li>
					))}
				</ul>
			) : null}
			{offer.length > 0 && !signedIn ? (
				<div className="mt-4 space-y-2">
					<p className="text-sm opacity-90">
						Sign in to get a notification when a server starts filling.
					</p>
					<SteamSignInButton size="default" />
				</div>
			) : null}
		</section>
	);
}
