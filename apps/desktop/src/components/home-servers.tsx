import { Flag } from "@hype/site/components/core/flag";
import {
	serverFlag,
	serverPlace,
} from "@hype/site/components/servers/server-place";
import { Button } from "@hype/ui/components/button";
import { Skeleton } from "@hype/ui/components/skeleton";
import { flagFile } from "@hype/ui/lib/flags";
import { cn } from "cn";
import { LockIcon, StarIcon } from "lucide-react";
import { type ReactNode, useState } from "react";

import { useConnection } from "../lib/connection";
import { useCurrentGame } from "../lib/current-game";
import { useFavorites } from "../lib/favorites";
import { formatNumber } from "../lib/format";
import { useIdleBlock } from "../lib/game-run";
import {
	fillOf,
	freeSeats,
	quietServers,
	seatsLeft,
	topServers,
} from "../lib/home";
import { modeArt, serverArt } from "../lib/map-art";
import { TILE_COVER } from "../lib/map-cover";
import type { PingValue } from "../lib/pings";
import { useServerPings } from "../lib/pings";
import { useAccount, useCommand, useServers } from "../lib/queries";
import { connectTarget, serverName } from "../lib/servers";
import { openSitePage } from "../lib/site-pages";
import { errorMessage } from "../lib/tauri";
import type { Server } from "../lib/types";
import { HomeCard, OpenPage } from "./home-card";
import { ServerWant } from "./home-want";
import { RetryButton } from "./load-error";
import { Picture } from "./picture";
import { PingSignal } from "./ping-signal";

const PLACE_CODE = /^[A-Z]{2,3}$/u;

/**
 * Where the server's machine runs ("VA", "DE", "HK"): its registry country
 * code, else its region. The rule of `serverPlaceCode`
 * (@hype/game-contract/server-places), which the launcher does not depend on.
 */
const placeOf = (server: Server) => {
	const country = server.countryId.trim().toUpperCase();
	return PLACE_CODE.test(country) ? country : server.region;
};

/** Its flag, with the place in words on hover; letters where none is known. */
function ServerPlace({ server }: { server: Server }) {
	const flag = serverFlag(server);
	if (!flagFile(flag)) {
		return <span className="shrink-0">{placeOf(server)}</span>;
	}
	const place = serverPlace(server);
	return (
		<span className="shrink-0" title={place}>
			<Flag code={flag} label={place} />
		</span>
	);
}

/**
 * The map's picture. One that does not load (offline, or taken down) gives
 * way to its mode's cover, which ships with the launcher.
 */
function MapArt({ server }: { server: Server }) {
	const [broken, setBroken] = useState<string | null>(null);
	const first = serverArt(server, TILE_COVER);
	const art = first === broken ? modeArt(server) : first;
	return art ? (
		<Picture
			alt=""
			className="size-full object-cover"
			loading="lazy"
			onError={() => setBroken(art)}
			size={[160, 90]}
			src={art}
		/>
	) : null;
}

/**
 * One server: star, map picture, name, then its ping from this PC, map and
 * place, players, Connect. In a narrow card the players move under the name
 * and then the picture goes, so the name always keeps its room (#736). A quiet
 * server has the button of who wants to play (#1922, #2202) in place of the
 * players bar, or under the name in a narrow card.
 */
function ServerRow({
	blocked,
	connect,
	pending,
	ping,
	quiet,
	server,
}: {
	/** Why nothing can be joined now. */
	blocked: string | undefined;
	connect: (address: string) => void;
	pending: boolean;
	ping: PingValue;
	/** Worth waiting for others on. */
	quiet: boolean;
	server: Server;
}) {
	const { isFavorite, toggle, pending: starring } = useFavorites();
	const name = serverName(server);
	const players = server.state?.players ?? 0;
	const slots = server.state?.slots ?? 0;
	// As on titan.tf's Play page: a full server can still be tried.
	const seats = seatsLeft(server);
	const full = seats === "full";
	const kept = seats === "plus" ? `Last ${freeSeats(server)} for Titan+` : null;
	const favourite = isFavorite(server);
	const map = server.state?.mapName || server.state?.map || "-";
	const bar = (
		<div
			aria-hidden="true"
			className="mt-1.5 h-1 overflow-hidden rounded-full bg-muted"
		>
			<div
				className="h-full rounded-full bg-brand"
				style={{ width: `${fillOf(players, slots) * 100}%` }}
			/>
		</div>
	);
	return (
		<li className="flex min-w-0 items-center gap-3 rounded-2xl px-2 py-1 hover:bg-tint">
			<Button
				aria-label={favourite ? `Unfavourite ${name}` : `Favourite ${name}`}
				aria-pressed={favourite}
				className="shrink-0 text-muted-foreground hover:text-foreground"
				disabled={starring}
				onClick={() => toggle(server)}
				size="icon-sm"
				variant="ghost"
			>
				<StarIcon
					className={cn(favourite && "fill-brand-text text-brand-text")}
				/>
			</Button>
			<div className="@max-sm:hidden h-11 w-[4.5rem] shrink-0 overflow-hidden rounded-lg bg-muted">
				<MapArt server={server} />
			</div>
			<div className="min-w-0 flex-1">
				<div className="flex min-w-0 items-center gap-1.5">
					<span className="truncate font-semibold text-[15px]" title={name}>
						{name}
					</span>
					{server.state?.locked ? (
						<LockIcon
							aria-label="Password"
							className="size-3.5 shrink-0 text-muted-foreground"
							role="img"
						/>
					) : null}
				</div>
				<div className="flex min-w-0 items-center gap-1 text-muted-foreground text-sm">
					{server.live ? (
						<>
							<PingSignal className="shrink-0" ms={ping} />
							<span aria-hidden="true">·</span>
						</>
					) : null}
					<span className="truncate" title={map}>
						{map}
					</span>
					<span aria-hidden="true">·</span>
					<ServerPlace server={server} />
					<span className="@xl:hidden shrink-0 tabular-nums">
						· {players}/{slots}
					</span>
				</div>
				{kept ? (
					<p className="truncate text-muted-foreground text-xs">{kept}</p>
				) : null}
				{quiet ? (
					<ServerWant
						className="mt-1 flex @xl:hidden flex-wrap items-center gap-x-2"
						serverId={server.serverId}
					/>
				) : null}
			</div>
			<div className="@max-xl:hidden w-36 shrink-0">
				<p className="text-muted-foreground text-xs">
					<span className="font-semibold text-foreground tabular-nums">
						{players}
					</span>{" "}
					/ {slots} players
				</p>
				{quiet ? (
					<ServerWant
						className="mt-1 space-y-0.5"
						fallback={bar}
						serverId={server.serverId}
					/>
				) : (
					bar
				)}
			</div>
			<Button
				aria-label={
					full
						? `Full: connect to ${name}`
						: `Connect to ${name}${kept ? `, ${kept}` : ""}`
				}
				className={cn(
					"h-9 min-w-22 shrink-0 rounded-full px-4 font-semibold",
					!full &&
						players > 0 &&
						"bg-brand text-brand-foreground hover:bg-brand/90"
				)}
				disabled={pending || Boolean(blocked)}
				onClick={() => connect(connectTarget(server))}
				title={blocked ?? ""}
				variant={full || players === 0 ? "secondary" : "default"}
			>
				{full ? "Full" : "Connect"}
			</Button>
		</li>
	);
}

/**
 * Live servers, favourites first, each with its map and Connect. All servers
 * is titan.tf's Play page, as the sidebar's Servers row (#944).
 */
export function ServersCard() {
	const servers = useServers();
	const online = useConnection().state === "online";
	const { favorites } = useFavorites();
	const connect = useCommand("connect_server");
	const blocked = useIdleBlock();
	const pings = useServerPings();
	const all = servers.data ?? [];
	const live = all.filter((s) => s.live);
	const top = topServers(all, favorites, 3);
	const { data: account } = useAccount();
	const game = useCurrentGame();
	// The button is titan.tf's: signed out and offline there is none.
	const quiet =
		account && online
			? quietServers(top, game ? game.address : account.playing?.address)
			: [];

	let body: ReactNode;
	if (servers.isPending) {
		body = <Skeleton className="h-32" />;
	} else if (servers.error && !servers.data) {
		body = (
			<div className="space-y-3" role="alert">
				<p className="text-sm">
					Couldn't load the servers. {errorMessage(servers.error)}
				</p>
				<RetryButton query={servers} variant="secondary" />
			</div>
		);
	} else if (top.length === 0) {
		body = (
			<p className="text-muted-foreground text-sm">
				{online
					? "No Titan server is online right now."
					: "Servers show here once titan.tf answers."}
			</p>
		);
	} else {
		body = (
			<>
				<ul className="-mx-2 -my-1 flex flex-col">
					{top.map((server) => (
						<ServerRow
							blocked={blocked}
							connect={(address) => connect.mutate({ address })}
							key={server.serverId}
							pending={connect.isPending}
							ping={pings.get(server.address)}
							quiet={quiet.includes(server)}
							server={server}
						/>
					))}
				</ul>
				<p className="mt-auto text-muted-foreground text-sm">
					{formatNumber(live.length)} {live.length === 1 ? "server" : "servers"}{" "}
					{online ? "live now" : "live when last updated"}. Favourites come
					first.
				</p>
			</>
		);
	}

	return (
		<HomeCard
			action={
				<OpenPage
					label="All servers"
					onClick={() => openSitePage("/servers")}
				/>
			}
			title="Live servers"
		>
			{body}
		</HomeCard>
	);
}
