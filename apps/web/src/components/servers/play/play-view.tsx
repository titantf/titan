"use client";

import type { PlayLive } from "@hype/contracts/play-live";
import { Skeleton } from "@hype/ui/components/skeleton";
import { ArrowUpRightIcon, ChevronDownIcon } from "lucide-react";
import dynamic from "next/dynamic";
import Link from "next/link";
import { useRef, useState } from "react";

import type { TfClass } from "@/lib/class-avatar";
import { countLabel } from "@/lib/format";

import { bestRow, type Row } from "../browser-model";
import { DenseList } from "../dense-list";
import { livePick } from "../lobby/lobby-look";
import {
	featuredRows,
	findSelf,
	flankSlots,
	liveCounts,
	noServer,
	scopeRows,
} from "../lobby/lobby-model";
import { NoServerPanel } from "../lobby/no-server-panel";
import { StartServerPanel } from "../lobby/play-panel";
import { useLobbyLook } from "../lobby/use-lobby-look";
import type { LobbyMe } from "../lobby/you-figure";
import {
	PlaylistCard,
	PlaylistRail,
	usePlaylistLobby,
} from "../playlists/playlist-lobby";
import { playlistKey, playlistName } from "../playlists/playlist-model";
import { RandomJoin } from "../random-join";
import { isOnline } from "../server-status";
import type { BrowserSection, ServerView } from "../types";
import type { ListFavorites } from "../use-favorites";
import { REGIONS, serverName } from "../utils";
import { CostsLink } from "./costs-link";
import { FriendsPlaying } from "./friends-playing";
import { LauncherBanner } from "./launcher-banner";
import { LiveNow } from "./live-now";
import { PlayHero, randomPool } from "./play-hero";

const SectionLoading = () => <Skeleton className="h-64 w-full rounded-2xl" />;

// Both are far down the page and read their own data, so their code comes
// after the first load (the page's size limit, titantf/titan#966).
const PartiesSection = dynamic(
	() => import("./parties-section").then((m) => m.PartiesSection),
	{ loading: SectionLoading }
);
const ServerCostsSection = dynamic(
	() => import("./server-costs").then((m) => m.ServerCostsSection),
	{ loading: SectionLoading }
);

const RENOWN_URL = "https://renown.tf/";

const footLink =
	"rounded-sm font-medium text-muted-foreground text-sm hover:text-foreground hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";

/**
 * The rest, in one quiet line at the bottom: the hop timer (random servers on
 * a timer) folds open in place, the others are links.
 */
function PlayFooter() {
	return (
		<div className="space-y-3 border-border border-t pt-4">
			<nav
				aria-label="More"
				className="flex flex-wrap items-center gap-x-5 gap-y-2"
			>
				<Link className={footLink} href="/plus">
					Help pay for the servers
				</Link>
				<CostsLink className={footLink} />
				<a
					className={`${footLink} inline-flex items-center gap-1`}
					href={RENOWN_URL}
					rel="noopener"
					target="_blank"
				>
					Mann vs. Machine is on Renown
					<ArrowUpRightIcon aria-hidden="true" className="size-3.5" />
				</a>
			</nav>
			<details className="group motion-details">
				<summary
					className={`${footLink} inline-flex cursor-pointer list-none items-center gap-1.5 [&::-webkit-details-marker]:hidden`}
				>
					<ChevronDownIcon
						aria-hidden="true"
						className="motion-chevron size-4"
					/>
					Hop servers on a timer
				</summary>
				<div className="max-w-xl pt-3">
					<RandomJoin />
				</div>
			</details>
		</div>
	);
}

type Lobby = ReturnType<typeof usePlaylistLobby>;

/** A server picked in the list stays the target while its playlist is up. */
function playlistTarget(playlist: Lobby["current"], picked: Row | null) {
	if (!playlist) {
		return null;
	}
	const kept = picked && playlist.rows.includes(picked) ? picked : null;
	return kept ?? playlist.best ?? playlist.lead;
}

/** Only a region page names its place; the main page says nothing. */
function placeOf(region: string): string | null {
	if (region === "dev") {
		return "Game version";
	}
	if (region === "") {
		return null;
	}
	return REGIONS.find((r) => r.slug === region)?.name ?? null;
}

/** The stage when no server can be put on it. */
function StageFallback({
	favorites,
	none,
	rows,
	signedIn,
	statusKnown,
}: {
	favorites: ListFavorites;
	none: ReturnType<typeof noServer>;
	rows: readonly Row[];
	signedIn: boolean;
	statusKnown: boolean;
}) {
	if (!statusKnown && rows.length > 0) {
		return (
			<NoServerPanel
				text="Our check of the game servers has stopped, so we cannot tell which are up. You can still try to join one from the list below."
				title="Status unknown"
			/>
		);
	}
	if (none.elsewhere > 0) {
		return (
			<NoServerPanel
				link={{ href: "/servers", label: "See every server" }}
				text={`${none.line}. Elsewhere ${countLabel(none.elsewhere, "server")} ${none.elsewhere === 1 ? "is" : "are"} up.`}
				title="None up here"
			/>
		);
	}
	return (
		<StartServerPanel
			favorites={favorites.byId}
			rows={rows}
			signedIn={signedIn}
		/>
	);
}

export interface PlayViewProps {
	/** The account's favourites, read once for the page (server-lobby.tsx). */
	favorites: ListFavorites;
	/** The server's first read of the live cards' feeds, for first paint. */
	live?: PlayLive | null;
	/** The converted 3D class models are served (TF2_ASSETS_DIR is set). */
	live3d: boolean;
	/** The signed-in player, null signed out. */
	me: LobbyMe | null;
	/** Legacy region page slug ("asia", "dev"), "" for all. */
	region: string;
	/** Every server, as rows with your ping (browser-model `toRows`). */
	rows: readonly Row[];
	sections: readonly BrowserSection[];
	/** The raw servers, to find where the player is in game. */
	servers: readonly ServerView[];
	/** False: the status check stopped, so nobody knows who is up. */
	statusKnown: boolean;
	/** The figure's class for a first visit or a signed-out visitor. */
	stockClass: TfClass;
	/** Staff map thumbnails by map (use-map-thumbnails.ts). */
	thumbnails: ReadonlyMap<string, string>;
}

/**
 * The Play page, one page with no tabs: one stage on top (you in the middle,
 * the people on the server beside you, the playlist tiles and the picked
 * playlist's card with PLAY on its best server for you, #994), what is live
 * now, the server list with your ping, the parties looking for
 * players, what the servers cost this month against what supporters paid
 * (#954), the Titan Desktop banner and a quiet line of links with the hop
 * timer. Picking a server in the list puts it on the stage in its playlist. Data:
 * server-lobby.tsx.
 */
export function PlayView({
	rows,
	sections,
	servers,
	region,
	favorites,
	me,
	live,
	live3d,
	statusKnown,
	stockClass,
	thumbnails,
}: PlayViewProps) {
	const heroRef = useRef<HTMLElement>(null);
	const scoped = scopeRows(rows, { place: "", region, sections });
	const online = scoped.filter(isOnline);
	const [pickedId, setPickedId] = useState<string | null>(null);
	const picked = online.find((r) => r.server.serverId === pickedId) ?? null;
	const quick = bestRow(scoped);
	const counts = liveCounts(scoped);
	const pool = randomPool(scoped);
	const none = noServer(rows, { region, statusKnown });
	const self = findSelf(servers, me?.steamId);

	const lobby = usePlaylistLobby({
		playingOn: self?.server.serverId ?? null,
		rows: scoped,
		seed: live ?? null,
		thumbnails,
	});
	const playlist = lobby.current;
	const target = playlistTarget(playlist, picked);
	const row = target ?? picked ?? quick ?? featuredRows(scoped)[0] ?? null;

	const { look, setClass, setTeam } = useLobbyLook({
		fallback: stockClass,
		live: livePick(self?.player),
		steamId: me?.steamId ?? null,
	});
	const slots = flankSlots(row?.server ?? null, me?.steamId);

	const place = placeOf(region);

	const pick = (next: Row) => {
		setPickedId(next.server.serverId);
		lobby.pick(playlistKey(playlistName(next)));
		const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
		heroRef.current?.scrollIntoView({
			behavior: still ? "auto" : "smooth",
			block: "start",
		});
	};

	const fallback = (
		<StageFallback
			favorites={favorites}
			none={none}
			rows={scoped}
			signedIn={me !== null}
			statusKnown={statusKnown}
		/>
	);

	return (
		<div className="space-y-8">
			<PlayHero
				card={
					playlist && target ? (
						<PlaylistCard playlist={playlist} target={target} />
					) : undefined
				}
				fallback={fallback}
				favorites={favorites}
				figure={{
					live3d,
					look,
					me,
					onClass: setClass,
					onTeam: setTeam,
					playingOn: self ? serverName(self.server) : null,
				}}
				friends={
					me ? <FriendsPlaying servers={servers} steamId={me.steamId} /> : null
				}
				heroRef={heroRef}
				noneLine={none.line}
				place={place}
				players={counts.players}
				pool={pool}
				quick={quick}
				rail={
					lobby.list.length > 0 ? (
						<PlaylistRail
							onPick={(key) => {
								setPickedId(null);
								lobby.pick(key);
							}}
							picked={playlist?.key ?? null}
							playlists={lobby.list}
						/>
					) : undefined
				}
				row={row}
				servers={counts.servers}
				slots={slots}
				thumbnails={thumbnails}
			/>
			<LiveNow
				rows={scoped}
				seed={live ?? null}
				signedIn={me !== null}
				thumbnails={thumbnails}
			/>
			<section aria-labelledby="servers-title" className="space-y-3">
				<h2
					className="font-display font-extrabold text-2xl uppercase"
					id="servers-title"
				>
					Servers
				</h2>
				<DenseList
					favorites={favorites}
					none={none}
					onPick={pick}
					rows={scoped}
					thumbnails={thumbnails}
				/>
			</section>
			<PartiesSection />
			<ServerCostsSection />
			<LauncherBanner />
			<PlayFooter />
		</div>
	);
}
