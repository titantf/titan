"use client";

import type { PlayLive } from "@hype/contracts/play-live";
import { Skeleton } from "@hype/ui/components/skeleton";
import { ArrowUpRightIcon, ChevronDownIcon } from "lucide-react";
import dynamic from "next/dynamic";
import Link from "next/link";
import { useRef, useState } from "react";
import type { MenuBackdrop } from "@/components/servers/lobby/menu-backdrops";
import { ServersStorm } from "@/components/storms/storms-lazy";
import { prefersReducedMotion } from "@/lib/a11y";
import type { TfClass } from "@/lib/class-avatar";
import { countLabel } from "@/lib/format";
import { BOOSTS_HREF } from "../boosts/boosts-model";
import { bestRow, type Row } from "../browser-model";
import { DenseList } from "../dense-list";
import { livePick } from "../lobby/lobby-look";
import {
	featuredRows,
	findSelf,
	liveCounts,
	noServer,
	scopeRows,
} from "../lobby/lobby-model";
import { useLobbyLook } from "../lobby/use-lobby-look";
import type { LobbyMe } from "../lobby/you-figure";
import { useStageSquad, YourParty } from "../party/play-party";
import { PlayBar } from "../playlists/play-bar";
import {
	PlaylistCard,
	PlaylistRail,
	usePlaylistLobby,
} from "../playlists/playlist-lobby";
import { playlistKey, playlistName } from "../playlists/playlist-model";
import { isOnline } from "../server-status";
import type { BrowserSection, ServerView } from "../types";
import type { ListFavorites } from "../use-favorites";
import { REGIONS, serverName } from "../utils";
import { CostsLink } from "./costs-link";
import { FriendsPlaying } from "./friends-playing";
import { LauncherBanner } from "./launcher-banner";
import { PlayHero, randomPool } from "./play-hero";

// The live events are in the first HTML, their code comes after the first load.
// No loading card: with nothing live there is nothing to show.
const LiveNow = dynamic(() => import("./live-now").then((m) => m.LiveNow));

const SectionLoading = () => <Skeleton className="h-64 w-full rounded-2xl" />;

// These are down the page and read their own data, so their code comes
// after the first load (the page's size limit, titantf/titan#966).
const WantList = dynamic(
	() =>
		import("@/components/servers/interested/want-list").then((m) => m.WantList),
	{ loading: SectionLoading }
);
// Only for who came with a Join link: nothing to wait for without one.
const JoinBanner = dynamic(() =>
	import("../interested/join-banner").then((m) => m.JoinBanner)
);
const ServerCostsSection = dynamic(
	() => import("./server-costs").then((m) => m.ServerCostsSection),
	{ loading: SectionLoading }
);
// The hop timer is folded shut at the bottom of the page.
const RandomJoin = dynamic(
	() => import("../random-join").then((m) => m.RandomJoin),
	{ loading: SectionLoading }
);
// The stage shows one of these only when no server can be put on it.
const NoServerPanel = dynamic(
	() => import("../lobby/no-server-panel").then((m) => m.NoServerPanel),
	{ loading: SectionLoading }
);
const StartServerPanel = dynamic(
	() => import("../lobby/play-panel").then((m) => m.StartServerPanel),
	{ loading: SectionLoading }
);

const RENOWN_URL = "https://renown.tf/";

const footLink =
	"rounded-sm py-1 font-medium text-muted-foreground text-sm hover:text-foreground hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";

/**
 * The rest, in one quiet line at the bottom: the hop timer (random servers on
 * a timer) folds open in place, the others are links.
 */
function PlayFooter({ rows }: { rows: readonly Row[] }) {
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
					More Mann vs. Machine on Renown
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
					<RandomJoin rows={rows} />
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
	/** The menu background of this visit (lobby/menu-backdrops.ts). */
	menu: MenuBackdrop;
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
 * your party or the people on the server beside you, the playlist tiles and
 * the picked playlist's card with PLAY on its best server for you, #994), your
 * party when you are in one, who wants to play what (#2202), what is live now,
 * the next Overcharge Storm (#1973), the server list with your ping, what the
 * servers cost this month against
 * what supporters paid (#954), the Titan Desktop banner and a quiet line of
 * links with the hop timer. Picking a server in the list puts it on the stage
 * in its playlist. Scrolled past the stage, a slim bar keeps PLAY in view
 * (playlists/play-bar.tsx). Data: server-lobby.tsx.
 */
export function PlayView({
	rows,
	sections,
	servers,
	region,
	favorites,
	me,
	menu,
	live,
	live3d,
	statusKnown,
	stockClass,
	thumbnails,
}: PlayViewProps) {
	const heroRef = useRef<HTMLElement>(null);
	const playRef = useRef<HTMLDivElement>(null);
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
	const squad = useStageSquad(row, servers, me?.steamId ?? null);

	const place = placeOf(region);

	const pick = (next: Row) => {
		setPickedId(next.server.serverId);
		lobby.pick(playlistKey(playlistName(next)));
		const still = prefersReducedMotion();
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

	const play =
		playlist && target
			? {
					playingHere: self?.server.serverId === target.server.serverId,
					playlist,
					spot: playRef,
					target,
				}
			: null;

	return (
		<div className="space-y-8">
			{play ? <PlayBar {...play} stage={heroRef} /> : null}
			<JoinBanner />
			<PlayHero
				card={play ? <PlaylistCard {...play} /> : undefined}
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
				menu={menu}
				noneLine={none.line}
				party={squad.party}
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
				slots={squad.slots}
				thumbnails={thumbnails}
			/>
			{squad.dialog}
			<YourParty />
			<WantList />
			<LiveNow
				rows={scoped}
				seed={live ?? null}
				signedIn={me !== null}
				thumbnails={thumbnails}
			/>
			<ServersStorm connectUrl={quick?.server.connectUrl ?? null} />
			<section aria-labelledby="servers-title" className="space-y-3">
				<div className="flex flex-wrap items-baseline justify-between gap-x-4">
					<h2
						className="font-display font-extrabold text-2xl uppercase"
						id="servers-title"
					>
						Servers
					</h2>
					<Link className={footLink} href={BOOSTS_HREF}>
						Boosts
					</Link>
				</div>
				<DenseList
					favorites={favorites}
					none={none}
					onPick={pick}
					rows={scoped}
					thumbnails={thumbnails}
				/>
			</section>
			<ServerCostsSection />
			<LauncherBanner />
			<PlayFooter rows={scoped} />
		</div>
	);
}
