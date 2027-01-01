"use client";

import { cn } from "@hype/ui/lib/utils";
import { ShuffleIcon, ZapIcon } from "lucide-react";
import type { Route } from "next";
import Link from "next/link";
import {
	type ReactNode,
	type RefObject,
	useEffect,
	useState,
	useSyncExternalStore,
} from "react";
import { announceJoin } from "@/components/servers/announce-join";
import {
	HALLOWEEN_BACKDROPS,
	isHalloween,
	type MenuBackdrop,
	menuSrc,
	menuSrcSet,
	settleBackdrop,
} from "@/components/servers/lobby/menu-backdrops";
import {
	type MapBackdrop,
	mapBackdrop,
} from "@/components/servers/map-pictures";
import { Settled } from "@/components/site/settled";
import { mapHeroSources } from "@/lib/art-src";
import type { TfClass } from "@/lib/class-avatar";
import { countLabel } from "@/lib/format";
import { SEASON_QUERY } from "@/lib/seasonal-theme";
import type { Row } from "../browser-model";
import { FavoriteStar } from "../favorite-toggle";
import type { LobbyLook, LobbyTeam } from "../lobby/lobby-look";
import { PlayButton } from "../lobby/play-panel";
import {
	SquadFaces,
	SquadFlanks,
	type SquadParty,
} from "../lobby/squad-flanks";
import { type LobbyMe, YouFigure } from "../lobby/you-figure";
import { PingMeter } from "../ping-meter";
import { ModeTag, SeatCount, StatusTag } from "../server-card";
import { plusSeats } from "../server-status";
import type { LivePlayer } from "../types";
import type { ListFavorites } from "../use-favorites";
import { serverHref, serverName } from "../utils";
import "@/servers-list.css";

/** The backdrop covers the hero's width (a phone: the 16:9 width of its height). */
const BACKDROP_SIZES = "(max-aspect-ratio: 1/1) 160vh, 100vw";

/** A phone, upright or on its side. */
const PHONE = "(max-width: 767.98px), (max-height: 480px)";

const never = () => () => undefined;

/** A server brings its map's picture itself (`state.mapCover`). */
const NO_COVERS: ReadonlyMap<string, string> = new Map();

/**
 * Fades a backdrop picture in once it has loaded. One that is in the server's
 * HTML shows as it comes in: it is the largest thing on the page, and to fade
 * in it would wait for the page's code.
 */
function useShown() {
	const served = useSyncExternalStore(
		never,
		() => false,
		() => true
	);
	const [shown, setShown] = useState(served);
	const ref = (img: HTMLImageElement | null) => {
		// Cached: the load event can come before React listens.
		if (img?.complete && img.naturalWidth > 0) {
			setShown(true);
		}
	};
	return { onLoad: () => setShown(true), ref, up: shown ? "" : undefined };
}

/** One TF2 main menu background, at every width it is served. */
function MenuImage({ backdrop }: { backdrop: MenuBackdrop }) {
	const { onLoad, ref, up } = useShown();
	return (
		<picture>
			<source
				sizes={BACKDROP_SIZES}
				srcSet={menuSrcSet(backdrop, "avif")}
				type="image/avif"
			/>
			<source
				sizes={BACKDROP_SIZES}
				srcSet={menuSrcSet(backdrop, "webp")}
				type="image/webp"
			/>
			{/* biome-ignore lint/a11y/noNoninteractiveElementInteractions: onLoad only fades the picture in once it has loaded; nothing here takes input */}
			<img
				alt=""
				className="lobby-backdrop"
				data-menu={backdrop.key}
				data-up={up}
				decoding="async"
				fetchPriority="high"
				height={1080}
				onLoad={onLoad}
				ref={ref}
				src={menuSrc(backdrop)}
				width={1920}
			/>
		</picture>
	);
}

/** One file of a map's picture. */
function MapFile({
	first,
	phone,
	src,
	srcSet,
}: {
	first: boolean;
	/** The file a phone draws instead. */
	phone?: string;
	src: string;
	srcSet?: string;
}) {
	const { onLoad, ref, up } = useShown();
	return (
		<picture>
			{phone ? <source media={PHONE} srcSet={phone} /> : null}
			{/* biome-ignore lint/a11y/noNoninteractiveElementInteractions: onLoad only fades the picture in once it has loaded; nothing here takes input */}
			<img
				alt=""
				className="lobby-backdrop"
				data-up={up}
				decoding="async"
				fetchPriority={first ? "high" : "low"}
				height={720}
				onLoad={onLoad}
				ref={ref}
				src={src}
				srcSet={srcSet}
				width={1280}
			/>
		</picture>
	);
}

/**
 * Another picture of the map (a staff thumbnail, the Harvest render). It is up
 * to 2560px wide and 660 KB, seconds on a slow phone (#1459): a small copy
 * (about 50 KB) comes first and is all a phone loads. On a larger screen a
 * wide copy covers it once it is here, on a sharp one the full picture.
 */
function MapImage({ src }: { src: string }) {
	const { phone, src: wide, srcSet } = mapHeroSources(src);
	if (!phone) {
		return <MapFile first src={wide} />;
	}
	return (
		<>
			<MapFile first src={phone} />
			<Settled>
				<MapFile first={false} phone={phone} src={wide} srcSet={srcSet} />
			</Settled>
		</>
	);
}

/**
 * The hero's picture: the map on the card when the site has a picture of it
 * (map-pictures.ts), in the server's HTML when the server list has it, else
 * this visit's TF2 main menu background, which the server sends too
 * (menu-backdrops.ts). At Halloween the season's scene always wins. A picture
 * that comes later fades in over the hero's dark ground.
 */
function HeroPicture({
	map: ofMap,
	menu,
}: {
	map: MapBackdrop | null;
	menu: MenuBackdrop;
}) {
	// The first one stays for the visit, also when the page is read again.
	const [sent] = useState(menu);
	const [drawn, setDrawn] = useState(sent);
	const [halloween, setHalloween] = useState(() =>
		HALLOWEEN_BACKDROPS.some((b) => b.key === sent.key)
	);
	useEffect(() => {
		const season = new URLSearchParams(window.location.search).get(
			SEASON_QUERY
		);
		setDrawn(settleBackdrop(sent, season));
		setHalloween(isHalloween(new Date(), season));
	}, [sent]);
	const map = halloween ? null : ofMap;
	if (map?.kind === "picture") {
		return <MapImage key={map.src} src={map.src} />;
	}
	const backdrop = map?.backdrop ?? drawn;
	return (
		<Settled key={backdrop.key}>
			<MenuImage backdrop={backdrop} />
		</Settled>
	);
}

/**
 * Servers a random join may pick: up, not locked, a seat free that is not
 * kept for Titan+ (#1479). Picked on
 * click, never while rendering, so the server and client renders agree.
 */
export function randomPool(rows: readonly Row[]): Row[] {
	return rows.filter(
		(row) =>
			(row.occupancy === "open" || row.occupancy === "quiet") &&
			plusSeats(row) === 0 &&
			!row.server.state?.locked
	);
}

/** Opens Steam on a random server from `pool`. */
export function joinRandom(pool: readonly Row[]): void {
	const row = pool[Math.floor(Math.random() * pool.length)];
	if (row && announceJoin()) {
		window.location.href = row.server.connectUrl;
	}
}

/** "Random": any server with room, short so it fits beside its neighbour. */
export function RandomButton({
	pool,
	className,
}: {
	pool: readonly Row[];
	className?: string;
}) {
	if (pool.length < 2) {
		return null;
	}
	return (
		<button
			aria-label="Random server"
			className={cn("lobby-secondary", className)}
			onClick={() => joinRandom(pool)}
			type="button"
		>
			<ShuffleIcon aria-hidden="true" className="size-4" />
			Random
		</button>
	);
}

/**
 * Quick join: one press to the best server for this player right now
 * (`bestRow`: people on it, a seat free, a good ping), whatever the card shows.
 */
function QuickJoinButton({
	quick,
	className,
}: {
	quick: Row | null;
	className?: string;
}) {
	if (!quick) {
		return null;
	}
	return (
		<a
			aria-label={`Quick join: the best server for you now, ${serverName(quick.server)}`}
			className={cn("lobby-secondary", className)}
			href={quick.server.connectUrl}
			onClick={announceJoin}
		>
			<ZapIcon aria-hidden="true" className="size-4" />
			Quick join
		</a>
	);
}

/**
 * The server on the stage: mode, state, name, map, seats, ping, the big PLAY
 * and the two quick ways in under it.
 */
function HeroCard({
	row,
	pool,
	quick,
	favorites,
}: {
	row: Row;
	pool: readonly Row[];
	quick: Row | null;
	favorites: ListFavorites;
}) {
	const s = row.server.state;
	return (
		<section aria-label="Play" className="lobby-panel" data-mode={row.mode.key}>
			<div className="flex items-center gap-1.5">
				<div className="flex min-w-0 flex-1 flex-wrap items-center gap-1.5">
					<ModeTag row={row} />
					<StatusTag row={row} />
				</div>
				<FavoriteStar
					className="-my-2.5 -mr-2.5 md:-my-1.5 md:-mr-1.5"
					on={favorites.ids.has(row.server.serverId)}
					seed={{ address: row.server.address, name: serverName(row.server) }}
					serverId={row.server.serverId}
					signedIn={favorites.signedIn}
				/>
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
			<div className="mt-2 flex gap-2 empty:hidden">
				<QuickJoinButton className="flex-1 justify-center" quick={quick} />
				<RandomButton className="flex-1 justify-center" pool={pool} />
			</div>
		</section>
	);
}

/** The player's figure in the middle of the stage (lobby/you-figure.tsx). */
export interface StageFigure {
	live3d: boolean;
	look: LobbyLook;
	me: LobbyMe | null;
	onClass: (tfClass: TfClass) => void;
	onTeam: (team: LobbyTeam) => void;
	/** The server the player is in game on right now. */
	playingOn: string | null;
}

/**
 * The top of the Play page, one stage like Renown's: the map's picture, the
 * title with the live count, YOU in the middle as your class (3D where the
 * models are served) with your party or the people on the card's server
 * beside you, and one card with PLAY and the quick joins. With no server up, `fallback`
 * (what is true instead, and what to do) takes the card's place. Always drawn dark (art
 * under it). Styles: servers-play.css.
 */
export function PlayHero({
	row,
	pool,
	quick,
	players,
	servers,
	place,
	noneLine,
	fallback,
	figure,
	favorites,
	friends,
	party,
	slots,
	heroRef,
	menu,
	rail,
	card,
}: {
	/** The server on the card, null when none is up. */
	row: Row | null;
	pool: readonly Row[];
	/** The best server for this player now, for Quick join. */
	quick: Row | null;
	players: number;
	servers: number;
	/** The region page's name ("Southeast Asia"), null on /servers. */
	place: string | null;
	/** Said in place of the live count when no server is up (`noServer`). */
	noneLine: string;
	fallback: ReactNode;
	figure: StageFigure;
	/** The account's favourites, for the card's star. */
	favorites: ListFavorites;
	/** Who you follow that is playing now (friends-playing.tsx). */
	friends?: ReactNode;
	/** Set while the places are your party's (party/play-party.tsx, #2202). */
	party?: SquadParty;
	/** The four places beside the figure (null = open). */
	slots: readonly (LivePlayer | null)[];
	heroRef: RefObject<HTMLElement | null>;
	/** The menu background the server sent, for a map without a picture. */
	menu: MenuBackdrop;
	/** The playlist tiles on the stage's foot (playlists/playlist-lobby.tsx, #994). */
	rail?: ReactNode;
	/** A card in place of the server card (the picked playlist, #994). */
	card?: ReactNode;
}) {
	const countLine =
		servers > 0
			? `${countLabel(players, "player")} on ${countLabel(servers, "server")}`
			: noneLine;
	return (
		<section
			aria-labelledby="play-title"
			className="play-hero dark"
			data-mode={row?.mode.key}
			ref={heroRef}
		>
			<div aria-hidden="true" className="lobby-backdrops">
				<HeroPicture
					map={mapBackdrop(
						row?.server.state?.map,
						NO_COVERS,
						row?.server.state?.mapCover
					)}
					menu={menu}
				/>
			</div>
			<span aria-hidden="true" className="play-hero-scrim" />
			<div className="play-hero-grid" data-rail={rail ? "" : undefined}>
				<div className="play-hero-title">
					{place ? (
						<p className="font-semibold text-sm uppercase tracking-widest opacity-85">
							{place}
						</p>
					) : null}
					<h1
						className="play-hero-word font-display font-extrabold uppercase leading-[0.9]"
						id="play-title"
					>
						Play
					</h1>
					<div className="mt-2 flex flex-wrap items-center @2xl:justify-start justify-between gap-x-4 gap-y-2">
						<p className="text-base tabular-nums opacity-90">{countLine}</p>
						{friends}
					</div>
				</div>
				{/* The phone's order (servers-play.css), not the desktop's: the page
				    comes in parts, and YOU first stood in the card's place until the
				    card came and pushed it off the screen (#3561). */}
				{rail ? <div className="play-hero-rail">{rail}</div> : null}
				<div className="play-hero-card">
					{card ??
						(row === null ? (
							fallback
						) : (
							<HeroCard
								favorites={favorites}
								pool={pool}
								quick={quick}
								row={row}
							/>
						))}
				</div>
				<div className="play-hero-left">
					<SquadFlanks
						live3d={figure.live3d}
						party={party}
						side="left"
						slots={slots}
					/>
				</div>
				<div className="play-hero-you">
					<YouFigure {...figure}>
						<SquadFaces live3d={figure.live3d} party={party} slots={slots} />
					</YouFigure>
				</div>
				<div className="play-hero-right">
					<SquadFlanks
						live3d={figure.live3d}
						party={party}
						side="right"
						slots={slots}
					/>
				</div>
			</div>
		</section>
	);
}
