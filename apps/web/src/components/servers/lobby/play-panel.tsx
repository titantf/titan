"use client";

import type { FavoriteServerDto } from "@hype/contracts/push";
import { seedingTarget } from "@hype/contracts/servers-limits";
import { cn } from "@hype/ui/lib/utils";
import { LoaderCircleIcon, PlayIcon } from "lucide-react";
import { useEffect, useState } from "react";
import { announceJoin } from "@/components/servers/announce-join";
import { SteamSignInButton } from "@/components/site/steam-sign-in-button";
import type { Row } from "../browser-model";
import { SeedingAlertSwitch } from "../favorite-toggle";
import { serverName } from "../utils";
import "@/servers-list.css";

/** Steam takes about this long to bring the game up after a press. */
const JOINING_MS = 10_000;

/**
 * The huge PLAY: joins the server on the stage, and says where that stands.
 * Pressed, it reads Joining while Steam opens; on the server already, Rejoin
 * (the way back after a crash); with no seat free or the server down, that
 * instead of a way in that would fail.
 */
export function PlayButton({
	row,
	playingHere = false,
	className,
}: {
	row: Row;
	/** The player is in game on this server now. */
	playingHere?: boolean;
	className?: string;
}) {
	const name = serverName(row.server);
	const { serverId } = row.server;
	const [joining, setJoining] = useState<string | null>(null);
	useEffect(() => {
		if (joining === null) {
			return;
		}
		const timer = setTimeout(() => setJoining(null), JOINING_MS);
		return () => clearTimeout(timer);
	}, [joining]);
	if (!row.server.state) {
		return (
			<span className={cn("lobby-play", className)} data-off="">
				Down right now
			</span>
		);
	}
	if (row.occupancy === "full" && !playingHere) {
		return (
			<span className={cn("lobby-play", className)} data-off="">
				Full right now
			</span>
		);
	}
	// Another server picked meanwhile is not the one being joined.
	const busy = joining === serverId && !playingHere;
	const word = playingHere ? "Rejoin" : "Play";
	const label = busy ? "Joining" : word;
	return (
		<a
			aria-label={busy ? `Joining ${name}` : `${word} on ${name}`}
			className={cn("lobby-play", className)}
			data-joining={busy ? "" : undefined}
			href={row.server.connectUrl}
			onClick={(event) => {
				if (announceJoin(event)) {
					setJoining(serverId);
				}
			}}
		>
			{busy ? (
				<LoaderCircleIcon
					aria-hidden="true"
					className="size-7 animate-spin motion-reduce:animate-none"
				/>
			) : (
				<PlayIcon aria-hidden="true" className="size-7 fill-current" />
			)}
			{label}
		</a>
	);
}

/** The seeding numbers, from the one rule the game servers follow. */
const SEED_MVM = seedingTarget("", ["mvm"]);
const SEED_OTHER = seedingTarget("", []);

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
				until it has {SEED_OTHER} players ({SEED_MVM} for Mann vs. Machine),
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
						<li key={row.server.serverId}>
							<p className="wrap-anywhere mb-1.5 font-semibold text-sm">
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
