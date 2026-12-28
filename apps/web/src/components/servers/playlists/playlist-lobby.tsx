"use client";

import type { PlayLive } from "@hype/contracts/play-live";
import { PLAY_LIVE_PATH } from "@hype/contracts/play-live-paths";
import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogHeader,
	DialogTitle,
} from "@hype/ui/components/dialog";
import { cn } from "@hype/ui/lib/utils";
import { useQuery } from "@tanstack/react-query";
import { CheckIcon, LayoutGridIcon, ListIcon, UsersIcon } from "lucide-react";
import type { Route } from "next";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { type RefObject, useEffect, useRef, useState } from "react";
import { linkedPlaylist } from "@/components/servers/interested/interested-model";
import { prettyMap } from "@/components/servers/rotation-model";
import { api } from "@/lib/api-client";
import { countLabel } from "@/lib/format";
import { TAP_LINE } from "@/lib/tap-area";

import type { Row } from "../browser-model";
import { WantBlock } from "../interested/want-later";
import { PlayButton } from "../lobby/play-panel";
import { PingMeter } from "../ping-meter";
import { RandomButton, randomPool } from "../play/play-hero";
import { QueueButton } from "../queue/queue-button";
import { ModeTag, SeatCount } from "../server-card";
import { regionName, serverHref, serverName } from "../utils";
import { Art } from "./playlist-art";
import {
	type Playlist,
	type PlaylistLive,
	type PlaylistTag,
	pickPlaylist,
	playingLabel,
	playlistsOf,
	RAIL_TILES,
	railPlaylists,
	wantedPlaylist,
} from "./playlist-model";
import "@/servers-list.css";

/** The pick, kept on this device so the stage opens on it next time. */
const PICK_KEY = "titan.play.playlist";

/**
 * The playlists from the rows, tagged from the shared live feed (the Live
 * now cards' query, polled by them: one request feeds both), and the one on
 * the stage: the one a Join link names, else your pick, else where you are in
 * game, else the busiest.
 */
export function usePlaylistLobby({
	rows,
	seed,
	thumbnails,
	playingOn,
}: {
	rows: readonly Row[];
	seed: PlayLive | null;
	thumbnails: ReadonlyMap<string, string>;
	/** The server id the player is in game on, null when not in game. */
	playingOn: string | null;
}) {
	const feed = useQuery({
		initialData: seed ?? undefined,
		queryFn: () => api.get<PlayLive>(PLAY_LIVE_PATH),
		queryKey: ["play", "live", PLAY_LIVE_PATH],
		retry: false,
	});
	const [picked, setPicked] = useState<string | null>(null);
	// A link to a playlist (#1922, #2202) opens it until another is picked.
	const invited = linkedPlaylist(useSearchParams());
	const [left, setLeft] = useState<string | null>(null);
	// Read after mount, so the server HTML and the first client render agree.
	useEffect(() => {
		try {
			setPicked(window.localStorage.getItem(PICK_KEY));
		} catch {
			// Storage blocked: the stage opens on the busiest playlist.
		}
	}, []);
	const data = feed.data ?? null;
	const live: PlaylistLive = {
		legend: data?.legend?.status === "awake" ? data.legend.name : null,
		raidMultiplier: data?.raid?.multiplier ?? null,
	};
	const list = playlistsOf(rows, live, thumbnails);
	const pick = (key: string) => {
		setPicked(key);
		setLeft(invited);
		try {
			window.localStorage.setItem(PICK_KEY, key);
		} catch {
			// Storage blocked: the pick lasts for this visit.
		}
	};
	const wanted = wantedPlaylist(invited, left, picked);
	return { current: pickPlaylist(list, wanted, playingOn), list, pick };
}

function Tags({ tags }: { tags: readonly PlaylistTag[] }) {
	return tags.map((tag) => (
		<span className="playlist-tag" data-kind={tag.kind} key={tag.kind}>
			{tag.label}
		</span>
	));
}

function Live({ players }: { players: number }) {
	return (
		<span className="playlist-live">
			<span
				aria-hidden="true"
				className="playlist-live-dot"
				data-on={players > 0 ? "" : undefined}
			/>
			{playingLabel(players)}
		</span>
	);
}

/** A tile has room for its two strongest tags; the card shows them all. */
const TILE_TAGS = 2;

/** The swipe row's space before its first tile, in px (servers-playlists.css). */
const RAIL_INSET = 16;

/** Up to this many, the picker is two tiles wide; more, and it is three. */
const TWO_COLUMNS = 6;

/** One large mode tile: key art, tags, name, the live count. */
function Tile({
	first,
	playlist,
	on,
	onPick,
}: {
	/** The rail's first tile: its art does not wait. */
	first: boolean;
	playlist: Playlist;
	on: boolean;
	onPick: (key: string) => void;
}) {
	return (
		<button
			aria-pressed={on}
			className="playlist-tile"
			data-mode={playlist.mode.key}
			data-playlist={playlist.key}
			onClick={() => onPick(playlist.key)}
			type="button"
		>
			<Art first={first} src={playlist.cover} />
			<span aria-hidden="true" className="playlist-tile-scrim" />
			<span className="playlist-tile-tags">
				<Tags tags={playlist.tags.slice(0, TILE_TAGS)} />
			</span>
			<span className="playlist-tile-body">
				<span className="playlist-tile-name">{playlist.name}</span>
				<span className="playlist-tile-foot">
					<Live players={playlist.players} />
					<span>{countLabel(playlist.servers, "server")}</span>
				</span>
			</span>
		</button>
	);
}

/** One playlist in the picker: large art, what it is, and who is on it. */
function PickTile({
	playlist,
	on,
	onPick,
	pickedRef,
}: {
	playlist: Playlist;
	on: boolean;
	onPick: (key: string) => void;
	/** Set on the picked tile: the picker opens with the focus on it. */
	pickedRef: RefObject<HTMLButtonElement | null>;
}) {
	return (
		<button
			aria-pressed={on}
			className="playlist-tile playlist-pick"
			data-mode={playlist.mode.key}
			onClick={() => onPick(playlist.key)}
			ref={on ? pickedRef : undefined}
			type="button"
		>
			<Art src={playlist.cover} />
			<span aria-hidden="true" className="playlist-tile-scrim" />
			<span className="flex items-start justify-between gap-2">
				<span className="playlist-tile-tags">
					<Tags tags={playlist.tags} />
				</span>
				{on ? (
					<span aria-hidden="true" className="playlist-picked">
						<CheckIcon className="size-3.5" />
						<span className="max-sm:hidden">Picked</span>
					</span>
				) : null}
			</span>
			<span className="playlist-tile-body">
				<span className="playlist-tile-name">{playlist.name}</span>
				<span className="playlist-tile-line max-sm:hidden">
					{playlist.line}
				</span>
				<span className="playlist-tile-foot">
					<Live players={playlist.players} />
					{playlist.size > 0 ? (
						<span className="inline-flex items-center gap-1">
							<UsersIcon aria-hidden="true" className="size-3.5" />
							Up to {playlist.size}
							<span className="max-sm:sr-only">players</span>
						</span>
					) : null}
					<span className="max-sm:hidden">
						{countLabel(playlist.servers, "server")}
					</span>
				</span>
			</span>
		</button>
	);
}

/**
 * The playlist picker, from the rail's "All playlists": every playlist as a
 * picture in a grid, in a wide dialog on a desktop and a bottom drawer on a
 * phone (dialog.tsx).
 */
function AllPlaylists({
	playlists,
	picked,
	onPick,
}: {
	playlists: readonly Playlist[];
	picked: string | null;
	onPick: (key: string) => void;
}) {
	const [open, setOpen] = useState(false);
	const pickedRef = useRef<HTMLButtonElement>(null);
	return (
		<>
			<button
				className="playlist-all"
				onClick={() => setOpen(true)}
				type="button"
			>
				<LayoutGridIcon aria-hidden="true" className="size-4" />
				All playlists
				<span className="tabular-nums opacity-70">{playlists.length}</span>
			</button>
			<Dialog onOpenChange={setOpen} open={open}>
				<DialogContent
					className="sm:max-w-[min(56rem,calc(100%-2rem))] sm:p-6"
					initialFocus={pickedRef}
				>
					<DialogHeader>
						<DialogTitle className="font-display font-extrabold text-2xl uppercase leading-none">
							Playlists
						</DialogTitle>
						<DialogDescription>
							Pick what you play. PLAY joins its best server.
						</DialogDescription>
					</DialogHeader>
					<ul
						className="playlist-grid"
						data-many={playlists.length > TWO_COLUMNS ? "" : undefined}
					>
						{playlists.map((p) => (
							<li key={p.key}>
								<PickTile
									on={p.key === picked}
									onPick={(key) => {
										onPick(key);
										setOpen(false);
									}}
									pickedRef={pickedRef}
									playlist={p}
								/>
							</li>
						))}
					</ul>
				</DialogContent>
			</Dialog>
		</>
	);
}

/**
 * The playlists on the stage's foot: large tiles in a row (a swipe row on a
 * phone, three on a wider stage), the picked one lit and always among them,
 * and every playlist one tap away.
 */
export function PlaylistRail({
	playlists,
	picked,
	onPick,
}: {
	playlists: readonly Playlist[];
	picked: string | null;
	onPick: (key: string) => void;
}) {
	const more = playlists.length > RAIL_TILES;
	const rail = useRef<HTMLDivElement>(null);
	// The swipe row of a phone goes to the picked tile, which may lie past its
	// edge after a pick in "All playlists". Only the row scrolls, not the page.
	useEffect(() => {
		const row = rail.current;
		const tile = [...(row?.children ?? [])].find(
			(child) => child.getAttribute("data-playlist") === picked
		);
		if (row && tile) {
			const by =
				tile.getBoundingClientRect().left - row.getBoundingClientRect().left;
			row.scrollTo({ left: row.scrollLeft + by - RAIL_INSET });
		}
	}, [picked]);
	return (
		<section aria-label="Playlists" className="playlist-rail-wrap">
			<div className="playlist-rail-head" data-plain={more ? undefined : ""}>
				<h2 className="font-display font-extrabold text-lg uppercase tracking-wide">
					Playlists
				</h2>
				{more ? (
					<AllPlaylists onPick={onPick} picked={picked} playlists={playlists} />
				) : null}
			</div>
			<div className="playlist-rail" ref={rail}>
				{railPlaylists(playlists, picked).map((p, index) => (
					<Tile
						first={index === 0}
						key={p.key}
						on={p.key === picked}
						onPick={onPick}
						playlist={p}
					/>
				))}
			</div>
		</section>
	);
}

/**
 * The server PLAY joins, in the card's one line: its name, or where it is
 * when the server is called what its playlist is called.
 */
function placeName(target: Row, playlist: string): string {
	const name = serverName(target.server);
	return name === playlist
		? (target.location?.label ?? regionName(target.server.region))
		: name;
}

/**
 * The picked playlist on the stage's card: its tags, name and line, the map
 * on now and next, the server PLAY joins (best for you by ping and room),
 * the big PLAY, the queue, and the server list one tap away.
 */
export function PlaylistCard({
	playlist,
	target,
	playingHere,
	spot,
}: {
	playlist: Playlist;
	/** The player is in game on `target` now: PLAY says Rejoin. */
	playingHere: boolean;
	/** Set around PLAY: once it is scrolled away, the bar has it (PlayBar). */
	spot: RefObject<HTMLDivElement | null>;
	/** What PLAY joins: the server picked in the list, else the best. */
	target: Row;
}) {
	const s = target.server.state;
	return (
		<section
			aria-label={`Play ${playlist.name}`}
			className="lobby-panel playlist-card"
			data-mode={playlist.mode.key}
		>
			<div className="flex flex-wrap items-center gap-1.5">
				<ModeTag row={{ ...playlist.lead, mode: playlist.mode }} />
				<Tags tags={playlist.tags} />
			</div>
			<h2 className="mt-2 font-display font-extrabold text-3xl uppercase leading-none">
				{playlist.name}
			</h2>
			<p className="playlist-card-line mt-1.5 text-sm opacity-85">
				{playlist.line}
			</p>
			<dl className="playlist-maps">
				<div>
					<dt>Now</dt>
					<dd>{s ? s.mapName || prettyMap(s.map) : "Map unknown"}</dd>
				</div>
				{s?.nextMap ? (
					<div>
						<dt>Next</dt>
						<dd>{prettyMap(s.nextMap)}</dd>
					</div>
				) : null}
			</dl>
			<div className="mt-3 flex items-center justify-between gap-3 text-sm max-[19rem]:flex-wrap">
				<Link
					className={cn("lobby-link wrap-anywhere min-w-0", TAP_LINE)}
					href={serverHref(target.server) as Route}
				>
					{placeName(target, playlist.name)}
				</Link>
				<PingMeter ping={target.ping} />
			</div>
			{s ? <SeatCount className="mt-2" row={target} /> : null}
			<div className="mt-4 outline-none" ref={spot} tabIndex={-1}>
				<PlayButton playingHere={playingHere} row={target} />
			</div>
			<QueueButton playlist={playlist} />
			<WantBlock
				look="lobby"
				target={{ kind: "mode", playlist: playlist.key }}
			/>
			<div className="mt-2 flex flex-wrap gap-2">
				<a
					className="lobby-secondary flex-1 justify-center px-2"
					href="#servers-title"
				>
					<ListIcon aria-hidden="true" className="size-4" />
					Browse servers
				</a>
				<RandomButton
					className="flex-1 justify-center px-2"
					pool={randomPool(playlist.rows)}
				/>
			</div>
		</section>
	);
}
