"use client";

import { PLAY_LIVE_PATH, type PlayLive } from "@hype/contracts/play-live";
import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogHeader,
	DialogTitle,
} from "@hype/ui/components/dialog";
import { useQuery } from "@tanstack/react-query";
import { LayoutGridIcon, ListIcon } from "lucide-react";
import type { Route } from "next";
import Link from "next/link";
import { useEffect, useState } from "react";

import { api } from "@/lib/api-client";
import { countLabel } from "@/lib/format";

import type { Row } from "../browser-model";
import { PlayButton } from "../lobby/play-panel";
import { PingMeter } from "../ping-meter";
import { RandomButton, randomPool } from "../play/play-hero";
import { prettyMap } from "../rotation-model";
import { ModeTag, SeatCount } from "../server-card";
import { regionName, serverHref, serverName } from "../utils";
import {
	type Playlist,
	type PlaylistLive,
	type PlaylistTag,
	pickPlaylist,
	playingLabel,
	playlistsOf,
} from "./playlist-model";

/** The pick, kept on this device so the stage opens on it next time. */
const PICK_KEY = "titan.play.playlist";

/**
 * The playlists from the rows, tagged from the shared live feed (the Live
 * now cards' query, polled by them: one request feeds both), and the one on
 * the stage: your pick, else where you are in game, else the busiest.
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
		try {
			window.localStorage.setItem(PICK_KEY, key);
		} catch {
			// Storage blocked: the pick lasts for this visit.
		}
	};
	return { current: pickPlaylist(list, picked, playingOn), list, pick };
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

function Art({ src }: { src: string }) {
	return (
		// biome-ignore lint/performance/noImgElement: staff map thumbnails are outside https pictures of any size; a plain img keeps them off the image optimizer
		<img
			alt=""
			className="playlist-art"
			decoding="async"
			height={360}
			loading="lazy"
			src={src}
			width={640}
		/>
	);
}

/** A tile has room for its two strongest tags; the card shows them all. */
const TILE_TAGS = 2;

/** This many tiles show on the rail; more, and "All playlists" lists them. */
const RAIL_TILES = 3;

/** One large mode tile: key art, tags, name, one line, the live count. */
function Tile({
	playlist,
	on,
	onPick,
}: {
	playlist: Playlist;
	on: boolean;
	onPick: (key: string) => void;
}) {
	return (
		<button
			aria-pressed={on}
			className="playlist-tile"
			data-mode={playlist.mode.key}
			onClick={() => onPick(playlist.key)}
			type="button"
		>
			<Art src={playlist.cover} />
			<span aria-hidden="true" className="playlist-tile-scrim" />
			<span className="playlist-tile-tags">
				<Tags tags={playlist.tags.slice(0, TILE_TAGS)} />
			</span>
			<span className="playlist-tile-body">
				<span className="playlist-tile-name">{playlist.name}</span>
				<span className="playlist-tile-line">{playlist.line}</span>
				<span className="playlist-tile-foot">
					<Live players={playlist.players} />
					<span>{countLabel(playlist.servers, "server")}</span>
				</span>
			</span>
		</button>
	);
}

/**
 * Every playlist in one list, from the rail's "All playlists": a centred
 * dialog on a desktop, a bottom drawer on a phone (dialog.tsx).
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
				<DialogContent className="sm:max-w-lg">
					<DialogHeader>
						<DialogTitle>Playlists</DialogTitle>
						<DialogDescription>
							Pick what you play. PLAY then joins its best server for you.
						</DialogDescription>
					</DialogHeader>
					<ul className="grid gap-2">
						{playlists.map((p) => (
							<li key={p.key}>
								<button
									aria-pressed={p.key === picked}
									className="playlist-row"
									data-mode={p.mode.key}
									onClick={() => {
										onPick(p.key);
										setOpen(false);
									}}
									type="button"
								>
									<span className="playlist-row-art">
										<Art src={p.cover} />
									</span>
									<span className="min-w-0 flex-1">
										<span className="block truncate font-display font-extrabold text-lg uppercase leading-tight">
											{p.name}
										</span>
										<span className="block truncate text-muted-foreground text-sm">
											{p.line}
										</span>
										<span className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs">
											<Live players={p.players} />
											<span className="text-muted-foreground">
												{countLabel(p.servers, "server")}
											</span>
											<Tags tags={p.tags} />
										</span>
									</span>
								</button>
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
 * phone), the picked one lit, and every playlist one tap away.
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
			<div className="playlist-rail">
				{playlists.map((p) => (
					<Tile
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
 * the big PLAY, and the server list one tap away.
 */
export function PlaylistCard({
	playlist,
	target,
}: {
	playlist: Playlist;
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
				<div className="lobby-panel-row">
					<dt>Now</dt>
					<dd>{s ? s.mapName || prettyMap(s.map) : "Map unknown"}</dd>
				</div>
				{s?.nextMap ? (
					<div className="lobby-panel-row">
						<dt>Next</dt>
						<dd>{prettyMap(s.nextMap)}</dd>
					</div>
				) : null}
			</dl>
			<div className="mt-3 flex items-center justify-between gap-3 text-sm">
				<Link
					className="lobby-link min-w-0 truncate"
					href={serverHref(target.server) as Route}
				>
					{placeName(target, playlist.name)}
				</Link>
				<PingMeter ping={target.ping} />
			</div>
			{s ? <SeatCount className="mt-2" row={target} /> : null}
			<PlayButton className="mt-4" row={target} />
			<div className="mt-2 flex gap-2">
				<a
					className="lobby-secondary flex-1 justify-center"
					href="#servers-title"
				>
					<ListIcon aria-hidden="true" className="size-4" />
					Browse servers
				</a>
				<RandomButton
					className="flex-1 justify-center"
					pool={randomPool(playlist.rows)}
				/>
			</div>
		</section>
	);
}
